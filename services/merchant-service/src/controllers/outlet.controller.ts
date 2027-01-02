import { Response } from 'express'
import { RequestWithContext } from '../middlewares/requestId'
import { requireOwner } from '../utils/access'
import { findMerchantById } from '../services/merchant.service'
import { createOutlet, listOutlets } from '../services/outlet.service'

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
