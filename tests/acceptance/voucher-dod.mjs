import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import crypto, { generateKeyPairSync, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const BACKEND_ROOT = path.resolve(__dirname, '../..')
const FRONTEND_ROOT = path.resolve(BACKEND_ROOT, '../PTPMHDV_Frontend')
const PAYMENT_DIR = path.join(BACKEND_ROOT, 'services/payment-service')
const UTILITIES_DIR = path.join(BACKEND_ROOT, 'services/utilities-service')
const GATEWAY_DIR = path.join(BACKEND_ROOT, 'gateway')

const COMPOSE_PROJECT = 'finvault-voucher-dod-e2e'
const PG_PORT = 15442
const REDIS_PORT = 16379
const PAYMENT_PORT = 13005
const UTILITIES_PORT = 13008
const GATEWAY_PORT = 13000

const PG_USER = 'voucher_dod'
const PG_PASS = 'voucher_dod_local_only'
const PAY_DB_URL = `postgresql://${PG_USER}:${PG_PASS}@127.0.0.1:${PG_PORT}/payment_dod_test?schema=public`
const UTIL_DB_URL = `postgresql://${PG_USER}:${PG_PASS}@127.0.0.1:${PG_PORT}/utilities_dod_test?schema=public`

const ACCESS_TOKEN_SECRET = 'synthetic-voucher-dod-e2e-access-secret'
const INTERNAL_KEY = 'synthetic-voucher-dod-e2e-internal-key'

const USER_A_ID = '11111111-1111-4111-8111-111111111111'
const USER_B_ID = '22222222-2222-4222-8222-222222222222'
const ADMIN_ID = '99999999-9999-4999-8999-999999999999'
const MERCHANT_ID = '33333333-3333-4333-8333-333333333333'
const MERCHANT_OWNER_ID = '44444444-4444-4444-8444-444444444444'
const OUTLET_ID = '55555555-5555-4555-8555-555555555555'
const FAKE_QR_TOKEN = 'djF8bWVyY2hhbnR8b3V0bGV0fENPREUxfDE3MDAwMDAwMDA.dodE2eSignature'

const isWindows = process.platform === 'win32'
const npxBin = isWindows ? 'npx.cmd' : 'npx'

function base64Url(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8')
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
}

function signHs256Jwt(payload, secret) {
  const header = base64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const body = base64Url(JSON.stringify(payload))
  const signingInput = `${header}.${body}`
  const sig = crypto.createHmac('sha256', secret).update(signingInput).digest()
  return `${signingInput}.${base64Url(sig)}`
}

function signEs256Jwt(payload, privateKeyPem) {
  const header = base64Url(JSON.stringify({ alg: 'ES256', typ: 'JWT' }))
  const body = base64Url(JSON.stringify(payload))
  const signingInput = `${header}.${body}`
  const sig = crypto.sign('sha256', Buffer.from(signingInput, 'utf8'), {
    key: privateKeyPem,
    dsaEncoding: 'ieee-p1363'
  })
  return `${signingInput}.${base64Url(sig)}`
}

function gitShortSha(cwd) {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd, encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

function runSync(cmd, args, options = {}) {
  execFileSync(cmd, args, {
    stdio: 'pipe',
    shell: isWindows && cmd.endsWith('.cmd'),
    ...options
  })
}

function runAsync(cmd, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
      ...options
    })
    let out = ''
    child.stdout.on('data', (c) => {
      out += c.toString()
    })
    child.stderr.on('data', (c) => {
      out += c.toString()
    })
    child.on('error', reject)
    child.on('exit', (code) => {
      if (code === 0) resolve(out)
      else reject(new Error(`Command failed (${code}): ${out}`))
    })
  })
}

async function waitForHealth(url, label, timeoutMs = 25_000) {
  const deadline = Date.now() + timeoutMs
  let lastError = ''
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url)
      if (res.ok) return
      lastError = `HTTP ${res.status}`
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err)
    }
    await new Promise((r) => setTimeout(r, 300))
  }
  throw new Error(`${label} failed to become healthy at ${url}: ${lastError}`)
}

