import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { prisma } from '../src/config/prisma'
import { QR_VERSION, signOutletQr } from '../src/services/qr.service'
import { resolveOutletQr } from '../src/services/outlet.service'
import { HttpError } from '../src/utils/errors'

const MERCHANT_ID = '20000000-0000-4000-8000-000000000001'
const OWNER_ID = '10000000-0000-4000-8000-000000000001'
const OUTLET_ID = '30000000-0000-4000-8000-000000000001'

let origMerchantFindFirst: any
let origOutletFindFirst: any

beforeEach(() => {
  origMerchantFindFirst = prisma.merchant.findFirst
  origOutletFindFirst = prisma.outlet.findFirst
})

afterEach(() => {
  ;(prisma.merchant as any).findFirst = origMerchantFindFirst
  ;(prisma.outlet as any).findFirst = origOutletFindFirst
})

test('resolveOutletQr: user level hides ownerId; internal level includes ownerId', async () => {
  const { token } = signOutletQr({
    version: QR_VERSION,
    merchantId: MERCHANT_ID,
    outletId: OUTLET_ID,
    outletCode: 'POS_01',
    issuedAt: Date.now()
  })

  ;(prisma.merchant as any).findFirst = async () => ({
    id: MERCHANT_ID,
    ownerId: OWNER_ID,
    businessName: 'Tiệm Bánh FinVault',
    status: 'APPROVED',
    deletedAt: null
  })
  ;(prisma.outlet as any).findFirst = async () => ({
    id: OUTLET_ID,
    merchantId: MERCHANT_ID,
    name: 'Chi nhánh 1',
    code: 'POS_01'
  })

  const userRes = await resolveOutletQr(token, false)
  assert.equal(userRes.merchantId, MERCHANT_ID)
  assert.equal(userRes.outletId, OUTLET_ID)
  assert.equal(userRes.active, true)
  assert.equal('ownerId' in userRes, false, 'user response must never leak ownerId')

  const internalRes = await resolveOutletQr(token, true)
  assert.equal(internalRes.ownerId, OWNER_ID, 'internal response must include ownerId for self-payment guard')
})

test('resolveOutletQr: rejects tampered QR (400 INVALID_QR) and PENDING/REJECTED merchant (409 MERCHANT_NOT_ACTIVE)', async () => {
  await assert.rejects(
    () => resolveOutletQr('tampered.payload', false),
    (err: any) => err instanceof HttpError && err.status === 400 && err.code === 'INVALID_QR'
  )

  const { token } = signOutletQr({
    version: QR_VERSION,
    merchantId: MERCHANT_ID,
    outletId: OUTLET_ID,
    outletCode: 'POS_01',
    issuedAt: Date.now()
  })

  for (const status of ['PENDING', 'REJECTED']) {
    ;(prisma.merchant as any).findFirst = async () => ({
      id: MERCHANT_ID,
      ownerId: OWNER_ID,
      businessName: 'Shop',
      status,
      deletedAt: null
    })
    await assert.rejects(
      () => resolveOutletQr(token, false),
      (err: any) => err instanceof HttpError && err.status === 409 && err.code === 'MERCHANT_NOT_ACTIVE'
    )
  }
})
