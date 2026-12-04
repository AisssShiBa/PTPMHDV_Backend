import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { account, call, command, docker, hostReady, prepare, root, sql, until, uuid } from './week2/runtime.mjs'
import { checkout, confirm, setupPin } from './week2/p2p-scenarios.mjs'
import {
  assertSocketEventOnce,
  cleanupProject,
  connectNotificationSocket,
  persistEvidence,
  record,
  uuidQuery
} from './n-live-support.mjs'

const keep = process.argv.includes('--keep')
const serviceRequire = createRequire(resolve(root, 'services/notification-service/package.json'))
const { createPublisher } = serviceRequire('finvault-events')

function paymentEventId(ctx, paymentId) {
  const result = sql(ctx, 'payment_service', `SELECT id FROM "OutboxEvent"
    WHERE "aggregateId"=${uuidQuery(paymentId)} AND "eventType"='payment.succeeded'
    ORDER BY "createdAt" DESC LIMIT 1`)
  assert.match(result, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Successful payment must have a durable payment.succeeded OutboxEvent')
  return result
}

function eventIdsQuery(eventIds) {
  for (const id of eventIds) uuidQuery(id)
  return eventIds.map(uuidQuery).join(',')
}

function notificationCounts(ctx, eventIds) {
  const where = `"eventId" IN (${eventIdsQuery(eventIds)})`
  const rows = Number(sql(ctx, 'notification_service',
    `SELECT count(*) FROM "Notification" WHERE ${where}`))
  const uniqueEventIds = Number(sql(ctx, 'notification_service',
    `SELECT count(DISTINCT "eventId") FROM "Notification" WHERE ${where}`))
  const duplicatePairs = Number(sql(ctx, 'notification_service',
    `SELECT count(*)-count(DISTINCT ("eventId" || ':' || "userId")) FROM "Notification" WHERE ${where}`))
  const inboxRows = Number(sql(ctx, 'notification_service',
    `SELECT count(*) FROM "NotificationInbox" WHERE "eventId" IN (${eventIdsQuery(eventIds)})`))
  const perEvent = JSON.parse(sql(ctx, 'notification_service', `SELECT COALESCE(json_agg(
    json_build_object('eventId',"eventId",'notifications',notification_count) ORDER BY "eventId"
  ),'[]'::json)::text FROM (
    SELECT "eventId",count(*) AS notification_count FROM "Notification"
    WHERE ${where} GROUP BY "eventId"
  ) event_counts`))
  return { rows, uniqueEventIds, duplicatePairs, inboxRows, perEvent }
}

async function payments(ctx, sender, receiver, count, label) {
  const eventIds = []
  for (let index = 0; index < count; index += 1) {
    const payment = (await checkout(ctx, sender, receiver, '1000')).data
    const outcome = await confirm(ctx, sender, payment)
    assert.equal(outcome.data.status, 'SUCCESS')
    eventIds.push(paymentEventId(ctx, payment.id))
  }
  record(ctx.logs, `${label}: confirmed ${count} real P2P payments; eventIds came from Payment Outbox`)
  return eventIds
}

function apiEventIds(response, expectedIds) {
  assert.ok(Array.isArray(response.data?.notifications), 'GET /notifications/me must return notifications')
  const expected = new Set(expectedIds)
  return response.data.notifications
    .filter(notification => expected.has(notification.eventId))
    .map(notification => notification.eventId)
}

async function main() {
  const ctx = await prepare()
  ctx.logs = []
  const logs = ctx.logs
  const result = {
    scenario: 'N09 real P2P outbox delivery through RabbitMQ outage and recovery',
    status: 'RUNNING',
    composeProject: ctx.project,
    gateway: ctx.base,
    startedAt: new Date().toISOString(),
    command: 'node tests/acceptance/n09-broker-outage.mjs',
    K: 2,
    M: 2,
    limitations: [
      'Isolated local Docker Compose stack with synthetic test accounts; no production traffic.',
      'One host and one recipient Socket.IO client; no throughput benchmark.',
      'No physical mobile device or emulator was used.'
    ]
  }
  let failure
  let brokerStopped = false
  let socketClient
  record(logs, `Compose command: docker compose -p ${ctx.project} up -d --build --wait --wait-timeout 300 gateway user-publisher user-consumer`)
  try {
    await command(ctx, 'n09-compose-up', 'docker', [
      ...ctx.composeArgs, 'up', '-d', '--build', '--wait', '--wait-timeout', '300',
      'gateway', 'user-publisher', 'user-consumer'
    ])
    await hostReady(ctx)
    record(logs, 'PASS isolated Gateway, Payment, Wallet, Notification, Auth, PostgreSQL, RabbitMQ and supporting services are healthy')

    const admin = await account(ctx, 'n09-admin', undefined, 'ADMIN')
    const sender = await account(ctx, 'n09-sender')
    const receiver = await account(ctx, 'n09-receiver')
    await call(ctx, '/wallets/' + sender.id + '/credit', {
      method: 'POST',
      token: admin.token,
      body: { amount: '100000', referenceId: uuid(), transferType: 'TOPUP' }
    })
    await setupPin(ctx, sender)
    const listener = await connectNotificationSocket(ctx, receiver.token)
    socketClient = listener.socket
    record(logs, 'PASS synthetic sender funded in isolated Wallet DB; receiver Socket.IO connected with a Gateway-issued one-use ticket')

    const baselineIds = await payments(ctx, sender, receiver, 2, 'Baseline K')
    assert.equal(new Set(baselineIds).size, 2)
    await until(() => notificationCounts(ctx, baselineIds).rows === 4,
      'Baseline payment notifications did not reach both recipients', 60000)
    await until(() => baselineIds.every(id =>
      listener.events.some(event => event.eventId === id && event.type === 'PAYMENT_SUCCESS')),
    'Baseline notifications did not reach the Socket.IO client', 20000)

    await command(ctx, 'n09-stop-rabbitmq', 'docker', [...ctx.composeArgs, 'stop', 'rabbitmq'])
    brokerStopped = true
    record(logs, 'RabbitMQ stopped in the isolated Compose project')
    const outageIds = await payments(ctx, sender, receiver, 2, 'Outage M')
    assert.equal(new Set(outageIds).size, 2)
    for (const eventId of outageIds) {
      const outbox = JSON.parse(sql(ctx, 'payment_service', `SELECT json_build_object(
        'status',status::text,'sent',"sentAt" IS NOT NULL
      )::text FROM "OutboxEvent" WHERE id=${uuidQuery(eventId)}`))
      assert.ok(['PENDING', 'PROCESSING'].includes(outbox.status))
      assert.equal(outbox.sent, false)
      assert.equal(sql(ctx, 'notification_service',
        `SELECT count(*) FROM "Notification" WHERE "eventId"=${uuidQuery(eventId)}`), '0')
    }
    record(logs, 'PASS two payment events committed while RabbitMQ was stopped; both remained unsent in Payment Outbox and had zero Notification rows')

    const recoveryStartedAt = Date.now()
    await command(ctx, 'n09-start-rabbitmq', 'docker', [...ctx.composeArgs, 'start', 'rabbitmq'])
    brokerStopped = false
    await hostReady(ctx, 90000)
    const allEventIds = [...baselineIds, ...outageIds]
    await until(() => {
      const sent = Number(sql(ctx, 'payment_service', `SELECT count(*) FROM "OutboxEvent"
        WHERE id IN (${eventIdsQuery(allEventIds)}) AND status='SENT' AND "sentAt" IS NOT NULL`))
      const rows = notificationCounts(ctx, allEventIds).rows
      return sent === allEventIds.length && rows === allEventIds.length * 2
    }, 'Outbox events or notification rows did not recover after RabbitMQ restart', 120000)
    await until(() => allEventIds.every(id =>
      listener.events.some(event => event.eventId === id && event.type === 'PAYMENT_SUCCESS')),
    'Socket.IO client did not receive all notifications after broker recovery', 45000)
    const recoveryMs = Date.now() - recoveryStartedAt
    record(logs, `PASS RabbitMQ recovery drained all four outbox events and pushed all four receiver notifications in ${recoveryMs} ms`)

    const senderInbox = await call(ctx, '/notifications/me?limit=50', { token: sender.token })
    const receiverInbox = await call(ctx, '/notifications/me?limit=50', { token: receiver.token })
    const senderEventIds = apiEventIds(senderInbox, allEventIds)
    const receiverEventIds = apiEventIds(receiverInbox, allEventIds)
    assert.equal(senderEventIds.length, 4)
    assert.equal(receiverEventIds.length, 4)
    assert.equal(new Set(senderEventIds).size, 4)
    assert.equal(new Set(receiverEventIds).size, 4)
    for (const eventId of allEventIds) assertSocketEventOnce(listener.events, eventId, 'PAYMENT_SUCCESS')

    const duplicateEvent = JSON.parse(sql(ctx, 'payment_service',
      `SELECT payload::text FROM "OutboxEvent" WHERE id=${uuidQuery(allEventIds[0])}`))
    assert.equal(duplicateEvent.eventId, allEventIds[0])
    assert.equal(duplicateEvent.eventType, 'payment.succeeded')
    const hostRabbitUrl = 'amqp://' + encodeURIComponent(ctx.config.RABBITMQ_USER) + ':' +
      encodeURIComponent(ctx.config.RABBITMQ_PASS) + '@127.0.0.1:' + ctx.brokerPort
    const publisher = createPublisher({ url: hostRabbitUrl })
    try {
      await publisher.publish(duplicateEvent)
      await publisher.publish(duplicateEvent)
    } finally {
      await publisher.close()
    }
    const queueDrained = await until(() => {
      try {
        const output = docker(ctx, 'exec', '-T', 'rabbitmq', 'rabbitmqctl', 'list_queues', 'name', 'messages')
          .trim().split(/\r?\n/)
        const row = output.map(line => line.trim().split(/\s+/))
          .find(columns => columns[0] === 'notification.finvault.events')
        return row && Number(row[1]) === 0
      } catch {
        return false
      }
    }, 'Duplicate replay messages were not consumed', 20000)
    assert.ok(queueDrained)
    await new Promise(resolve => setTimeout(resolve, 750))

    const counts = notificationCounts(ctx, allEventIds)
    assert.equal(counts.rows, 8)
    assert.equal(counts.uniqueEventIds, 4)
    assert.equal(counts.duplicatePairs, 0)
    assert.equal(counts.inboxRows, 4)
    assert.ok(counts.perEvent.every(item => Number(item.notifications) === 2))
    assert.equal(listener.events.filter(event => event.eventId === allEventIds[0]).length, 1)
    result.delivery = {
      K: 2,
      M: 2,
      eventIds: allEventIds,
      expectedDistinctEvents: 4,
      outboxSent: 4,
      notificationRows: counts.rows,
      uniqueNotificationEventIds: counts.uniqueEventIds,
      notificationsPerEvent: counts.perEvent.map(item => Number(item.notifications)),
      notificationsPerRecipient: { sender: 4, receiver: 4 },
      duplicateEventUserPairs: counts.duplicatePairs,
      missingEvents: 4 - counts.uniqueEventIds,
      notificationInboxRows: counts.inboxRows,
      senderGetMeEventCount: senderEventIds.length,
      receiverGetMeEventCount: receiverEventIds.length,
      receiverSocketUniqueEvents: new Set(listener.events.map(event => event.eventId)).size,
      receiverSocketDuplicateDeliveries: listener.events.length - new Set(listener.events.map(event => event.eventId)).size,
      recoveryMs
    }
    result.duplicateReplay = {
      sameEventIdPublished: 2,
      eventId: allEventIds[0],
      notificationRowsAfterReplay: counts.rows,
      inboxRowsAfterReplay: counts.inboxRows,
      socketDeliveriesForReplayedEvent: listener.events.filter(event => event.eventId === allEventIds[0]).length
    }
    assert.equal(result.delivery.receiverSocketUniqueEvents, 4)
    assert.equal(result.delivery.receiverSocketDuplicateDeliveries, 0)
    result.status = 'PASS'
    record(logs, 'PASS replayed one actual payment.succeeded envelope twice with its original eventId; NotificationInbox, Notification rows and Socket.IO delivery remained deduplicated')
    record(logs, 'PASS GET /notifications/me returned all four event IDs independently for sender and receiver; total rows=8, missing=0, duplicate pairs=0')
  } catch (error) {
    failure = error
    result.status = 'FAIL'
    result.error = error.message
    record(logs, `FAIL ${error.message}`)
  } finally {
    socketClient?.close()
    if (brokerStopped) {
      try {
        await command(ctx, 'n09-restore-rabbitmq', 'docker', [...ctx.composeArgs, 'start', 'rabbitmq'])
        record(logs, 'Restored RabbitMQ before acceptance cleanup')
      } catch (error) {
        record(logs, `RabbitMQ restore failed: ${error.message}`)
        result.status = 'FAIL'
      }
    }
    result.cleanup = cleanupProject(ctx, keep, logs)
    if (result.cleanup === 'FAIL') result.status = 'FAIL'
    result.finishedAt = new Date().toISOString()
    persistEvidence('N09', result, logs)
  }

  if (failure || result.status !== 'PASS') process.exitCode = 1
}

void main().catch(error => {
  console.error('N09 acceptance failed:', error)
  process.exitCode = 1
})
