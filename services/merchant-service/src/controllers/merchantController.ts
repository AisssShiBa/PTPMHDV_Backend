import { Response } from 'express'
import { RequestWithContext } from '../middlewares/requestId'
import { prisma } from '../config/prisma'
import { requireAdmin, requireOwner } from '../utils/access'
import { HttpError } from '../utils/errors'
import { findMerchantById, register, changeStatus, updateProfile } from '../services/merchant.service'
import { createOutlet, listOutlets, getOutletQr, verifyScannedOutletQr, resolveOutletQr } from '../services/outlet.service'
import { getMerchantWalletBalance } from '../services/merchant-wallet.service'
import {
  getSettlementSummary,
  runTPlusOneSettlementForMerchant,
  updateSettlementConfig,
  withdrawMerchantInstant
} from '../services/merchant-settlement.service'

export async function registerMerchant(req: RequestWithContext, res: Response) {
  const callerAuthUserId = req.auth?.userId ?? req.internalUserId
  const ownerAuthUserId = req.isInternalCall ? (req.body.ownerId || callerAuthUserId) : callerAuthUserId
  if (!ownerAuthUserId) throw new HttpError(400, 'OWNER_REQUIRED', 'Owner identity required')
  if (!req.isInternalCall && req.body.ownerId !== undefined && req.body.ownerId !== callerAuthUserId)
    throw new HttpError(403, 'FORBIDDEN', 'Cannot register for another owner')
  const { businessName, taxId, bankAccount } = req.body
  const merchant = await register({ ownerId: ownerAuthUserId, businessName, taxId, bankAccount })
  return res.status(201).json({ success: true, message: 'Success', data: merchant })
}
// Identity comes from verified authentication, never a query/body ownerId.
// Explicit null distinguishes no registration from a missing endpoint or server error.
export async function getMyMerchant(req: RequestWithContext, res: Response) {
  const callerAuthUserId = req.auth?.userId ?? req.internalUserId
  if (!callerAuthUserId) throw new HttpError(401, 'UNAUTHORIZED', 'Authenticated owner required')
  const merchant = await prisma.merchant.findFirst({ where: { ownerId: callerAuthUserId, deletedAt: null } })
  return res.json({ success: true, message: 'Success', data: merchant })
}

