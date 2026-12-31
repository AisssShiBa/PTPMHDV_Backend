import { createEventFromOutbox, createPublisher, parseFinvaultEvent, type FinvaultEvent } from 'finvault-events'
import type { OutboxEvent, Prisma } from '@prisma/client'

type PaymentOutbox = Pick<OutboxEvent, 'id' | 'createdAt' | 'eventType' | 'aggregateId' | 'payload'>

const isRecord = (value: Prisma.JsonValue): value is Prisma.JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

// Kiểm tra và trích xuất mmột trường chuỗi bắt buộc từ payload JSON trong Outbox
// của payment-service trước khi publish sự kiện ra RabbitMQ.
function requiredString(data: Prisma.JsonObject, key: string): string {
  const value = data[key]
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError(`Payment outbox payload is missing ${key}`)
  }
  return value
}

// Kiểm tra và chuẩn hóa số tiền (amount) thành chuỗi số nguyên VND trước khi
// publish sự kiện ra RabbitMQ.
function amountString(value: Prisma.JsonValue | undefined): string {
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new TypeError('Payment outbox amount must be a decimal string')
  }
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw new TypeError('Payment outbox amount must be an exact integer')
  }
  const match = /^(\d+)(?:\.0+)?$/.exec(String(value))
  if (!match) throw new TypeError('Payment amount must be a whole VND value')
  return match[1]
}

// Chuẩn hóa và xác thực sự kiện payment.refunded từ một bản ghi trong bảng
// outbox (PaymentOutbox) trước khi publish lên RabbitMQ.
function refundedEvent(row: PaymentOutbox, payload: Prisma.JsonObject): FinvaultEvent {
  // Refund workers persist raw data; also accept an already-versioned envelope.
  const event = 'eventId' in payload || 'eventType' in payload || 'data' in payload
    ? parseFinvaultEvent(payload)
    : createEventFromOutbox(row, 'payment.refunded', payload)
  const data = event.data
  if (event.eventId !== row.id || event.eventType !== row.eventType || !data || typeof data !== 'object'
    || !('paymentId' in data) || data.paymentId !== row.aggregateId) {
    throw new TypeError('Refund event envelope does not match its outbox row')
  }
  return event
}

// Hàm chuyển đổi trung tâm biến một bản ghi thô từ bảng outbox (PaymentOutbox)
// thành một FinvaultEvent đúng chuẩn để publish lên exchange finvault.events.
export function buildPaymentFinvaultEvent(row: PaymentOutbox): FinvaultEvent | undefined {
  //1. Kiểm tra payload.
  if (!isRecord(row.payload)) throw new TypeError('Payment outbox payload must be an object')
  const payload = row.payload
  //2. Sự kiện hoàn tiền.
  if (row.eventType === 'payment.refunded') return refundedEvent(row, payload)
  // Huu's durable P2P workflow already stores the complete event envelope.
  // Keep its stable ID while using main's leased outbox and retry handling.
  //3. Sự kiện đã có envelope chẩun.
  if (row.eventType.startsWith('payment.') || row.eventType.startsWith('funding.cashout_')) {
    if (row.eventType.startsWith('payment.refund')) {
      return undefined;
    }
    const event = parseFinvaultEvent(payload)
    const data = event.data as Record<string, unknown>
    // Cash-out events aggregate on CashOut.id and name it cashOutId.
    const aggregateKey = row.eventType.startsWith('funding.cashout_') ? 'cashOutId' : 'paymentId'
    if (event.eventId !== row.id || event.eventType !== row.eventType ||
        data[aggregateKey] !== row.aggregateId) {
      throw new TypeError('Payment event envelope does not match its outbox row')
    }
    return event
  }
  const senderId = requiredString(payload, 'userId')
  const paymentId = typeof payload.id === 'string' && payload.id.length > 0
    ? payload.id
    : row.aggregateId
  //4. Chuyển đổi các sự kiện legacy.
  switch (row.eventType) {
    case 'PAYMENT_SUCCESS': {
      const receiverId =
        typeof payload.receiverAuthUserId === 'string' && payload.receiverAuthUserId.length > 0
          ? payload.receiverAuthUserId
          : typeof payload.destinationUserId === 'string' && payload.destinationUserId.length > 0
            ? payload.destinationUserId
            : senderId
      const data: Record<string, string> = {
        paymentId,
        senderId,
        receiverId,
        amount: amountString(payload.amount)
      }
      if (typeof payload.note === 'string' && payload.note.trim()) {
        data.note = payload.note.trim()
      }
      return createEventFromOutbox(row, 'payment.succeeded', data)
    }
    case 'PAYMENT_FAILED': {
      const reason = typeof payload.failureReason === 'string' && payload.failureReason.trim()
        ? payload.failureReason.trim()
        : 'PAYMENT_FAILED'
      return createEventFromOutbox(row, 'payment.failed', { paymentId, senderId, reason })
    }
    case 'PAYMENT_EXPIRED':
    case 'payment.expired':
      return createEventFromOutbox(row, 'payment.expired', { paymentId, senderId })
    default:
      return undefined
  }
}

// Khởi tạo và cung cấp clien publish sự kiện chuẩn FinVault lên RabbitMQ cho payment-service
export function createPaymentFinvaultPublisher(url = process.env.RABBITMQ_URL) {
  if (!url) throw new Error('RABBITMQ_URL is required for FinVault event publishing')
  const publisher = createPublisher({ url })
  return {
    publish(event: FinvaultEvent) {
      return publisher.publish(event)
    },
    close() {
      return publisher.close()
    }
  }
}
