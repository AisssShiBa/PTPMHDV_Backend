import { Response } from 'express'
import { RequestWithContext } from '../middlewares/requestId'
import { requireOwner } from '../utils/access'
import { HttpError } from '../utils/errors'
import { findMerchantById } from '../services/merchant.service'
import { getSettlementSummary, withdrawMerchantInstant } from '../services/merchant-settlement.service'

export async function getMerchantSettlements(req: RequestWithContext, res: Response) {
  const merchant = await findMerchantById(String(req.params.id))
  requireOwner(req, merchant.ownerId)
  if (merchant.status !== 'APPROVED') throw new HttpError(409, 'MERCHANT_NOT_APPROVED', 'Merchant is not approved')
  const data = await getSettlementSummary(merchant.id)
  res.setHeader('Cache-Control', 'no-store')
  return res.json({ success: true, message: 'Success', data })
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
    overrideBankBin: req.body.bankBin,
    overrideBankAccount: req.body.bankAccount,
    amount: req.body.amount,
    destinationType: req.body.destinationType,
    pin: req.body.pin,
    gatewayToken,
    requestId: req.requestId
  })
  return res.status(201).json({ success: true, message: 'Rút tiền từ ví Merchant thành công', data })
}
