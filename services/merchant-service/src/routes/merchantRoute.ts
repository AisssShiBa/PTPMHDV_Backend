import { Router, type NextFunction, type Response } from 'express'
import * as merchantController from '../controllers/merchant.controller'
import * as outletController from '../controllers/outlet.controller'
import * as qrController from '../controllers/qr.controller'
import * as settlementController from '../controllers/settlement.controller'
import * as schema from '../validations/merchant.validation'
import { idSchema } from '../validations/common'
import { validate } from '../middlewares/validate'
import { HttpError } from '../utils/errors'
import type { RequestWithContext } from '../middlewares/requestId'

const QR_RESOLVE_WINDOW_MS = 60_000
const QR_RESOLVE_MAX_REQUESTS = 60
const qrResolveBuckets = new Map<string, { count: number; resetAt: number }>()

function qrResolveRateLimit(req: RequestWithContext, _res: Response, next: NextFunction) {
  if (req.isInternalCall) return next()
  const key = req.auth?.userId || req.ip || 'anonymous'
  const now = Date.now()
  const bucket = qrResolveBuckets.get(key)
  if (!bucket || now >= bucket.resetAt) {
    qrResolveBuckets.set(key, { count: 1, resetAt: now + QR_RESOLVE_WINDOW_MS })
    return next()
  }
  bucket.count += 1
  if (bucket.count > QR_RESOLVE_MAX_REQUESTS) {
    return next(new HttpError(429, 'RATE_LIMIT_EXCEEDED', 'Too many QR resolve requests'))
  }
  return next()
}

const router = Router()
router.post('/register', validate(schema.registerMerchantSchema), merchantController.registerMerchant)
router.get('/', validate(schema.listMerchantsSchema), merchantController.getMerchants)
router.get('/me', merchantController.getMyMerchant)
router.post('/qr/verify', qrResolveRateLimit, validate(schema.verifyOutletQrSchema), qrController.verifyMerchantOutletQr)
router.post('/qr/resolve', qrResolveRateLimit, validate(schema.resolveOutletQrSchema), qrController.resolveMerchantOutletQr)
// Nested resources are declared before the bare /:id handlers.
router.post('/:id/outlets', validate(schema.createOutletSchema), outletController.createMerchantOutlet)
router.get('/:id/outlets', validate(schema.listOutletsSchema), outletController.getMerchantOutlets)
router.get('/:id/outlets/:outletId/qr', validate(schema.getOutletQrSchema), qrController.getMerchantOutletQr)
router.get('/:id/settlements', validate(idSchema), settlementController.getMerchantSettlements)
router.post('/:id/settlements/withdraw', validate(schema.withdrawMerchantSchema), settlementController.withdrawMerchantFunds)
router.get('/:id/wallet', validate(idSchema), merchantController.getMerchantWallet)
router.get('/:id/active', validate(idSchema), merchantController.checkMerchantActive)
router.get('/:id', validate(idSchema), merchantController.getMerchantById)
router.put('/:id', validate(schema.updateMerchantSchema), merchantController.updateMerchant)
router.patch('/:id/status', validate(schema.updateMerchantStatusSchema), merchantController.updateMerchantStatus)
export default router
