import assert from 'node:assert/strict'
import { account, call, command, documents, hostReady, prepare, sql, until } from './week2/runtime.mjs'
import {
  assertSocketEventOnce,
  cleanupProject,
  connectNotificationSocket,
  persistEvidence,
  record,
  uuidQuery
} from './n-live-support.mjs'

const keep = process.argv.includes('--keep')

function walletSnapshot(ctx, userId) {
  const row = sql(ctx, 'wallet_service', `SELECT json_build_object(
    'balance',w.balance::text,'heldBalance',w."heldBalance"::text,'kycTier',w."kycTier",
    'ledgerCount',(SELECT count(*) FROM "LedgerEntry" le WHERE le."walletId"=w.id)
  )::text FROM "Wallet" w WHERE w."userId"=${uuidQuery(userId)} AND w."ownerType"='USER'`)
  assert.ok(row, 'Expected provisioned user wallet')
  const value = JSON.parse(row)
  return {
    balance: value.balance,
    heldBalance: value.heldBalance,
    kycTier: Number(value.kycTier),
    ledgerCount: Number(value.ledgerCount)
  }
}

function kycNotifications(ctx, userId) {
  const result = sql(ctx, 'notification_service', `SELECT COALESCE(json_agg(
    json_build_object('eventId',"eventId",'type',type::text) ORDER BY "createdAt"
  ),'[]'::json)::text FROM "Notification"
  WHERE "userId"=${uuidQuery(userId)} AND type::text IN ('KYC_APPROVED','KYC_TIER_CHANGED','KYC_REJECTED')`)
  return JSON.parse(result)
}

function tokenClaims(accessToken) {
  const payload = accessToken.split('.')[1]
  assert.ok(payload, 'Access token must contain a JWT payload')
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
  return { sub: claims.sub ?? claims.userId, kycTier: claims.kycTier ?? null }
}

async function adminKycRecord(ctx, admin, user, status = 'PENDING') {
  const result = await call(ctx,
    '/admin/kyc?status=' + status + '&search=' + encodeURIComponent(user.email),
    { token: admin.token })
  assert.ok(Array.isArray(result.data?.content), 'Admin KYC endpoint must return a paged content list')
  return result.data.content.find(profile => profile.id === user.profileId)
}

