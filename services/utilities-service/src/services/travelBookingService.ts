import { createHash, randomBytes } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { prisma } from '../config/prisma'
import type { PaymentClient } from '../types/utility'
import { HttpError, isUniqueConstraintError } from '../utils/errors'
import { type TravelKind } from './travelCatalogService'
import { findTravelSchedule } from './travelScheduleService'
import { PaymentClientError } from './paymentClient'

export type CreateTravelBookingInput = {
  userId: string
  kind: TravelKind
  routeCode: string
  departDate: string
  passengerName: string
  passengerPhone: string
  selectedSeats?: string[]
  seatOrClass?: string
  seatCount: number
  voucherCode?: string
  idempotencyKey: string
  gatewayToken: string
  requestId?: string
}

export type TravelBookingView = {
  id: string
  paymentId: string | null
  bookingCode: string
  kind: TravelKind
  status: string
  operator: string
  routeCode: string
  from: string
  to: string
  departDate: string
  departTime: string
  arriveTime: string
  passengerName: string
  passengerPhone: string
  seatOrClass: string
  seatCount: number
  amount: string
  discountAmount: string
  finalAmount: string
  voucherCode: string | null
  failureReason: string | null
  bookedAt: string
  replayed?: boolean
}

function paymentTypeForKind(kind: TravelKind): 'BUS_TICKET' | 'TRAIN_TICKET' | 'MOVIE_TICKET' {
  if (kind === 'TRAIN') return 'TRAIN_TICKET'
  if (kind === 'MOVIE') return 'MOVIE_TICKET'
  return 'BUS_TICKET'
}

function prefixForKind(kind: TravelKind): string {
  if (kind === 'TRAIN') return 'FV-TRN'
  if (kind === 'MOVIE') return 'FV-MOV'
  return 'FV-BUS'
}

function generateBookingCode(kind: TravelKind): string {
  return `${prefixForKind(kind)}-${randomBytes(3).toString('hex').toUpperCase()}`
}

function payloadHashFor(input: CreateTravelBookingInput): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        kind: input.kind,
        routeCode: input.routeCode,
        departDate: input.departDate,
        passengerName: input.passengerName,
        passengerPhone: input.passengerPhone,
        seatOrClass: input.seatOrClass ?? '',
        seatCount: input.seatCount,
        voucherCode: input.voucherCode ?? null,
      })
    )
    .digest('hex')
}

function formatMoney(value: { toString(): string }): string {
  return value.toString().replace(/\.00$/, '')
}

export function serializeTravelBooking(row: {
  id: string
  paymentId: string | null
  bookingCode: string
  kind: string
  status: string
  operator: string
  routeCode: string
  fromLocation: string
  toLocation: string
  departDate: string
  departTime: string
  arriveTime: string
  passengerName: string
  passengerPhone: string
  seatOrClass: string
  seatCount: number
  amount: { toString(): string }
  discountAmount: { toString(): string }
  finalAmount: { toString(): string }
  voucherCode: string | null
  failureReason: string | null
  bookedAt: Date
}, replayed?: boolean): TravelBookingView {
  return {
    id: row.id,
    paymentId: row.paymentId,
    bookingCode: row.bookingCode,
    kind: row.kind as TravelKind,
    status: row.status,
    operator: row.operator,
    routeCode: row.routeCode,
    from: row.fromLocation,
    to: row.toLocation,
    departDate: row.departDate,
    departTime: row.departTime,
    arriveTime: row.arriveTime,
    passengerName: row.passengerName,
    passengerPhone: row.passengerPhone,
    seatOrClass: row.seatOrClass,
    seatCount: row.seatCount,
    amount: formatMoney(row.amount),
    discountAmount: formatMoney(row.discountAmount),
    finalAmount: formatMoney(row.finalAmount),
    voucherCode: row.voucherCode,
    failureReason: row.failureReason,
    bookedAt: row.bookedAt.toISOString(),
    ...(replayed !== undefined ? { replayed } : {}),
  }
}

