import { NextFunction, Response } from 'express'
import { RequestWithContext } from '../middlewares/requestId'
import { requireAdmin, requireOwner } from '../utils/access'
import { HttpError } from '../utils/errors'
import { resolveProfileByIdOrAuthUserId, setKycStatus, userResponse } from '../services/user.service'
import { kycBody } from '../validations/user.validation'
import { submitDocuments, documentUrl, documentUrls } from '../services/kyc.service'
import { updateKycTier, requestTier2Upgrade } from '../services/kyc-tier.service'
import { currentProfile, findRequestedProfile } from './profile.controller'

// Runs before multer buffers a file.
export async function authorizeKyc(req: RequestWithContext, res: Response, next: NextFunction) {
  const profile = await findRequestedProfile(req)
  requireOwner(req, profile.authUserId)
  res.locals.profile = profile
  next()
}

export async function authorizeMyKyc(req: RequestWithContext, res: Response, next: NextFunction) {
  res.locals.profile = await currentProfile(req)
  next()
}

export async function getMyKyc(req: RequestWithContext, res: Response) {
  const profile = await currentProfile(req)
  return res.json({
    success: true,
    message: 'Success',
    data: {
      kycStatus: profile.kycStatus,
      kycTier: profile.kycTier,
      hasKycDocument: Boolean(profile.kycObjectKey),
      tier2RequestStatus: profile.tier2RequestStatus ?? null,
      tier2RequestReason: profile.tier2RequestReason ?? null,
      tier2RequestedAt: profile.tier2RequestedAt ?? null,
      ...(profile.kycStatus === 'REJECTED' && profile.kycRejectReason
        ? { kycRejectReason: profile.kycRejectReason }
        : {})
    }
  })
}

export async function submitKyc(req: RequestWithContext, res: Response) {
  const { idNumber } = kycBody.parse(req.body)
  const files = req.files as Record<string, Express.Multer.File[]> | undefined
  if (files?.front && files?.document) throw new HttpError(400, 'INVALID_UPLOAD', 'Use only one front image field')
  const front = files?.front?.[0] ?? files?.document?.[0]
  const back = files?.back?.[0]
  if (!front || !back) throw new HttpError(400, 'KYC_DOCUMENTS_REQUIRED', 'Upload both front and back images')
  const profile = await submitDocuments(res.locals.profile, idNumber, front, back)
  return res.status(202).json({ success: true, message: 'Success', data: userResponse(profile) })
}

export async function getKycDocument(req: RequestWithContext, res: Response) {
  if (req.auth?.role === 'ADMIN')
    throw new HttpError(403, 'FORBIDDEN', 'Use the audited Admin documents endpoint')
  res.setHeader('Cache-Control', 'no-store')
  return res.json({ success: true, message: 'Success', data: await documentUrl(res.locals.profile) })
}

export async function getKycDocuments(req: RequestWithContext, res: Response) {
  // Admin must go through admin-service, which persists the viewing audit first.
  if (!req.isInternalCall) throw new HttpError(403, 'FORBIDDEN', 'Use the audited Admin documents endpoint')
  const profile = await resolveProfileByIdOrAuthUserId(String(req.params.id))
  res.setHeader('Cache-Control', 'no-store')
  return res.json({ success: true, data: await documentUrls(profile) })
}

export async function updateKycStatus(req: RequestWithContext, res: Response) {
  requireAdmin(req)
  const profile = await resolveProfileByIdOrAuthUserId(String(req.params.id))
  return res.json({
    success: true,
    message: 'Success',
    data: userResponse(await setKycStatus(profile, req.body.kycStatus, req.body.reason))
  })
}

export async function changeKycTier(req: RequestWithContext, res: Response) {
  requireAdmin(req)
  const profile = await resolveProfileByIdOrAuthUserId(String(req.params.id))
  return res.json({ success: true, data: userResponse(await updateKycTier(profile.id, req.body.tier, true)) })
}

export async function requestTier2(req: RequestWithContext, res: Response) {
  const profile = await requestTier2Upgrade(res.locals.profile.id, req.body?.reason)
  return res.status(202).json({ success: true, message: 'Success', data: userResponse(profile) })
}