async function main() {
  const ctx = await prepare()
  const logs = []
  const result = {
    scenario: 'N08 live Admin API <-> mobile KYC API',
    status: 'RUNNING',
    composeProject: ctx.project,
    gateway: ctx.base,
    startedAt: new Date().toISOString(),
    command: 'node tests/acceptance/n08-kyc-two-way.mjs',
    environment: 'Isolated local Docker Compose; synthetic users and synthetic PNG documents',
    limitations: [
      'API acceptance only; no Admin browser UI or mobile emulator was exercised.',
      'No production or third-party KYC provider was used.'
    ]
  }
  const sockets = []
  const gaps = []
  let failure
  record(logs, `Compose command: docker compose -p ${ctx.project} up -d --build --wait --wait-timeout 300 gateway user-publisher user-consumer`)
  try {
    await command(ctx, 'n08-compose-up', 'docker', [
      ...ctx.composeArgs, 'up', '-d', '--build', '--wait', '--wait-timeout', '300',
      'gateway', 'user-publisher', 'user-consumer'
    ])
    await hostReady(ctx)
    record(logs, 'PASS isolated Gateway, User, Admin, Wallet, Notification, Auth, PostgreSQL, RabbitMQ and MinIO health checks; User registration consumer is running')

    const admin = await account(ctx, 'n08-admin', undefined, 'ADMIN')
    const approvedUser = await account(ctx, 'n08-approved')
    const rejectedUser = await account(ctx, 'n08-rejected')
    const approvedWalletBefore = walletSnapshot(ctx, approvedUser.id)
    const rejectedWalletBefore = walletSnapshot(ctx, rejectedUser.id)
    const approvedWalletApiBefore = (await call(ctx, '/wallets/me', { token: approvedUser.token })).data
    const approvedSocket = await connectNotificationSocket(ctx, approvedUser.token)
    const rejectedSocket = await connectNotificationSocket(ctx, rejectedUser.token)
    sockets.push(approvedSocket.socket, rejectedSocket.socket)
    record(logs, 'PASS synthetic USER accounts and isolated ADMIN account signed in; both KYC Socket.IO clients connected using Gateway tickets')

    const approvedSubmission = await call(ctx, '/users/kyc/documents', {
      method: 'POST', token: approvedUser.token, body: await documents(), expected: 202
    })
    assert.equal(approvedSubmission.data?.kycStatus, 'PENDING')
    const pendingMobile = (await call(ctx, '/users/me/kyc', { token: approvedUser.token })).data
    assert.equal(pendingMobile.kycStatus, 'PENDING')
    assert.equal(pendingMobile.hasKycDocument, true)
    const pendingAdmin = await adminKycRecord(ctx, admin, approvedUser)
    assert.equal(pendingAdmin?.kycStatus, 'PENDING')
    record(logs, 'PASS mobile-used KYC multipart endpoint returned PENDING and Admin GET /kyc listed the submitted profile')

    const approval = await call(ctx, '/admin/kyc/' + approvedUser.profileId + '/review', {
      method: 'POST', token: admin.token, body: { status: 'APPROVED' }
    })
    assert.equal(approval.data?.kycStatus, 'APPROVED')
    await until(() => {
      const current = kycNotifications(ctx, approvedUser.id)
      return current.some(item => item.type === 'KYC_APPROVED') &&
        current.some(item => item.type === 'KYC_TIER_CHANGED') ? current : null
    }, 'Approval and tier notifications did not reach Notification DB', 60000)
    await until(() => walletSnapshot(ctx, approvedUser.id).kycTier === 1,
      'Wallet did not consume the KYC tier event', 60000)
    const oldAccessToken = approvedUser.token
    const oldWalletApi = (await call(ctx, '/wallets/me', { token: oldAccessToken })).data

    const mobileLogin = await call(ctx, '/auth/signin', {
      method: 'POST',
      body: { username: approvedUser.username, password: approvedUser.password },
      headers: { 'x-client-platform': 'mobile' }
    })
    assert.equal(typeof mobileLogin.data?.refreshToken, 'string')
    const refreshToken = mobileLogin.data.refreshToken

    const refreshedSession = await call(ctx, '/auth/refresh', {
      method: 'POST',
      body: { platform: 'mobile', refreshToken },
      headers: { 'x-client-platform': 'mobile' }
    })
    assert.equal(typeof refreshedSession.data?.refreshToken, 'string')
    approvedUser.token = refreshedSession.data.accessToken
    const refreshedWalletApi = (await call(ctx, '/wallets/me', { token: approvedUser.token })).data
    const refreshedClaims = tokenClaims(approvedUser.token)

    const reloginSession = await call(ctx, '/auth/signin', {
      method: 'POST',
      body: { username: approvedUser.username, password: approvedUser.password },
      headers: { 'x-client-platform': 'mobile' }
    })
    assert.equal(typeof reloginSession.data?.refreshToken, 'string')
    approvedUser.token = reloginSession.data.accessToken
    const reloginWalletApi = (await call(ctx, '/wallets/me', { token: approvedUser.token })).data
    const reloginClaims = tokenClaims(approvedUser.token)

    const approvedMobile = (await call(ctx, '/users/me/kyc', { token: approvedUser.token })).data
    assert.equal(approvedMobile.kycStatus, 'APPROVED')
    assert.equal(approvedMobile.kycTier, 1)
    if (oldWalletApi.kycTier !== 1) {
      gaps.push(`Wallet API reports KYC tier ${oldWalletApi.kycTier} with the old access token after the isolated Wallet DB reached tier 1`)
    }
    if (refreshedWalletApi.kycTier !== 1) {
      gaps.push(`Wallet API reports KYC tier ${refreshedWalletApi.kycTier} after refresh after the isolated Wallet DB reached tier 1`)
    }
    if (reloginWalletApi.kycTier !== 1) {
      gaps.push(`Wallet API reports KYC tier ${reloginWalletApi.kycTier} after login again after the isolated Wallet DB reached tier 1`)
    }
    if (oldWalletApi.dailyLimit === approvedWalletApiBefore.dailyLimit ||
        refreshedWalletApi.dailyLimit === approvedWalletApiBefore.dailyLimit ||
        reloginWalletApi.dailyLimit === approvedWalletApiBefore.dailyLimit) {
      gaps.push('Wallet API daily limit remained unchanged in at least one approval session state')
    }
    const approvedInbox = (await call(ctx, '/notifications/me?limit=50', { token: approvedUser.token })).data.notifications
    const approvedTypes = approvedInbox.map(item => item.type)
    assert.ok(approvedTypes.includes('KYC_APPROVED'))
    assert.ok(approvedTypes.includes('KYC_TIER_CHANGED'))
    const approvedEvents = kycNotifications(ctx, approvedUser.id)
    await until(() => approvedEvents.every(item => approvedSocket.events.some(event =>
      event.eventId === item.eventId && event.type === item.type)) ? true : null,
    'Approval events did not reach the user Socket.IO client', 20000)
    for (const event of approvedEvents.filter(item => ['KYC_APPROVED', 'KYC_TIER_CHANGED'].includes(item.type))) {
      assertSocketEventOnce(approvedSocket.events, event.eventId, event.type)
    }
    const adminApproved = await adminKycRecord(ctx, admin, approvedUser, 'APPROVED')
    assert.equal(adminApproved?.kycStatus, 'APPROVED')
    const approvedWalletAfter = walletSnapshot(ctx, approvedUser.id)
    assert.deepEqual(
      { balance: approvedWalletAfter.balance, heldBalance: approvedWalletAfter.heldBalance, ledgerCount: approvedWalletAfter.ledgerCount },
      { balance: approvedWalletBefore.balance, heldBalance: approvedWalletBefore.heldBalance, ledgerCount: approvedWalletBefore.ledgerCount }
    )
    result.approval = {
      mobileStatus: approvedMobile.kycStatus,
      mobileTier: approvedMobile.kycTier,
      adminStatus: approval.data.kycStatus,
      adminListStatus: adminApproved.kycStatus,
      adminTier: approval.data.kycTier,
      notificationTypes: approvedEvents.map(item => item.type),
      socketTypes: approvedSocket.events.map(item => item.type),
      walletBefore: { kycTier: approvedWalletApiBefore.kycTier, dailyLimit: approvedWalletApiBefore.dailyLimit, monthlyLimit: approvedWalletApiBefore.monthlyLimit },
      walletOldToken: { kycTier: oldWalletApi.kycTier, dailyLimit: oldWalletApi.dailyLimit, monthlyLimit: oldWalletApi.monthlyLimit, jwtClaims: tokenClaims(oldAccessToken) },
      walletAfterRefresh: { kycTier: refreshedWalletApi.kycTier, dailyLimit: refreshedWalletApi.dailyLimit, monthlyLimit: refreshedWalletApi.monthlyLimit, jwtClaims: refreshedClaims },
      walletAfterLoginAgain: { kycTier: reloginWalletApi.kycTier, dailyLimit: reloginWalletApi.dailyLimit, monthlyLimit: reloginWalletApi.monthlyLimit, jwtClaims: reloginClaims },
      walletApiMatchesApprovedTier: oldWalletApi.kycTier === 1 && refreshedWalletApi.kycTier === 1 && reloginWalletApi.kycTier === 1,
      walletApiDailyLimitChanged: oldWalletApi.dailyLimit !== approvedWalletApiBefore.dailyLimit &&
        refreshedWalletApi.dailyLimit !== approvedWalletApiBefore.dailyLimit &&
        reloginWalletApi.dailyLimit !== approvedWalletApiBefore.dailyLimit,
      ledgerBefore: approvedWalletBefore,
      ledgerAfter: approvedWalletAfter
    }
    record(logs, 'PASS Admin approval reached mobile KYC, GET /notifications/me and Socket.IO')
    if (gaps.length) record(logs, 'FAIL Wallet API tier/limit assertions: ' + gaps.join('; '))

    const rejectedSubmission = await call(ctx, '/users/kyc/documents', {
      method: 'POST', token: rejectedUser.token, body: await documents(), expected: 202
    })
    assert.equal(rejectedSubmission.data?.kycStatus, 'PENDING')
    assert.equal((await adminKycRecord(ctx, admin, rejectedUser))?.kycStatus, 'PENDING')
    const rawReason = 'Reason with line break\nand tab\t' + 'x'.repeat(260)
    const rejection = await call(ctx, '/admin/kyc/' + rejectedUser.profileId + '/review', {
      method: 'POST', token: admin.token, body: { status: 'REJECTED', detail: rawReason }
    })
    assert.equal(rejection.data?.kycStatus, 'REJECTED')
    await until(() => {
      const current = kycNotifications(ctx, rejectedUser.id)
      return current.some(item => item.type === 'KYC_REJECTED') ? current : null
    }, 'KYC rejection notification did not reach Notification DB', 60000)
    const rejectionEvents = kycNotifications(ctx, rejectedUser.id)
    const rejectionEvent = rejectionEvents.find(item => item.type === 'KYC_REJECTED')
    await until(() => rejectedSocket.events.some(event =>
      event.eventId === rejectionEvent.eventId && event.type === rejectionEvent.type) ? true : null,
    'KYC rejection event did not reach the user Socket.IO client', 20000)
    const rejectedInbox = (await call(ctx, '/notifications/me?limit=50', { token: rejectedUser.token })).data.notifications
    const rejectionNotification = rejectedInbox.find(item => item.eventId === rejectionEvent.eventId)
    assert.ok(rejectionNotification)
    const displayedReason = rejectionNotification.message.split('Lý do: ')[1]?.replace(/\.$/, '') ?? ''
    assert.equal(Array.from(displayedReason).length, 200)
    assert.equal(/[\u0000-\u001f\u007f-\u009f]/.test(displayedReason), false)
    assertSocketEventOnce(rejectedSocket.events, rejectionEvent.eventId, 'KYC_REJECTED')
    const rejectedMobile = (await call(ctx, '/users/me/kyc', { token: rejectedUser.token })).data
    assert.equal(rejectedMobile.kycStatus, 'REJECTED')
    assert.equal(rejectedMobile.kycTier, 0)

    const resubmission = await call(ctx, '/users/kyc/documents', {
      method: 'POST', token: rejectedUser.token, body: await documents(), expected: 202
    })
    assert.equal(resubmission.data?.kycStatus, 'PENDING')
    const resubmittedAdmin = await adminKycRecord(ctx, admin, rejectedUser)
    assert.equal(resubmittedAdmin?.kycStatus, 'PENDING')
    const rejectedWalletAfter = walletSnapshot(ctx, rejectedUser.id)
    assert.deepEqual(
      { balance: rejectedWalletAfter.balance, heldBalance: rejectedWalletAfter.heldBalance, ledgerCount: rejectedWalletAfter.ledgerCount },
      { balance: rejectedWalletBefore.balance, heldBalance: rejectedWalletBefore.heldBalance, ledgerCount: rejectedWalletBefore.ledgerCount }
    )
    result.rejectionAndResubmission = {
      mobileStatusAfterReview: rejectedMobile.kycStatus,
      adminStatusAfterResubmission: resubmittedAdmin.kycStatus,
      notificationType: rejectionEvent.type,
      displayedReasonCharacters: Array.from(displayedReason).length,
      displayedReasonContainsControlCharacters: /[\u0000-\u001f\u007f-\u009f]/.test(displayedReason),
      socketType: rejectionNotification.type,
      ledgerBefore: rejectedWalletBefore,
      ledgerAfter: rejectedWalletAfter
    }
    result.notificationApi = {
      approvedUserTypes: approvedTypes.filter(type => type.startsWith('KYC_')),
      rejectedUserTypes: rejectedInbox.map(item => item.type).filter(type => type.startsWith('KYC_'))
    }
    record(logs, 'PASS rejection reason was limited to 200 display characters without control characters; mobile resubmission returned to PENDING and Admin listed it')
    record(logs, 'PASS KYC approval, rejection and resubmission left both users’ balances, held balances and ledger counts unchanged')
    result.gaps = gaps
    result.status = gaps.length ? 'FAIL' : 'PASS'
  } catch (error) {
    failure = error
    result.status = 'FAIL'
    result.error = error.message
    result.requests = ctx.requests.slice(-30)
    record(logs, `FAIL ${error.message}`)
  } finally {
    for (const socket of sockets) socket.close()
    result.cleanup = cleanupProject(ctx, keep, logs)
    if (result.cleanup === 'FAIL') result.status = 'FAIL'
    result.finishedAt = new Date().toISOString()
    persistEvidence('N08', result, logs)
  }

  if (failure || result.status !== 'PASS') process.exitCode = 1
}

void main().catch(error => {
  console.error('N08 acceptance failed:', error)
  process.exitCode = 1
})