function parseSeatTokens(seatOrClass: string): string[] {
  return seatOrClass
    .split(',')
    .map((token) => token.trim().toUpperCase())
    .filter((token) => /^[A-L]\d{2}$/.test(token))
}

export async function getOccupiedSeats(input: {
  kind: TravelKind
  routeCode: string
  departDate: string
}): Promise<string[]> {
  const route = await findTravelSchedule(input.routeCode, input.kind, input.departDate)
  if (!route) {
    throw new HttpError(404, 'TRAVEL_ROUTE_NOT_FOUND', 'Không tìm thấy chuyến đi hoặc suất chiếu cho ngày đã chọn.')
  }
  const activeBookings = await prisma.travelBooking.findMany({
    where: {
      kind: input.kind,
      routeCode: input.routeCode,
      departDate: input.departDate,
      status: { in: ['PENDING_PAYMENT', 'CONFIRMED'] },
    },
    select: { seatOrClass: true },
  })
  const occupied = new Set<string>()
  for (const row of activeBookings) {
    for (const seat of parseSeatTokens(row.seatOrClass)) {
      occupied.add(seat)
    }
  }
  return [...occupied].sort()
}

export async function createTravelBooking(
  input: CreateTravelBookingInput,
  paymentClient: PaymentClient
): Promise<TravelBookingView> {
  const route = await findTravelSchedule(input.routeCode, input.kind, input.departDate)
  if (!route) {
    throw new HttpError(404, 'TRAVEL_ROUTE_NOT_FOUND', 'Không tìm thấy chuyến đi hoặc suất chiếu cho ngày đã chọn.')
  }

  const normalizedSeats = input.selectedSeats
    ? [...new Set(input.selectedSeats.map((s) => s.trim().toUpperCase()).filter(Boolean))]
    : []
  const effectiveSeatCount = normalizedSeats.length > 0 ? normalizedSeats.length : input.seatCount
  const originalAmountStr = (BigInt(route.price) * BigInt(effectiveSeatCount)).toString()
  const payloadHash = payloadHashFor({ ...input, seatCount: effectiveSeatCount })
  const effectiveSeat =
    normalizedSeats.length > 0
      ? normalizedSeats.join(', ')
      : input.seatOrClass?.trim() || `${route.seatOrClass} (x${effectiveSeatCount})`

  let booking = await prisma.travelBooking.findUnique({
    where: {
      userId_idempotencyKey: {
        userId: input.userId,
        idempotencyKey: input.idempotencyKey,
      },
    },
  })

  let replayed = false
  if (booking) {
    if (booking.payloadHash !== payloadHash) {
      throw new HttpError(
        422,
        'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD',
        'Idempotency-Key đã được dùng cho một yêu cầu đặt vé khác.'
      )
    }
    replayed = true
  } else {
    if (normalizedSeats.length > 0) {
      const occupied = await getOccupiedSeats({
        kind: input.kind,
        routeCode: input.routeCode,
        departDate: input.departDate,
      })
      const conflicts = normalizedSeats.filter((seat) => occupied.includes(seat))
      if (conflicts.length > 0) {
        throw new HttpError(
          409,
          'SEAT_ALREADY_BOOKED',
          `Ghế ${conflicts.join(', ')} đã có người đặt hoặc đang chờ thanh toán.`
        )
      }
    }

    try {
      booking = await prisma.travelBooking.create({
        data: {
          userId: input.userId,
          bookingCode: generateBookingCode(input.kind),
          kind: input.kind,
          status: 'PENDING_PAYMENT',
          operator: route.operator,
          routeCode: route.routeCode,
          fromLocation: route.from,
          toLocation: route.to,
          departDate: input.departDate,
          departTime: route.departTime,
          arriveTime: route.arriveTime,
          passengerName: input.passengerName,
          passengerPhone: input.passengerPhone,
          seatOrClass: effectiveSeat,
          seatCount: effectiveSeatCount,
          amount: new Prisma.Decimal(originalAmountStr),
          discountAmount: new Prisma.Decimal(0),
          finalAmount: new Prisma.Decimal(originalAmountStr),
          voucherCode: input.voucherCode ?? null,
          idempotencyKey: input.idempotencyKey,
          payloadHash,
        },
      })
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error
      const raced = await prisma.travelBooking.findUnique({
        where: {
          userId_idempotencyKey: {
            userId: input.userId,
            idempotencyKey: input.idempotencyKey,
          },
        },
      })
      if (!raced || raced.payloadHash !== payloadHash) {
        throw new HttpError(
          422,
          'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD',
          'Idempotency-Key đã được dùng cho một yêu cầu đặt vé khác.'
        )
      }
      booking = raced
      replayed = true
    }
  }

  if (booking.paymentId !== null || booking.status !== 'PENDING_PAYMENT') {
    return serializeTravelBooking(booking, replayed)
  }

  try {
    const payment = await paymentClient.checkout(
      {
        amount: originalAmountStr,
        type: paymentTypeForKind(input.kind),
        referenceId: booking.id,
        idempotencyKey: `travel-${booking.id}`,
        ...(input.voucherCode ? { voucherCode: input.voucherCode } : {}),
      },
      input.gatewayToken,
      input.requestId
    )

    const discountStr =
      typeof payment.discountAmount === 'string' && /^\d+(?:\.\d{1,2})?$/.test(payment.discountAmount)
        ? payment.discountAmount
        : '0'
    const finalStr =
      typeof payment.finalAmount === 'string' && /^\d+(?:\.\d{1,2})?$/.test(payment.finalAmount)
        ? payment.finalAmount
        : originalAmountStr

    const updated = await prisma.travelBooking.update({
      where: { id: booking.id },
      data: {
        paymentId: payment.paymentId,
        discountAmount: new Prisma.Decimal(discountStr),
        finalAmount: new Prisma.Decimal(finalStr),
        ...(payment.voucherCode !== undefined ? { voucherCode: payment.voucherCode } : {}),
      },
    })

    return serializeTravelBooking(updated, replayed)
  } catch (error) {
    if (error instanceof PaymentClientError && error.definite) {
      const code = error.upstreamCode ?? 'PAYMENT_REJECTED'
      await prisma.travelBooking.update({
        where: { id: booking.id },
        data: {
          status: 'FAILED',
          failureReason: code,
        },
      })
      throw new HttpError(
        error.status ?? 400,
        code,
        error.upstreamMessage || 'Thanh toán bị từ chối.'
      )
    }
    if (error instanceof PaymentClientError) {
      throw new HttpError(502, 'UPSTREAM_UNAVAILABLE', 'Không kết nối được payment-service.')
    }
    throw error
  }
}

export async function listTravelBookings(
  userId: string,
  filter?: { kind?: TravelKind; status?: string }
): Promise<TravelBookingView[]> {
  const rows = await prisma.travelBooking.findMany({
    where: {
      userId,
      ...(filter?.kind ? { kind: filter.kind } : {}),
      ...(filter?.status ? { status: filter.status } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 30,
  })
  return rows.map((row) => serializeTravelBooking(row))
}

export async function getTravelBookingById(
  userId: string,
  bookingId: string
): Promise<TravelBookingView> {
  const row = await prisma.travelBooking.findUnique({ where: { id: bookingId } })
  if (!row) {
    throw new HttpError(404, 'TRAVEL_BOOKING_NOT_FOUND', 'Không tìm thấy vé đặt.')
  }
  if (row.userId !== userId) {
    throw new HttpError(403, 'FORBIDDEN', 'Không có quyền truy cập vé này.')
  }
  return serializeTravelBooking(row)
}
