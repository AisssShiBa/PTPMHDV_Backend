import { Response } from 'express'
import { z } from 'zod'
import { RequestWithContext } from '../middlewares/requestId'
import { HttpError } from '../utils/errors'
import { consumeLookupAttempt, lookupRecipient } from '../services/recipient-lookup'

export async function lookupUser(req: RequestWithContext, res: Response) {
  if (!req.auth || req.auth.role !== 'USER') throw new HttpError(403, 'FORBIDDEN', 'User access required')
  res.setHeader('Cache-Control', 'no-store')
  try {
    await consumeLookupAttempt(req.auth.userId)
  } catch (error) {
    if (error instanceof HttpError && error.status === 429) res.setHeader('Retry-After', '60')
    throw error
  }
  const query = z.string().trim().min(1).max(254).parse(req.query.q)
  return res.json({ success: true, data: await lookupRecipient(query, req.auth.userId) })
}
