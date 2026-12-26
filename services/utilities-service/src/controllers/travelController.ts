import type { NextFunction, Request, Response } from 'express'
import { z } from 'zod'
import { HttpError } from '../utils/errors'
import type { PaymentClient } from '../types/utility'
import { searchTravelSchedules } from '../services/travelScheduleService'
import type { TravelKind } from '../services/travelCatalogService'
import {
  createTravelBooking,
  getOccupiedSeats,
  getTravelBookingById,
  listTravelBookings,
} from '../services/travelBookingService'
import { normalisePhone, PHONE_PATTERN } from '../utils/money'

const travelKindSchema = z.enum(['BUS', 'TRAIN', 'MOVIE'])

const listRoutesQuerySchema = z.object({
  kind: travelKindSchema.optional(),
  from: z.string().trim().max(120).optional(),
  to: z.string().trim().max(120).optional(),
  departDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
})

const listSeatsQuerySchema = z.object({
  kind: travelKindSchema,
  routeCode: z.string().trim().min(1).max(64),
  departDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
})

const createBookingSchema = z.object({
  kind: travelKindSchema,
  routeCode: z.string().trim().min(1).max(64),
  departDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  passengerName: z.string().trim().min(2).max(120),
  passengerPhone: z
    .string()
    .trim()
    .regex(PHONE_PATTERN)
    .transform(normalisePhone),
  selectedSeats: z
    .array(z.string().trim().regex(/^[A-L]\d{2}$/))
    .min(1)
    .max(4)
    .optional(),
  seatOrClass: z.string().trim().max(120).optional(),
  seatCount: z.number().int().min(1).max(4).default(1),
  voucherCode: z
    .string()
    .trim()
    .min(1)
    .max(50)
    .transform((v) => v.toUpperCase())
    .optional(),
})

function userIdFrom(req: Request): string {
  const userId = req.auth?.userId
  if (!userId) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Thiếu thông tin xác thực người dùng.')
  }
  return userId
}

function gatewayTokenFrom(req: Request): string {
  const token = req.header('x-gateway-token')?.trim()
  if (!token) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Thiếu token xác thực từ Gateway.')
  }
  return token
}

function idempotencyKeyFrom(req: Request): string {
  const key = req.header('Idempotency-Key')?.trim() || req.header('idempotency-key')?.trim()
  if (!key || key.length > 128) {
    throw new HttpError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Thiếu header Idempotency-Key hợp lệ.')
  }
  return key
}

export const listTravelRoutesHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    userIdFrom(req)
    const parsed = listRoutesQuerySchema.safeParse(req.query)
    if (!parsed.success) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Tham số tìm kiếm chuyến đi không hợp lệ.')
    }
    const routes = await searchTravelSchedules(parsed.data)
    return res.status(200).json({ success: true, data: routes })
  } catch (err) {
    return next(err)
  }
}

export const listTravelSeatsHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    userIdFrom(req)
    const parsed = listSeatsQuerySchema.safeParse(req.query)
    if (!parsed.success) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Tham số kiểm tra sơ đồ ghế không hợp lệ.')
    }
    const occupiedSeats = await getOccupiedSeats(parsed.data)
    return res.status(200).json({ success: true, data: { occupiedSeats } })
  } catch (err) {
    return next(err)
  }
}

export const listTravelBookingsHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = userIdFrom(req)
    const kindParsed = req.query.kind ? travelKindSchema.safeParse(req.query.kind) : null
    if (kindParsed && !kindParsed.success) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Loại vé lọc không hợp lệ.')
    }
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : undefined
    const items = await listTravelBookings(userId, {
      kind: kindParsed?.data as TravelKind | undefined,
      status,
    })
    return res.status(200).json({ success: true, data: items })
  } catch (err) {
    return next(err)
  }
}

export const getTravelBookingHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = userIdFrom(req)
    const bookingId = String(req.params.id ?? '').trim()
    if (!bookingId) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Thiếu mã đơn đặt vé.')
    }
    const booking = await getTravelBookingById(userId, bookingId)
    return res.status(200).json({ success: true, data: booking })
  } catch (err) {
    return next(err)
  }
}

export const createTravelBookingHandler =
  (paymentClient: PaymentClient) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = userIdFrom(req)
      const gatewayToken = gatewayTokenFrom(req)
      const idempotencyKey = idempotencyKeyFrom(req)

      const parsed = createBookingSchema.safeParse(req.body)
      if (!parsed.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Thông tin đặt vé chưa hợp lệ.')
      }

      const booking = await createTravelBooking(
        {
          ...parsed.data,
          userId,
          idempotencyKey,
          gatewayToken,
          requestId: req.header('x-request-id') ?? undefined,
        },
        paymentClient
      )

      return res.status(booking.replayed ? 200 : 201).json({
        success: true,
        data: booking,
      })
    } catch (err) {
      return next(err)
    }
  }