const SECRET_FILE_ENV_KEYS = [
  'GATEWAY_PUBLIC_KEY_FILE',
  'GATEWAY_PRIVATE_KEY_FILE',
  'INTERNAL_KEY_FILE',
  'ACCESS_TOKEN_SECRET_FILE',
  'AUTH_TXN_PUBLIC_KEY_FILE',
  'REDIS_URL_FILE'
]

function buildCleanEnv(extra = {}) {
  const merged = { ...process.env, ...extra }
  for (const key of SECRET_FILE_ENV_KEYS) {
    delete merged[key]
  }
  return merged
}

function prismaCliPath(cwd) {
  return path.join(cwd, 'node_modules/prisma/build/index.js')
}

function tsxCliPath(cwd) {
  return path.join(cwd, 'node_modules/tsx/dist/cli.mjs')
}

function spawnTsxService(cwd, script, env, label) {
  const child = spawn(process.execPath, [tsxCliPath(cwd), '-e', script], {
    cwd,
    env: buildCleanEnv(env),
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false
  })
  let logs = ''
  child.stdout.on('data', (chunk) => {
    logs += chunk.toString()
  })
  child.stderr.on('data', (chunk) => {
    logs += chunk.toString()
  })
  child.on('exit', (code) => {
    if (code !== null && code !== 0) {
      console.error(`[${label}] exited with code ${code}\n${logs.slice(-1000)}`)
    }
  })
  return child
}

function killChild(child) {
  if (!child || child.killed || child.exitCode !== null) return
  if (isWindows && child.pid) {
    try {
      execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      return
    } catch {
      // fall through
    }
  }
  try {
    child.kill('SIGTERM')
  } catch {
    // ignore
  }
}

async function httpJson(url, options = {}) {
  const res = await fetch(url, options)
  const text = await res.text()
  let json = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = { raw: text }
  }
  return { status: res.status, body: json }
}

