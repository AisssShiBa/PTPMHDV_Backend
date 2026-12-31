import { Router, type NextFunction, type Response } from 'express'
import * as controller from '../controllers/merchantController'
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
router.post('/register', validate(schema.registerMerchantSchema), controller.registerMerchant)
router.get('/', validate(schema.listMerchantsSchema), controller.getMerchants)
router.get('/me', controller.getMyMerchant)
router.post('/qr/verify', qrResolveRateLimit, validate(schema.verifyOutletQrSchema), controller.verifyMerchantOutletQr)
router.post('/qr/resolve', qrResolveRateLimit, validate(schema.resolveOutletQrSchema), controller.resolveMerchantOutletQr)
// Nested resources are declared before the bare /:id handlers.
router.post('/:id/outlets', validate(schema.createOutletSchema), controller.createMerchantOutlet)
router.get('/:id/outlets', validate(schema.listOutletsSchema), controller.getMerchantOutlets)
router.get('/:id/outlets/:outletId/qr', validate(schema.getOutletQrSchema), controller.getMerchantOutletQr)
router.get('/:id/settlements', validate(idSchema), controller.getMerchantSettlements)
router.patch('/:id/settlements/config', validate(schema.updateSettlementConfigSchema), controller.updateMerchantSettlementConfig)
router.post('/:id/settlements/withdraw', validate(schema.withdrawMerchantSchema), controller.withdrawMerchantFunds)
router.post('/:id/settlements/run-t1', validate(idSchema), controller.runMerchantTPlusOne)
router.get('/:id/wallet', validate(idSchema), controller.getMerchantWallet)
router.get('/:id/active', validate(idSchema), controller.checkMerchantActive)
router.get('/:id', validate(idSchema), controller.getMerchantById)
router.put('/:id', validate(schema.updateMerchantSchema), controller.updateMerchant)
router.patch('/:id/status', validate(schema.updateMerchantStatusSchema), controller.updateMerchantStatus)
export default router
