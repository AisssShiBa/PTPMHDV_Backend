import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { call, docker, root } from './week2/runtime.mjs'

const serviceRequire = createRequire(resolve(root, 'services/notification-service/package.json'))
const { io } = serviceRequire('socket.io-client')

export function record(logs, message) {
  const line = new Date().toISOString() + ' ' + message
  logs.push(line)
  console.log(message)
}

export async function connectNotificationSocket(ctx, token) {
  const ticketResponse = await call(ctx, '/notifications/socket-ticket', { token })
  const ticket = ticketResponse.data?.ticket
  assert.equal(typeof ticket, 'string', 'Gateway must issue a one-use socket ticket')

  const socket = io(ctx.base, {
    auth: { ticket },
    autoConnect: false,
    forceNew: true,
    reconnection: false,
    timeout: 5000,
    transports: ['websocket']
  })
  const events = []
  socket.on('notification:new', notification => {
    if (notification && typeof notification.eventId === 'string') {
      events.push({ eventId: notification.eventId, type: notification.type })
    }
  })

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Socket connection timed out')), 7000)
    socket.once('connect', () => {
      clearTimeout(timer)
      resolve()
    })
    socket.once('connect_error', error => {
      clearTimeout(timer)
      reject(error)
    })
    socket.connect()
  }).catch(error => {
    socket.close()
    throw error
  })
  return { socket, events }
}

export function assertSocketEventOnce(events, eventId, expectedType) {
  const matching = events.filter(event => event.eventId === eventId)
  assert.equal(matching.length, 1, `Socket must deliver event ${eventId} exactly once`)
  if (expectedType) assert.equal(matching[0].type, expectedType)
}

export function persistEvidence(section, result, logs) {
  const directory = resolve(root, '..', 'PTPMHDV_Frontend', 'docs', 'evidence', section)
  mkdirSync(directory, { recursive: true })
  writeFileSync(resolve(directory, section.toLowerCase() + '-live.json'),
    JSON.stringify(result, null, 2) + '\n', 'utf8')
  writeFileSync(resolve(directory, section.toLowerCase() + '-live.log'),
    logs.join('\n') + '\n', 'utf8')
}

export function cleanupProject(ctx, keep, logs) {
  if (keep) {
    record(logs, `Cleanup: retained isolated Compose project ${ctx.project} by --keep`)
    return 'KEPT'
  }
  try {
    docker(ctx, 'down', '--volumes', '--remove-orphans')
    record(logs, `Cleanup: removed isolated Compose project ${ctx.project} and its volumes`)
    return 'PASS'
  } catch (error) {
    record(logs, `Cleanup: FAILED for isolated project ${ctx.project}: ${error.message}`)
    return 'FAIL'
  } finally {
    rmSync(ctx.directory, { recursive: true, force: true })
  }
}

export function uuidQuery(value) {
  assert.match(value, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
  return "'" + value + "'"
}