async function main() {
  const startedAt = new Date().toISOString()
  const backendSha = gitShortSha(BACKEND_ROOT)
  const frontendSha = gitShortSha(FRONTEND_ROOT)

  console.log('=================================================================')
  console.log('FINVAULT VOUCHER - DOT 5 E2E ACCEPTANCE RUNNER (5 DoD CRITERIA)')
  console.log(`Timestamp   : ${startedAt}`)
  console.log(`Backend SHA : ${backendSha}`)
  console.log(`Frontend SHA: ${frontendSha}`)
  console.log('=================================================================')

  const gatewayKeys = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' }
  })
  const authTxnKeys = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' }
  })

  const composeFile = path.join(os.tmpdir(), `docker-compose-${COMPOSE_PROJECT}-${Date.now()}.yml`)
  fs.writeFileSync(
    composeFile,
    `services:
  postgres-dod:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: ${PG_USER}
      POSTGRES_PASSWORD: ${PG_PASS}
      POSTGRES_DB: payment_dod_test
    ports:
      - "127.0.0.1:${PG_PORT}:5432"
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${PG_USER} -d payment_dod_test"]
      interval: 2s
      timeout: 3s
      retries: 20
  redis-dod:
    image: redis:7-alpine
    ports:
      - "127.0.0.1:${REDIS_PORT}:6379"
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 2s
      timeout: 3s
      retries: 20
`,
    'utf8'
  )

  const walletCalls = []
  let walletServer
  let merchantServer
  const children = []

  try {
    // 1. Start isolated PostgreSQL 16 via Docker Compose
    console.log('[Setup] Starting isolated PostgreSQL 16 container (-p finvault-voucher-dod-e2e)...')
    runSync('docker', ['compose', '-p', COMPOSE_PROJECT, '-f', composeFile, 'up', '-d', '--wait'])
    runSync('docker', [
      'compose',
      '-p',
      COMPOSE_PROJECT,
      '-f',
      composeFile,
      'exec',
      '-T',
      'postgres-dod',
      'psql',
      '-U',
      PG_USER,
      '-d',
      'payment_dod_test',
      '-c',
      'CREATE DATABASE utilities_dod_test;'
    ])

    // 2. Apply migrations + seed default vouchers
    console.log('[Setup] Applying Prisma migrations for payment-service and utilities-service...')
    runSync(process.execPath, [prismaCliPath(PAYMENT_DIR), 'migrate', 'deploy'], {
      cwd: PAYMENT_DIR,
      env: buildCleanEnv({ DATABASE_URL: PAY_DB_URL })
    })
    runSync(process.execPath, [prismaCliPath(UTILITIES_DIR), 'migrate', 'deploy'], {
      cwd: UTILITIES_DIR,
      env: buildCleanEnv({ DATABASE_URL: UTIL_DB_URL })
    })

    console.log('[Setup] Seeding 4 default vouchers (CHAOBAN, QR10, NAPTHE5K, HOADON15K)...')
    runSync(process.execPath, [tsxCliPath(PAYMENT_DIR), 'scripts/seed-vouchers.ts'], {
      cwd: PAYMENT_DIR,
      env: buildCleanEnv({
        DATABASE_URL: PAY_DB_URL,
        PAYMENT_DATABASE_URL: PAY_DB_URL
      })
    })

    // 3. Start mock wallet-service and merchant-service
    walletServer = http.createServer((req, res) => {
      const chunks = []
      req.on('data', (c) => chunks.push(c))
      req.on('end', () => {
        const bodyText = Buffer.concat(chunks).toString('utf8')
        const parsed = bodyText ? JSON.parse(bodyText) : {}
        const url = req.url || ''
        const match = /^\/api\/wallets\/([^/]+)\/(.+)$/.exec(url)
        if (match) {
          walletCalls.push({
            userId: match[1],
            action: match[2],
            ...parsed
          })
        }
        res.statusCode = 200
        res.setHeader('content-type', 'application/json')
        res.end(
          JSON.stringify({
            success: true,
            data: { status: 'ACTIVE', balance: '9999999', availableBalance: '9999999', ok: true }
          })
        )
      })
    })
    walletServer.listen(0, '127.0.0.1')
    await once(walletServer, 'listening')
    const walletUrl = `http://127.0.0.1:${walletServer.address().port}`

    merchantServer = http.createServer((req, res) => {
      const url = req.url || ''
      res.statusCode = 200
      res.setHeader('content-type', 'application/json')
      if (url.includes('/qr/resolve')) {
        res.end(
          JSON.stringify({
            success: true,
            data: {
              merchantId: MERCHANT_ID,
              outletId: OUTLET_ID,
              outletCode: 'SHOP01',
              businessName: 'FinVault Coffee',
              outletName: 'CN 1',
              active: true,
              ownerId: MERCHANT_OWNER_ID
            }
          })
        )
        return
      }
      res.end(JSON.stringify({ success: true, data: { active: true, status: 'APPROVED' } }))
    })
    merchantServer.listen(0, '127.0.0.1')
    await once(merchantServer, 'listening')
    const merchantUrl = `http://127.0.0.1:${merchantServer.address().port}`

    // 4. Start real payment-service, utilities-service, and api-gateway
    const commonEnv = {
      NODE_ENV: 'test',
      INTERNAL_KEY,
      GATEWAY_PUBLIC_KEY: gatewayKeys.publicKey
    }

    const paymentUrl = `http://127.0.0.1:${PAYMENT_PORT}`
    const utilitiesUrl = `http://127.0.0.1:${UTILITIES_PORT}`
    const gatewayUrl = `http://127.0.0.1:${GATEWAY_PORT}`

    console.log('[Setup] Starting real payment-service, utilities-service, and api-gateway...')
    children.push(
      spawnTsxService(
        PAYMENT_DIR,
        `import app from './src/app'; app.listen(${PAYMENT_PORT}, '127.0.0.1', () => console.log('payment ready'));`,
        {
          ...commonEnv,
          PORT: String(PAYMENT_PORT),
          DATABASE_URL: PAY_DB_URL,
          PAYMENT_DATABASE_URL: PAY_DB_URL,
          WALLET_SERVICE_URL: walletUrl,
          MERCHANT_SERVICE_URL: merchantUrl,
          AUTH_TXN_PUBLIC_KEY: authTxnKeys.publicKey
        },
        'payment-service'
      )
    )

    children.push(
      spawnTsxService(
        UTILITIES_DIR,
        `import { createDefaultAppOptions, createUtilityApp } from './src/app'; const app = createUtilityApp(createDefaultAppOptions()); app.listen(${UTILITIES_PORT}, '127.0.0.1', () => console.log('utilities ready'));`,
        {
          ...commonEnv,
          PORT: String(UTILITIES_PORT),
          DATABASE_URL: UTIL_DB_URL,
          PAYMENT_SERVICE_URL: paymentUrl,
          MOCK_PROVIDER_ENABLED: 'false',
          RECOVERY_ENABLED: 'false'
        },
        'utilities-service'
      )
    )

    children.push(
      spawnTsxService(
        GATEWAY_DIR,
        `import app from './src/app'; app.listen(${GATEWAY_PORT}, '127.0.0.1', () => console.log('gateway ready'));`,
        {
          ...commonEnv,
          NODE_ENV: 'development',
          PORT: String(GATEWAY_PORT),
          REDIS_URL: `redis://127.0.0.1:${REDIS_PORT}`,
          ACCESS_TOKEN_SECRET,
          GATEWAY_PRIVATE_KEY: gatewayKeys.privateKey,
          PAYMENT_SERVICE_URL: paymentUrl,
          UTILITIES_SERVICE_URL: utilitiesUrl
        },
        'api-gateway'
      )
    )

    await Promise.all([
      waitForHealth(`${paymentUrl}/health`, 'payment-service'),
      waitForHealth(`${utilitiesUrl}/health`, 'utilities-service'),
      waitForHealth(`${gatewayUrl}/health`, 'api-gateway')
    ])
    console.log('[Setup] All 3 real HTTP services are healthy.\n')

    const nowSec = Math.floor(Date.now() / 1000)
    const userAToken = signHs256Jwt(
      { userId: USER_A_ID, role: 'USER', kycTier: 1, iat: nowSec, exp: nowSec + 300 },
      ACCESS_TOKEN_SECRET
    )
    const userBToken = signHs256Jwt(
      { userId: USER_B_ID, role: 'USER', kycTier: 1, iat: nowSec, exp: nowSec + 300 },
      ACCESS_TOKEN_SECRET
    )
    const adminToken = signHs256Jwt(
      { userId: ADMIN_ID, role: 'ADMIN', kycTier: 2, iat: nowSec, exp: nowSec + 300 },
      ACCESS_TOKEN_SECRET
    )

    const authHeaders = (token, extra = {}) => ({
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...extra
    })

    // =========================================================================
    // DoD-1: Discover & Claim voucher, perUserLimit & parallel totalQuota=1
    // =========================================================================
    {
      const listRes = await httpJson(`${gatewayUrl}/api/vouchers`, {
        headers: authHeaders(userAToken)
      })
      assert.equal(listRes.status, 200)
      const codes = listRes.body.data.map((v) => v.code).sort()
      assert.deepEqual(codes, ['CHAOBAN', 'HOADON15K', 'NAPTHE5K', 'QR10'])
      const chaoban = listRes.body.data.find((v) => v.code === 'CHAOBAN')
      assert.equal(chaoban.isClaimedByMe, false)
      assert.equal(chaoban.remainingQuota, 500)

      const claim1 = await httpJson(`${gatewayUrl}/api/vouchers/CHAOBAN/claim`, {
        method: 'POST',
        headers: authHeaders(userAToken)
      })
      assert.equal(claim1.status, 201)
      assert.equal(claim1.body.data.status, 'CLAIMED')

      const claimDup = await httpJson(`${gatewayUrl}/api/vouchers/CHAOBAN/claim`, {
        method: 'POST',
        headers: authHeaders(userAToken)
      })
      assert.equal(claimDup.status, 409)
      assert.equal(claimDup.body.error.code, 'VOUCHER_ALREADY_CLAIMED')

      // Create QUOTA1 (totalQuota = 1) via Admin API, then race User A & User B
      const createQuota1 = await httpJson(`${gatewayUrl}/api/admin/vouchers`, {
        method: 'POST',
        headers: authHeaders(adminToken),
        body: JSON.stringify({
          code: 'QUOTA1',
          title: 'Race Quota 1',
          discountType: 'FIXED',
          discountValue: '10000',
          minOrderAmount: '20000',
          applicableTypes: ['MERCHANT_QR'],
          totalQuota: 1,
          perUserLimit: 1,
          startAt: '2026-01-01T00:00:00.000Z',
          endAt: '2027-12-31T23:59:59.000Z'
        })
      })
      assert.equal(createQuota1.status, 201)

      const [raceA, raceB] = await Promise.all([
        httpJson(`${gatewayUrl}/api/vouchers/QUOTA1/claim`, {
          method: 'POST',
          headers: authHeaders(userAToken)
        }),
        httpJson(`${gatewayUrl}/api/vouchers/QUOTA1/claim`, {
          method: 'POST',
          headers: authHeaders(userBToken)
        })
      ])
      const statuses = [raceA.status, raceB.status].sort()
      assert.deepEqual(statuses, [201, 409])
      const loser = raceA.status === 409 ? raceA : raceB
      assert.equal(loser.body.error.code, 'VOUCHER_OUT_OF_QUOTA')
      console.log('[E2E] PASS DoD-1: Discover 4 seeded vouchers, atomic claim, perUserLimit (409), parallel quota=1 race (201 + 409 VOUCHER_OUT_OF_QUOTA)')
    }

    // =========================================================================
    // DoD-2: Merchant QR & Utilities Topup apply voucher -> hold finalAmount, P2P blocked
    // =========================================================================
    {
      // 2A. Merchant QR with QR10 (10% off 100,000 = 10,000 -> final 90,000)
      const claimQr10 = await httpJson(`${gatewayUrl}/api/vouchers/QR10/claim`, {
        method: 'POST',
        headers: authHeaders(userAToken)
      })
      assert.equal(claimQr10.status, 201)

      const previewQr = await httpJson(`${gatewayUrl}/api/vouchers/preview`, {
        method: 'POST',
        headers: authHeaders(userAToken),
        body: JSON.stringify({
          voucherCode: 'QR10',
          paymentType: 'MERCHANT_QR',
          amount: '100000'
        })
      })
      assert.equal(previewQr.status, 200)
      assert.equal(previewQr.body.data.eligible, true)
      assert.equal(previewQr.body.data.originalAmount, '100000')
      assert.equal(previewQr.body.data.discountAmount, '10000')
      assert.equal(previewQr.body.data.finalAmount, '90000')

      const holdCountBefore = walletCalls.filter((c) => c.action === 'hold').length
      const qrCheckout = await httpJson(`${gatewayUrl}/api/payments/merchant/checkout`, {
        method: 'POST',
        headers: authHeaders(userAToken, { 'Idempotency-Key': `dod2-qr-${randomUUID()}` }),
        body: JSON.stringify({
          qrToken: FAKE_QR_TOKEN,
          amount: '100000',
          voucherCode: 'QR10'
        })
      })
      assert.equal(qrCheckout.status, 201)
      assert.equal(qrCheckout.body.data.originalAmount, '100000')
      assert.equal(qrCheckout.body.data.discountAmount, '10000')
      assert.equal(qrCheckout.body.data.amount, '90000')

      const holdCalls = walletCalls.filter((c) => c.action === 'hold')
      assert.equal(holdCalls.length, holdCountBefore + 1)
      assert.equal(holdCalls[holdCalls.length - 1].amount, '90000')

      const paymentId = qrCheckout.body.data.id
      const txnNow = Math.floor(Date.now() / 1000)
      const txnToken = signEs256Jwt(
        {
          iss: 'finvault-auth-service',
          aud: 'finvault-payment-service',
          sub: USER_A_ID,
          paymentId,
          amount: '90000',
          jti: randomUUID(),
          iat: txnNow,
          exp: txnNow + 60
        },
        authTxnKeys.privateKey
      )

      const qrConfirm = await httpJson(`${gatewayUrl}/api/payments/${paymentId}/confirm`, {
        method: 'POST',
        headers: authHeaders(userAToken, { 'X-Transaction-Token': txnToken })
      })
      assert.equal(qrConfirm.status, 200)
      assert.equal(qrConfirm.body.data.status, 'SUCCESS')

      const myUsed = await httpJson(`${gatewayUrl}/api/vouchers/me?status=USED`, {
        headers: authHeaders(userAToken)
      })
      assert.equal(myUsed.status, 200)
      const usedQr10 = myUsed.body.data.find((uv) => uv.voucher.code === 'QR10')
      assert.ok(usedQr10)
      assert.equal(usedQr10.voucher.usedCount, 1)

      // 2B. Utilities Topup with NAPTHE5K (50,000 - 5,000 = 45,000)
      const claimNapthe = await httpJson(`${gatewayUrl}/api/vouchers/NAPTHE5K/claim`, {
        method: 'POST',
        headers: authHeaders(userAToken)
      })
      assert.equal(claimNapthe.status, 201)

      const utilTopup = await httpJson(`${gatewayUrl}/api/utilities/topup`, {
        method: 'POST',
        headers: authHeaders(userAToken, { 'Idempotency-Key': `dod2-util-${randomUUID()}` }),
        body: JSON.stringify({
          phone: '0912345678',
          amount: '50000',
          voucherCode: 'NAPTHE5K'
        })
      })
      assert.equal(utilTopup.status, 201)
      assert.equal(utilTopup.body.data.discountAmount, '5000')
      assert.equal(utilTopup.body.data.finalAmount, '45000')
      assert.equal(utilTopup.body.data.voucherCode, 'NAPTHE5K')

      const lastHold = walletCalls.filter((c) => c.action === 'hold').at(-1)
      assert.equal(lastHold.amount, '45000')

      // 2C. P2P WALLET_TRANSFER strictly blocked
      const previewP2p = await httpJson(`${gatewayUrl}/api/vouchers/preview`, {
        method: 'POST',
        headers: authHeaders(userAToken),
        body: JSON.stringify({
          voucherCode: 'CHAOBAN',
          paymentType: 'WALLET_TRANSFER',
          amount: '100000'
        })
      })
      assert.equal(previewP2p.status, 200)
      assert.equal(previewP2p.body.data.eligible, false)
      assert.equal(previewP2p.body.data.errorCode, 'VOUCHER_NOT_APPLICABLE')

      const p2pCheckout = await httpJson(`${gatewayUrl}/api/payments/checkout`, {
        method: 'POST',
        headers: authHeaders(userAToken, { 'Idempotency-Key': `dod2-p2p-${randomUUID()}` }),
        body: JSON.stringify({
          amount: '100000',
          type: 'WALLET_TRANSFER',
          destinationUserId: USER_B_ID,
          voucherCode: 'CHAOBAN'
        })
      })
      assert.equal(p2pCheckout.status, 400)
      assert.equal(p2pCheckout.body.error.code, 'VOUCHER_NOT_APPLICABLE')

      console.log('[E2E] PASS DoD-2: Merchant QR (QR10 hold 90000 + confirm USED), Utilities Topup (NAPTHE5K hold 45000), P2P blocked (VOUCHER_NOT_APPLICABLE)')
    }

    // =========================================================================
    // DoD-3: Two parallel checkouts with same UserVoucher -> 1 RESERVED, 1 409 VOUCHER_IN_USE
    // =========================================================================
    let reservedPaymentId = ''
    {
      const [c1, c2] = await Promise.all([
        httpJson(`${gatewayUrl}/api/payments/merchant/checkout`, {
          method: 'POST',
          headers: authHeaders(userAToken, { 'Idempotency-Key': `dod3-race-1-${randomUUID()}` }),
          body: JSON.stringify({
            qrToken: FAKE_QR_TOKEN,
            amount: '50000',
            voucherCode: 'CHAOBAN'
          })
        }),
        httpJson(`${gatewayUrl}/api/payments/merchant/checkout`, {
          method: 'POST',
          headers: authHeaders(userAToken, { 'Idempotency-Key': `dod3-race-2-${randomUUID()}` }),
          body: JSON.stringify({
            qrToken: FAKE_QR_TOKEN,
            amount: '50000',
            voucherCode: 'CHAOBAN'
          })
        })
      ])

      const statuses = [c1.status, c2.status].sort()
      assert.deepEqual(statuses, [201, 409])
      const winner = c1.status === 201 ? c1 : c2
      const loser = c1.status === 409 ? c1 : c2
      assert.equal(loser.body.error.code, 'VOUCHER_IN_USE')
      reservedPaymentId = winner.body.data.id

      console.log('[E2E] PASS DoD-3: 2 parallel Merchant QR checkouts with same CHAOBAN -> 1 RESERVED (201), 1 rejected (409 VOUCHER_IN_USE)')
    }

    // =========================================================================
    // DoD-4: Cancel & Hold Expiry (5 min) release UserVoucher back to CLAIMED
    // =========================================================================
    {
      const releaseBeforeCancel = walletCalls.filter((c) => c.action === 'release').length
      const cancelRes = await httpJson(`${gatewayUrl}/api/payments/${reservedPaymentId}/cancel`, {
        method: 'POST',
        headers: authHeaders(userAToken)
      })
      assert.equal(cancelRes.status, 200)
      assert.equal(cancelRes.body.data.status, 'CANCELLED')
      assert.equal(
        walletCalls.filter((c) => c.action === 'release').length,
        releaseBeforeCancel + 1
      )

      const meAfterCancel = await httpJson(`${gatewayUrl}/api/vouchers/me?status=CLAIMED`, {
        headers: authHeaders(userAToken)
      })
      assert.ok(meAfterCancel.body.data.some((uv) => uv.voucher.code === 'CHAOBAN'))

      // Create a new order holding CHAOBAN, backdate holdExpiresAt by 6 minutes, run sweepExpiredPayments
      const expCheckout = await httpJson(`${gatewayUrl}/api/payments/merchant/checkout`, {
        method: 'POST',
        headers: authHeaders(userAToken, { 'Idempotency-Key': `dod4-exp-${randomUUID()}` }),
        body: JSON.stringify({
          qrToken: FAKE_QR_TOKEN,
          amount: '50000',
          voucherCode: 'CHAOBAN'
        })
      })
      assert.equal(expCheckout.status, 201)
      const expPaymentId = expCheckout.body.data.id

      const releaseBeforeSweep = walletCalls.filter((c) => c.action === 'release').length
      await runAsync(
        process.execPath,
        [
          tsxCliPath(PAYMENT_DIR),
          '-e',
          `import { prisma } from './src/utils/prisma'; import { sweepExpiredPayments } from './src/jobs/payment-expiry.job'; (async () => { await prisma.payment.update({ where: { id: '${expPaymentId}' }, data: { holdExpiresAt: new Date(Date.now() - 6 * 60 * 1000) } }); const res = await sweepExpiredPayments({ paymentId: '${expPaymentId}' }); if (res.expired !== 1) throw new Error('Expected expired=1, got ' + JSON.stringify(res)); await prisma.$disconnect(); })();`
        ],
        {
          cwd: PAYMENT_DIR,
          env: buildCleanEnv({
            ...commonEnv,
            DATABASE_URL: PAY_DB_URL,
            PAYMENT_DATABASE_URL: PAY_DB_URL,
            WALLET_SERVICE_URL: walletUrl
          })
        }
      )

      assert.equal(
        walletCalls.filter((c) => c.action === 'release').length,
        releaseBeforeSweep + 1
      )

      const meAfterSweep = await httpJson(`${gatewayUrl}/api/vouchers/me?status=CLAIMED`, {
        headers: authHeaders(userAToken)
      })
      assert.ok(meAfterSweep.body.data.some((uv) => uv.voucher.code === 'CHAOBAN'))

      console.log('[E2E] PASS DoD-4: Cancel Merchant QR & 5-minute hold expiry sweep both release wallet hold and return CHAOBAN to CLAIMED')
    }

    // =========================================================================
    // DoD-5: Admin creates & pauses voucher, USER role blocked 403, PAUSED blocks claim 400
    // =========================================================================
    {
      const forbiddenCreate = await httpJson(`${gatewayUrl}/api/admin/vouchers`, {
        method: 'POST',
        headers: authHeaders(userAToken),
        body: JSON.stringify({
          code: 'SHOULDFAIL',
          title: 'Forbidden',
          discountType: 'FIXED',
          discountValue: '10000',
          totalQuota: 5,
          startAt: '2026-01-01T00:00:00.000Z',
          endAt: '2027-12-31T23:59:59.000Z'
        })
      })
      assert.equal(forbiddenCreate.status, 403)

      const adminCreate = await httpJson(`${gatewayUrl}/api/admin/vouchers`, {
        method: 'POST',
        headers: authHeaders(adminToken),
        body: JSON.stringify({
          code: 'DODADMIN',
          title: 'DoD Admin Campaign',
          discountType: 'FIXED',
          discountValue: '15000',
          minOrderAmount: '50000',
          applicableTypes: ['MERCHANT_QR', 'PHONE_TOPUP'],
          totalQuota: 50,
          perUserLimit: 1,
          startAt: '2026-01-01T00:00:00.000Z',
          endAt: '2027-12-31T23:59:59.000Z'
        })
      })
      assert.equal(adminCreate.status, 201)
      const dodAdminId = adminCreate.body.data.id

      const adminList = await httpJson(`${gatewayUrl}/api/admin/vouchers?search=DODADMIN`, {
        headers: authHeaders(adminToken)
      })
      assert.equal(adminList.status, 200)
      assert.ok(adminList.body.data.some((v) => v.id === dodAdminId && v.stats))

      const adminPause = await httpJson(`${gatewayUrl}/api/admin/vouchers/${dodAdminId}/status`, {
        method: 'PATCH',
        headers: authHeaders(adminToken),
        body: JSON.stringify({ status: 'PAUSED' })
      })
      assert.equal(adminPause.status, 200)
      assert.equal(adminPause.body.data.status, 'PAUSED')

      const claimPaused = await httpJson(`${gatewayUrl}/api/vouchers/DODADMIN/claim`, {
        method: 'POST',
        headers: authHeaders(userAToken)
      })
      assert.equal(claimPaused.status, 400)
      assert.equal(claimPaused.body.error.code, 'VOUCHER_NOT_APPLICABLE')

      console.log('[E2E] PASS DoD-5: USER blocked 403 on /api/admin/vouchers; ADMIN creates/lists/pauses DODADMIN; PAUSED blocks claim with 400 VOUCHER_NOT_APPLICABLE')
    }

    console.log('\n=================================================================')
    console.log('SUMMARY: 5/5 DoD CRITERIA PASSED [E2E]')
    console.log('=================================================================')
  } finally {
    console.log('\n[Cleanup] Stopping services, mock servers, and isolated PostgreSQL container...')
    for (const child of children) {
      killChild(child)
    }
    if (walletServer) {
      await new Promise((resolve) => walletServer.close(resolve))
    }
    if (merchantServer) {
      await new Promise((resolve) => merchantServer.close(resolve))
    }
    try {
      runSync('docker', ['compose', '-p', COMPOSE_PROJECT, '-f', composeFile, 'down', '-v'])
    } catch (err) {
      console.error('[Cleanup] docker compose down error:', err)
    }
    try {
      fs.unlinkSync(composeFile)
    } catch {
      // ignore
    }
    console.log('[Cleanup] Done.')
  }
}

main().catch((err) => {
  console.error('\n[E2E] FAILED:', err)
  process.exit(1)
})
