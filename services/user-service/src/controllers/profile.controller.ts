import { Response } from 'express'
import { prisma } from '../config/prisma'
import { RequestWithContext } from '../middlewares/requestId'
import { requireAdmin, requireOwner } from '../utils/access'
import { HttpError } from '../utils/errors'
import {
  findProfileByAuthUserId,
  formatFullNameUnsignedUpper,
  resolveProfileByIdOrAuthUserId,
  userResponse
} from '../services/user.service'
import { ListUsersQuery } from '../validations/user.validation'

export async function currentProfile(req: RequestWithContext) {
  const callerAuthUserId = req.auth?.userId ?? req.internalUserId
  if (!callerAuthUserId) throw new HttpError(401, 'UNAUTHORIZED', 'Authenticated user required')
  return findProfileByAuthUserId(callerAuthUserId)
}

export function findRequestedProfile(req: RequestWithContext) {
  return req.params.authUserId
    ? findProfileByAuthUserId(String(req.params.authUserId))
    : resolveProfileByIdOrAuthUserId(String(req.params.id))
}

export async function createUser(req: RequestWithContext, res: Response) {
  if (!req.isInternalCall) throw new HttpError(401, 'UNAUTHORIZED', 'Internal service credentials required')
  const profile = await prisma.user.create({ data: req.body })
  return res.status(201).json({ success: true, message: 'Success', data: userResponse(profile) })
}

export async function getUsers(req: RequestWithContext, res: Response) {
  requireAdmin(req)
  const { page, limit, search, kycStatus, tier2RequestStatus } = req.query as unknown as ListUsersQuery
  const where = {
    deletedAt: null,
    ...(kycStatus ? { kycStatus } : {}),
    ...(tier2RequestStatus ? { tier2RequestStatus } : {}),
    ...(search
      ? {
          OR: [
            { email: { contains: search, mode: 'insensitive' as const } },
            { fullName: { contains: search, mode: 'insensitive' as const } }
          ]
        }
      : {})
  }
  const [profiles, totalElements] = await Promise.all([
    prisma.user.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: 'desc' } }),
    prisma.user.count({ where })
  ])
  return res.json({
    success: true,
    message: 'Success',
    data: {
      content: profiles.map(userResponse),
      page,
      limit,
      totalElements,
      totalPages: Math.max(1, Math.ceil(totalElements / limit))
    }
  })
}

export async function getMe(req: RequestWithContext, res: Response) {
  return res.json({ success: true, message: 'Success', data: userResponse(await currentProfile(req)) })
}

export async function getUserById(req: RequestWithContext, res: Response) {
  const profile = await resolveProfileByIdOrAuthUserId(String(req.params.id))
  requireOwner(req, profile.authUserId)
  return res.json({ success: true, message: 'Success', data: userResponse(profile) })
}

export async function getUserByAuthUserId(req: RequestWithContext, res: Response) {
  const profile = await findProfileByAuthUserId(String(req.params.authUserId))
  requireOwner(req, profile.authUserId)
  return res.json({ success: true, message: 'Success', data: userResponse(profile) })
}

export async function updateUser(req: RequestWithContext, res: Response) {
  const profile = await findRequestedProfile(req)
  requireOwner(req, profile.authUserId)
  const profileId = profile.id
  const body = { ...req.body }
  if (typeof body.fullName === 'string') {
    body.fullName = formatFullNameUnsignedUpper(body.fullName) ?? body.fullName
  }
  const updated = await prisma.user.update({
    where: { id: profileId, deletedAt: null },
    data: { ...body, version: { increment: 1 } }
  })
  return res.json({ success: true, message: 'Success', data: userResponse(updated) })
}
