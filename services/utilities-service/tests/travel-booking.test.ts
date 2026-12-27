import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findTravelRoute, searchTravelRoutes } from '../src/services/travelCatalogService'
import { addDaysToDateStr, todayVnDate } from '../src/services/travelScheduleService'

test('travelCatalogService lists BUS, TRAIN, MOVIE routes and filters by kind/from/to', () => {
  const trainRoutes = searchTravelRoutes({ kind: 'TRAIN' })
  assert.equal(trainRoutes.length >= 3, true)
  assert.equal(trainRoutes.every((r) => r.kind === 'TRAIN'), true)

  const busRoutes = searchTravelRoutes({ kind: 'BUS' })
  assert.equal(busRoutes.length >= 3, true)
  assert.equal(busRoutes.every((r) => r.kind === 'BUS'), true)

  const movieRoutes = searchTravelRoutes({ kind: 'MOVIE' })
  assert.equal(movieRoutes.length >= 3, true)
  assert.equal(movieRoutes.every((r) => r.kind === 'MOVIE'), true)

  const filtered = searchTravelRoutes({ kind: 'TRAIN', to: 'Đà Nẵng' })
  assert.equal(filtered.length, 1)
  assert.equal(filtered[0].routeCode, 'TRN-SE3-SGN-DAD')

  const qnBus = searchTravelRoutes({ kind: 'BUS', from: 'Quảng Nam', to: 'Hồ Chí Minh' })
  assert.equal(qnBus.length, 2)
  assert.equal(qnBus[0].seatLayout, 'BUS_DOUBLE_DECKER')

  assert.equal(findTravelRoute('MOV-Q1-1930', 'MOVIE')?.price, '110000')
  assert.equal(findTravelRoute('MOV-Q1-1930', 'BUS'), undefined)
})

test('travelScheduleService advances +1 day cleanly across month and year boundaries', () => {
  assert.equal(addDaysToDateStr('2026-12-27', 1), '2026-12-28')
  assert.equal(addDaysToDateStr('2026-12-31', 1), '2027-01-01')
  assert.equal(addDaysToDateStr('2028-02-28', 1), '2028-02-29')
  assert.match(todayVnDate(), /^\d{4}-\d{2}-\d{2}$/)
})
