import type { NextFunction, Request, Response } from 'express'
import { z } from 'zod'
import { prisma } from '../config/prisma'
import { HttpError } from '../utils/errors'

const createTravelBookingSchema = z.object({
  paymentId: z.string().trim().min(1).max(120),
  bookingCode: z.string().trim().min(3).max(40),
  kind: z.enum(['BUS', 'FLIGHT']),
  operator: z.string().trim().min(1).max(120),
  routeCode: z.string().trim().min(1).max(64),
  from: z.string().trim().min(1).max(120),
  to: z.string().trim().min(1).max(120),
  departDate: z.string().trim().min(4).max(32),
  departTime: z.string().trim().min(1).max(32),
  arriveTime: z.string().trim().min(1).max(32),
  passengerName: z.string().trim().min(1).max(120),
  passengerPhone: z.string().trim().min(8).max(20),
  seatOrClass: z.string().trim().min(1).max(120),
  amount: z.string().trim().regex(/^\d+$/),
})

function userIdFrom(req: Request): string {
  const userId = req.auth?.userId
  if (!userId) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Thiếu thông tin xác thực người dùng.')
  }
  return userId
}

function serializeBooking(row: {
  id: string
  paymentId: string
  bookingCode: string
  kind: string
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
  amount: { toString(): string }
  bookedAt: Date
}) {
  return {
    id: row.id,
    paymentId: row.paymentId,
    bookingCode: row.bookingCode,
    kind: row.kind,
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
    amount: row.amount.toString().replace(/\.00$/, ''),
    bookedAt: row.bookedAt.toISOString(),
  }
}

export const listTravelBookingsHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = userIdFrom(req)
    const rows = await prisma.travelBooking.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 20,
    })
    return res.status(200).json({
      success: true,
      data: rows.map(serializeBooking),
    })
  } catch (err) {
    return next(err)
  }
}

export const createTravelBookingHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = userIdFrom(req)
    const parsed = createTravelBookingSchema.safeParse(req.body)
    if (!parsed.success) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Thông tin vé đặt chưa hợp lệ.')
    }
    const input = parsed.data
    const existing = await prisma.travelBooking.findUnique({
      where: { paymentId: input.paymentId },
    })
    if (existing) {
      if (existing.userId !== userId) {
        throw new HttpError(403, 'FORBIDDEN', 'Không có quyền truy cập vé này.')
      }
      return res.status(200).json({
        success: true,
        data: serializeBooking(existing),
      })
    }

    const created = await prisma.travelBooking.create({
      data: {
        userId,
        paymentId: input.paymentId,
        bookingCode: input.bookingCode,
        kind: input.kind,
        operator: input.operator,
        routeCode: input.routeCode,
        fromLocation: input.from,
        toLocation: input.to,
        departDate: input.departDate,
        departTime: input.departTime,
        arriveTime: input.arriveTime,
        passengerName: input.passengerName,
        passengerPhone: input.passengerPhone,
        seatOrClass: input.seatOrClass,
        amount: input.amount,
      },
    })
    return res.status(201).json({
      success: true,
      data: serializeBooking(created),
    })
  } catch (err) {
    return next(err)
  }
}

