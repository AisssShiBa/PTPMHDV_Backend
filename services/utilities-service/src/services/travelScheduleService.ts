import { Prisma } from '@prisma/client'
import { prisma } from '../config/prisma'
import {
  TRAVEL_CATALOG,
  type SeatLayoutType,
  type TravelKind,
  type TravelRoute,
} from './travelCatalogService'

export function todayVnDate(now = new Date()): string {
  const vnTime = new Date(now.getTime() + 7 * 3600_000)
  return vnTime.toISOString().slice(0, 10)
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d + days))
  return utc.toISOString().slice(0, 10)
}

function toTravelRoute(row: {
  routeCode: string
  kind: string
  seatLayout: string
  operator: string
  fromLocation: string
  toLocation: string
  departTime: string
  arriveTime: string
  seatOrClass: string
  price: { toString(): string }
}): TravelRoute {
  return {
    routeCode: row.routeCode,
    kind: row.kind as TravelKind,
    seatLayout: row.seatLayout as SeatLayoutType,
    operator: row.operator,
    from: row.fromLocation,
    to: row.toLocation,
    departTime: row.departTime,
    arriveTime: row.arriveTime,
    seatOrClass: row.seatOrClass,
    price: row.price.toString().replace(/\.00$/, ''),
  }
}

async function seedDateFromCatalog(departDate: string): Promise<number> {
  const result = await prisma.travelSchedule.createMany({
    data: TRAVEL_CATALOG.map((item) => ({
      routeCode: item.routeCode,
      kind: item.kind,
      seatLayout: item.seatLayout,
      operator: item.operator,
      fromLocation: item.from,
      toLocation: item.to,
      departDate,
      departTime: item.departTime,
      arriveTime: item.arriveTime,
      seatOrClass: item.seatOrClass,
      price: new Prisma.Decimal(item.price),
    })),
    skipDuplicates: true,
  })
  return result.count
}

/**
 * Daily cronjob helper:
 * - On an empty table, seeds today and tomorrow so users can test immediately.
 * - On subsequent daily runs, takes max(departDate) + 1 day and clones all routes.
 */
export async function generateNextDaySchedules(now = new Date()): Promise<{
  datesSeeded: string[]
  createdCount: number
}> {
  const today = todayVnDate(now)
  const latest = await prisma.travelSchedule.findFirst({
    orderBy: { departDate: 'desc' },
    select: { departDate: true },
  })

  if (!latest) {
    const tomorrow = addDaysToDateStr(today, 1)
    const countToday = await seedDateFromCatalog(today)
    const countTomorrow = await seedDateFromCatalog(tomorrow)
    return {
      datesSeeded: [today, tomorrow],
      createdCount: countToday + countTomorrow,
    }
  }

  const nextDate =
    latest.departDate < today ? today : addDaysToDateStr(latest.departDate, 1)
  const createdCount = await seedDateFromCatalog(nextDate)
  return {
    datesSeeded: [nextDate],
    createdCount,
  }
}

function normalizeVietnamese(value?: string): string {
  return (value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
}

export async function searchTravelSchedules(filter: {
  kind?: TravelKind
  from?: string
  to?: string
  departDate?: string
}): Promise<TravelRoute[]> {
  const targetDate = filter.departDate || todayVnDate()
  let rows = await prisma.travelSchedule.findMany({
    where: {
      departDate: targetDate,
      ...(filter.kind ? { kind: filter.kind } : {}),
    },
    orderBy: [{ departTime: 'asc' }, { routeCode: 'asc' }],
  })

  // If no schedule has been generated for a custom future date yet, clone on-demand?
  // Only return exact DB schedules unless none exist at all (bootstrap fallback).
  if (rows.length === 0) {
    const anyCount = await prisma.travelSchedule.count()
    if (anyCount === 0) {
      await generateNextDaySchedules()
      rows = await prisma.travelSchedule.findMany({
        where: {
          departDate: targetDate,
          ...(filter.kind ? { kind: filter.kind } : {}),
        },
        orderBy: [{ departTime: 'asc' }, { routeCode: 'asc' }],
      })
    }
  }

  const fromQuery = normalizeVietnamese(filter.from)
  const toQuery = normalizeVietnamese(filter.to)

  return rows
    .filter((item) => {
      const itemFrom = normalizeVietnamese(item.fromLocation)
      const itemTo = normalizeVietnamese(item.toLocation)
      const itemOperator = normalizeVietnamese(item.operator)
      if (fromQuery && !itemFrom.includes(fromQuery) && !itemOperator.includes(fromQuery)) {
        return false
      }
      if (toQuery && !itemTo.includes(toQuery)) return false
      return true
    })
    .map(toTravelRoute)
}

export async function findTravelSchedule(
  routeCode: string,
  kind: TravelKind,
  departDate: string
): Promise<TravelRoute | undefined> {
  const row = await prisma.travelSchedule.findUnique({
    where: {
      routeCode_departDate: { routeCode, departDate },
    },
  })
  if (!row || row.kind !== kind) return undefined
  return toTravelRoute(row)
}
