import { prisma } from '../config/prisma'
import { env } from '../config/env'
import { transaction } from '../utils/transaction'
import { HttpError } from '../utils/errors'
import { enqueue } from './merchant.service'
import { QR_VERSION, signOutletQr, verifyOutletQr, verifyOutletQrWithStatus } from './qr.service'

export async function createOutlet(merchantId: string, data: { name: string; code: string }) {
  return transaction(async tx => {
    const merchant = await tx.merchant.findFirst({ where: { id: merchantId, deletedAt: null } })
    if (!merchant) throw new HttpError(404, 'NOT_FOUND', 'Merchant not found')
    // Only an approved merchant may expose a public point of sale.
    if (merchant.status !== 'APPROVED') throw new HttpError(409, 'MERCHANT_NOT_APPROVED', 'Merchant is not approved')
    const outlet = await tx.outlet.create({ data: { merchantId, ...data } })
    // Outlets are part of the merchant's public profile; reuse the registry-accepted event.
    const updated = await tx.merchant.update({ where: { id: merchantId }, data: { version: { increment: 1 } } })
    await enqueue(tx, updated, 'merchant.profile_updated')
    return outlet
  })
}

export async function listOutlets(merchantId: string, page: number, limit: number, search: string) {
  const where = {
    merchantId,
    ...(search ? { OR: [
      { name: { contains: search, mode: 'insensitive' as const } },
      { code: { contains: search, mode: 'insensitive' as const } }
    ] } : {})
  }
  const [content, totalElements] = await Promise.all([
    prisma.outlet.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: 'desc' } }),
    prisma.outlet.count({ where })
  ])
  return { content, page, limit, totalElements, totalPages: Math.max(1, Math.ceil(totalElements / limit)) }
}

export async function getOutletQr(merchantId: string, outletId: string) {
  const merchant = await prisma.merchant.findFirst({ where: { id: merchantId, deletedAt: null } })
  if (!merchant) throw new HttpError(404, 'NOT_FOUND', 'Merchant not found')
  if (merchant.status !== 'APPROVED') throw new HttpError(409, 'MERCHANT_NOT_APPROVED', 'Merchant is not approved')
  // Filter on merchantId too, so an outletId belonging to another merchant never resolves.
  const outlet = await prisma.outlet.findFirst({ where: { id: outletId, merchantId } })
  if (!outlet) throw new HttpError(404, 'NOT_FOUND', 'Outlet not found')
  const issuedAt = Date.now()
  const { token, signature } = signOutletQr({
    version: QR_VERSION, merchantId: merchant.id, outletId: outlet.id, outletCode: outlet.code, issuedAt
  })
  return {
    version: QR_VERSION, merchantId: merchant.id, outletId: outlet.id, outletCode: outlet.code,
    issuedAt, token, signature, algorithm: 'HMAC-SHA256'
  }
}

export async function verifyScannedOutletQr(token: string) {
  const verified = verifyOutletQrWithStatus(token, { ttlMs: env.merchantQrTtlMs })
  if (verified.status === 'invalid') {
    throw new HttpError(400, 'INVALID_QR', 'Invalid or tampered outlet QR token')
  }
  if (verified.status === 'expired') {
    throw new HttpError(410, 'QR_EXPIRED', 'Outlet QR token has expired')
  }

  const { payload, expiresAt } = verified
  const merchant = await prisma.merchant.findFirst({
    where: { id: payload.merchantId, deletedAt: null }
  })
  if (!merchant) {
    throw new HttpError(404, 'NOT_FOUND', 'Merchant not found')
  }
  if (merchant.status !== 'APPROVED') {
    throw new HttpError(409, 'MERCHANT_NOT_APPROVED', 'Merchant is not approved')
  }

  const outlet = await prisma.outlet.findFirst({
    where: { id: payload.outletId, merchantId: merchant.id }
  })
  if (!outlet || outlet.code !== payload.outletCode) {
    throw new HttpError(404, 'OUTLET_NOT_FOUND', 'Outlet not found')
  }

  return {
    verified: true as const,
    merchantId: merchant.id,
    merchantOwnerAuthUserId: merchant.ownerId,
    businessName: merchant.businessName,
    merchantStatus: merchant.status,
    outletId: outlet.id,
    outletCode: outlet.code,
    outletName: outlet.name,
    issuedAt: payload.issuedAt,
    expiresAt,
    paymentDestination: {
      destinationUserId: merchant.id,
      destinationOwnerType: 'MERCHANT' as const
    }
  }
}

export interface ResolvedOutletQr {
  merchantId: string
  outletId: string
  outletCode: string
  businessName: string
  outletName: string
  active: boolean
  ownerId?: string
}

export async function resolveOutletQr(
  token: string,
  includeOwnerId: boolean = false
): Promise<ResolvedOutletQr> {
  const payload = verifyOutletQr(token)
  if (!payload) {
    throw new HttpError(400, 'INVALID_QR', 'Invalid or tampered merchant QR code')
  }

  const merchant = await prisma.merchant.findFirst({
    where: { id: payload.merchantId, deletedAt: null }
  })
  if (!merchant || merchant.status !== 'APPROVED') {
    throw new HttpError(409, 'MERCHANT_NOT_ACTIVE', 'Merchant is not active or approved')
  }

  const outlet = await prisma.outlet.findFirst({
    where: { id: payload.outletId, merchantId: merchant.id }
  })
  if (!outlet) {
    throw new HttpError(404, 'OUTLET_NOT_FOUND', 'Outlet not found for merchant')
  }

  const base: ResolvedOutletQr = {
    merchantId: merchant.id,
    outletId: outlet.id,
    outletCode: outlet.code,
    businessName: merchant.businessName,
    outletName: outlet.name,
    active: true
  }
  return includeOwnerId ? { ...base, ownerId: merchant.ownerId } : base
}
