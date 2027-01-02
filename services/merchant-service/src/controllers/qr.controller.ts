import { Response } from 'express'
import { RequestWithContext } from '../middlewares/requestId'
import { requireOwner } from '../utils/access'
import { HttpError } from '../utils/errors'
import { findMerchantById } from '../services/merchant.service'
import { getOutletQr, verifyScannedOutletQr, resolveOutletQr } from '../services/outlet.service'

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
