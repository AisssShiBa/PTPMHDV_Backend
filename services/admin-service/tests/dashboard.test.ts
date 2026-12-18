import './setup'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AuditService } from '../src/services/auditService'
import { DashboardService } from '../src/services/dashboardService'

const audits = { totalLogs: 0, todayActionsCount: 0, recentActivities: [] }

test('dashboard uses filtered totals across all pages', async t => {
  const counts = {
    '/api/users': { NONE: 104, PENDING: 1, APPROVED: 12, REJECTED: 0 },
    '/api/merchants': { PENDING: 2, APPROVED: 1, REJECTED: 0 }
  } satisfies Record<string, Record<string, number>>
  t.mock.method(AuditService, 'getStats', async () => audits)
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const { pathname, searchParams } = new URL(input)
    assert.equal(searchParams.get('limit'), '1')
    const totals: Record<string, number> = counts[pathname as keyof typeof counts]
    const totalElements = totals[searchParams.get('status')!]
    assert.ok(Number.isInteger(totalElements))
    return Response.json({ data: { content: totalElements ? [{}] : [], totalElements } })
  })
  assert.deepEqual(await DashboardService.getOverviewStats('test-dashboard'), {
    users: { total: 117, kycBreakdown: { none: 104, pending: 1, approved: 12, rejected: 0 } },
    merchants: { total: 3, statusBreakdown: { pending: 2, approved: 1, rejected: 0 } },
    audits
  })
})

test('a failed upstream request cannot produce a successful dashboard with zero counts', async t => {
  t.mock.method(AuditService, 'getStats', async () => audits)
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 400 }))
  await assert.rejects(DashboardService.getOverviewStats('test-dashboard'), /400/)
})
