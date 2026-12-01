import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { env } from '../config/env'

export const QR_VERSION = 1
const uuidSchema = z.string().uuid()
const outletCodeSchema = z.string().regex(/^[A-Za-z0-9_-]{3,64}$/)

export interface OutletQrPayload {
  version: number
  merchantId: string
  outletId: string
  outletCode: string
  issuedAt: number
}

export type OutletQrVerificationResult =
  | { status: 'valid'; payload: OutletQrPayload; expiresAt: number | null }
  | { status: 'expired'; payload: OutletQrPayload; expiresAt: number }
  | { status: 'invalid' }

// Pipe-separated canonical form. Outlet codes are restricted to [A-Za-z0-9_-],
// so no field can contain the separator and each field boundary is unambiguous.
function canonical(payload: OutletQrPayload) {
  return [payload.version, payload.merchantId, payload.outletId, payload.outletCode, payload.issuedAt].join('|')
}

function sign(data: string) {
  return createHmac('sha256', env.merchantQrSecret).update(data, 'utf8').digest()
}

export function signOutletQr(payload: OutletQrPayload) {
  const body = canonical(payload)
  const signature = sign(body)
  return {
    token: Buffer.from(body, 'utf8').toString('base64url') + '.' + signature.toString('base64url'),
    signature: signature.toString('base64url')
  }
}

export function verifyOutletQrWithStatus(
  token: string,
  options?: {
    expected?: { merchantId?: string; outletId?: string }
    ttlMs?: number | null
    nowMs?: number
  }
): OutletQrVerificationResult {
  const separator = token.lastIndexOf('.')
  if (separator <= 0) return { status: 'invalid' }
  let body: string
  let presented: Buffer
  try {
    body = Buffer.from(token.slice(0, separator), 'base64url').toString('utf8')
    presented = Buffer.from(token.slice(separator + 1), 'base64url')
  } catch {
    return { status: 'invalid' }
  }
  const actual = sign(body)
  if (presented.length !== actual.length || !timingSafeEqual(presented, actual)) return { status: 'invalid' }
  const fields = body.split('|')
  if (fields.length !== 5) return { status: 'invalid' }
  const [version, merchantId, outletId, outletCode, issuedAtRaw] = fields
  const issuedAt = Number(issuedAtRaw)
  if (Number(version) !== QR_VERSION || !Number.isInteger(issuedAt) || issuedAt <= 0) {
    return { status: 'invalid' }
  }
  if (!uuidSchema.safeParse(merchantId).success || !uuidSchema.safeParse(outletId).success || !outletCodeSchema.safeParse(outletCode).success) {
    return { status: 'invalid' }
  }
  const expected = options?.expected
  if (expected?.merchantId !== undefined && expected.merchantId !== merchantId) return { status: 'invalid' }
  if (expected?.outletId !== undefined && expected.outletId !== outletId) return { status: 'invalid' }

  const payload: OutletQrPayload = { version: QR_VERSION, merchantId, outletId, outletCode, issuedAt }
  const ttlMs = options?.ttlMs ?? null
  if (typeof ttlMs === 'number' && Number.isFinite(ttlMs) && ttlMs > 0) {
    const expiresAt = issuedAt + ttlMs
    const nowMs = options?.nowMs ?? Date.now()
    if (nowMs > expiresAt) {
      return { status: 'expired', payload, expiresAt }
    }
    return { status: 'valid', payload, expiresAt }
  }

  return { status: 'valid', payload, expiresAt: null }
}

// Returns the payload only when the signature matches and the caller's expected
// merchant/outlet agree with what was signed (a QR from merchant B never passes for A).
export function verifyOutletQr(
  token: string,
  expected?: { merchantId?: string; outletId?: string }
): OutletQrPayload | null {
  const result = verifyOutletQrWithStatus(token, { expected })
  return result.status === 'valid' ? result.payload : null
}