export async function getMerchantById(req: RequestWithContext, res: Response) {
  const merchantId = String(req.params.id)
  const merchant = await findMerchantById(merchantId)
  requireOwner(req, merchant.ownerId)
  return res.json({ success: true, message: 'Success', data: merchant })
}
export async function updateMerchant(req: RequestWithContext, res: Response) {
  const merchantId = String(req.params.id)
  const merchant = await findMerchantById(merchantId)
  requireOwner(req, merchant.ownerId)
  const updated = await updateProfile(merchant.id, req.body)
  return res.json({ success: true, message: 'Success', data: updated })
}
export async function updateMerchantStatus(req: RequestWithContext, res: Response) {
  requireAdmin(req)
  const merchantId = String(req.params.id)
  return res.json({ success: true, message: 'Success', data: await changeStatus(merchantId, req.body.status) })
}
export async function checkMerchantActive(req: RequestWithContext, res: Response) {
  // Minimal activity data is available to authenticated callers; bank details are never returned.
  const merchantId = String(req.params.id)
  const merchant = await findMerchantById(merchantId)
  return res.json({ success: true, message: 'Success', data: {
    id: merchant.id, ownerId: merchant.ownerId, businessName: merchant.businessName,
    status: merchant.status, active: merchant.status === 'APPROVED'
  } })
}
export async function createMerchantOutlet(req: RequestWithContext, res: Response) {
  const merchant = await findMerchantById(String(req.params.id))
  requireOwner(req, merchant.ownerId)
  const outlet = await createOutlet(merchant.id, req.body)
  return res.status(201).json({ success: true, message: 'Success', data: outlet })
}
export async function getMerchantOutlets(req: RequestWithContext, res: Response) {
  const merchant = await findMerchantById(String(req.params.id))
  requireOwner(req, merchant.ownerId)
  const { page, limit, search } = req.query as unknown as { page: number; limit: number; search: string }
  return res.json({ success: true, message: 'Success', data: await listOutlets(merchant.id, page, limit, search) })
}
export async function getMerchantOutletQr(req: RequestWithContext, res: Response) {
  const merchant = await findMerchantById(String(req.params.id))
  requireOwner(req, merchant.ownerId)
  const qr = await getOutletQr(merchant.id, String(req.params.outletId))
  // Signed payloads are per-request; never let an intermediary cache them.
  res.setHeader('Cache-Control', 'no-store')
  return res.json({ success: true, message: 'Success', data: qr })
}
// Customer-callable endpoint (any authenticated caller, never owner-only):
// verifies the signed outlet QR server-side and returns the payment destination.
export async function verifyMerchantOutletQr(req: RequestWithContext, res: Response) {
  const callerAuthUserId = req.auth?.userId ?? req.internalUserId
  if (!callerAuthUserId) throw new HttpError(401, 'UNAUTHORIZED', 'Authenticated user required')
  const verified = await verifyScannedOutletQr(req.body.token)
  res.setHeader('Cache-Control', 'no-store')
  return res.json({ success: true, message: 'Success', data: verified })
}
export async function resolveMerchantOutletQr(req: RequestWithContext, res: Response) {
  const resolved = await resolveOutletQr(req.body.token, Boolean(req.isInternalCall))
  res.setHeader('Cache-Control', 'no-store')
  return res.json({ success: true, message: 'Success', data: resolved })
}
export async function getMerchantWallet(req: RequestWithContext, res: Response) {
  const merchant = await findMerchantById(String(req.params.id))
  requireOwner(req, merchant.ownerId)
  if (merchant.status !== 'APPROVED') throw new HttpError(409, 'MERCHANT_NOT_APPROVED', 'Merchant is not approved')
  const wallet = await getMerchantWalletBalance(merchant.id, req.requestId)
  res.setHeader('Cache-Control', 'no-store')
  return res.json({ success: true, message: 'Success', data: wallet })
}
export async function getMerchantSettlements(req: RequestWithContext, res: Response) {
  const merchant = await findMerchantById(String(req.params.id))
  requireOwner(req, merchant.ownerId)
  if (merchant.status !== 'APPROVED') throw new HttpError(409, 'MERCHANT_NOT_APPROVED', 'Merchant is not approved')
  const data = await getSettlementSummary(merchant.id)
  res.setHeader('Cache-Control', 'no-store')
  return res.json({ success: true, message: 'Success', data })
}
export async function updateMerchantSettlementConfig(req: RequestWithContext, res: Response) {
  const merchant = await findMerchantById(String(req.params.id))
  requireOwner(req, merchant.ownerId)
  if (merchant.status !== 'APPROVED') throw new HttpError(409, 'MERCHANT_NOT_APPROVED', 'Merchant is not approved')
  const data = await updateSettlementConfig(merchant.id, req.body)
  return res.json({ success: true, message: 'Đã cập nhật cấu hình đối soát tự động (T+1)', data })
}
export async function withdrawMerchantFunds(req: RequestWithContext, res: Response) {
  const merchant = await findMerchantById(String(req.params.id))
  requireOwner(req, merchant.ownerId)
  if (merchant.status !== 'APPROVED') throw new HttpError(409, 'MERCHANT_NOT_APPROVED', 'Merchant is not approved')
  const gatewayToken = typeof req.headers['x-gateway-token'] === 'string' ? req.headers['x-gateway-token'] : undefined
  const data = await withdrawMerchantInstant({
    merchantId: merchant.id,
    ownerId: merchant.ownerId,
    businessName: merchant.businessName,
    bankAccount: merchant.bankAccount,
    overrideBankName: req.body.bankName,
    overrideBankAccount: req.body.bankAccount,
    amount: req.body.amount,
    destinationType: req.body.destinationType,
    pin: req.body.pin,
    gatewayToken,
    requestId: req.requestId
  })
  return res.status(201).json({ success: true, message: 'Rút tiền từ ví Merchant thành công', data })
}
export async function runMerchantTPlusOne(req: RequestWithContext, res: Response) {
  const merchant = await findMerchantById(String(req.params.id))
  requireOwner(req, merchant.ownerId)
  if (merchant.status !== 'APPROVED') throw new HttpError(409, 'MERCHANT_NOT_APPROVED', 'Merchant is not approved')
  const data = await runTPlusOneSettlementForMerchant({
    merchantId: merchant.id,
    requestId: req.requestId,
    silentIfEmpty: false
  })
  return res.status(201).json({ success: true, message: 'Đã hoàn tất đối soát T+1 về tài khoản ngân hàng', data })
}
export async function getMerchants(req: RequestWithContext, res: Response) {
  requireAdmin(req)
  const { page, limit, search, status } = req.query as unknown as {
    page: number; limit: number; search: string; status?: 'PENDING' | 'APPROVED' | 'REJECTED'
  }
  const where = { deletedAt: null, ...(status ? { status } : {}),
    ...(search ? { businessName: { contains: search, mode: 'insensitive' as const } } : {}) }
  const [content, totalElements] = await Promise.all([
    prisma.merchant.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: 'desc' } }),
    prisma.merchant.count({ where })
  ])
  return res.json({ success: true, message: 'Success', data: { content, page, limit, totalElements, totalPages: Math.max(1, Math.ceil(totalElements / limit)) } })
}
