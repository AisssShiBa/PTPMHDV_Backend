import { env } from '../config/env'
import { HttpError } from '../utils/errors'

export interface MerchantWalletBalance {
  merchantId: string
  provisioned: boolean
  balance: string
  heldBalance: string
  availableBalance: string
  currency: string
  status: string
}

function isMoneyString(value: unknown): value is string {
  return typeof value === 'string' && /^-?\d+(?:\.\d{1,2})?$/.test(value.trim())
}

export async function getMerchantWalletBalance(
  merchantId: string,
  requestId?: string,
  fetchImpl: typeof fetch = fetch
): Promise<MerchantWalletBalance> {
  const url = `${env.walletServiceUrl.replace(/\/+$/, '')}/api/wallets/${encodeURIComponent(merchantId)}/balance?ownerType=MERCHANT`
  let response: Response
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        'x-internal-key': env.internalKey,
        ...(requestId ? { 'x-request-id': requestId } : {})
      },
      signal: AbortSignal.timeout(5000)
    })
  } catch {
    throw new HttpError(503, 'WALLET_SERVICE_UNAVAILABLE', 'Wallet service is temporarily unavailable')
  }

  if (response.status === 404) {
    return {
      merchantId,
      provisioned: false,
      balance: '0.00',
      heldBalance: '0.00',
      availableBalance: '0.00',
      currency: 'VND',
      status: 'UNPROVISIONED'
    }
  }

  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new HttpError(502, 'WALLET_SERVICE_ERROR', 'Invalid response from wallet service')
  }

  if (!response.ok || typeof body !== 'object' || body === null) {
    throw new HttpError(502, 'WALLET_SERVICE_ERROR', 'Unable to read merchant wallet balance')
  }

  const envelope = body as { success?: unknown; data?: Record<string, unknown> }
  const data = envelope.data
  if (
    envelope.success !== true ||
    !data ||
    !isMoneyString(data.balance) ||
    !isMoneyString(data.heldBalance) ||
    !isMoneyString(data.availableBalance) ||
    typeof data.currency !== 'string' ||
    typeof data.status !== 'string'
  ) {
    throw new HttpError(502, 'WALLET_SERVICE_ERROR', 'Malformed wallet balance payload')
  }

  return {
    merchantId,
    provisioned: true,
    balance: data.balance,
    heldBalance: data.heldBalance,
    availableBalance: data.availableBalance,
    currency: data.currency,
    status: data.status
  }
}
