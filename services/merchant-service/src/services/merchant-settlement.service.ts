import { randomUUID } from 'node:crypto'
import { env } from '../config/env'
import { prisma } from '../config/prisma'
import { HttpError } from '../utils/errors'
import { getMerchantWalletBalance } from './merchant-wallet.service'

export type SettlementDestinationType = 'PERSONAL_WALLET' | 'BANK_ACCOUNT'

export interface SettlementRecordView {
  id: string
  merchantId: string
  mode: 'INSTANT_WALLET' | 'INSTANT_BANK' | 'AUTO_T_PLUS_1'
  grossAmount: string
  feeAmount: string
  netAmount: string
  destination: string
  status: 'COMPLETED' | 'FAILED'
  walletTransactionId: string | null
  referenceId: string
  note: string | null
  createdAt: string
}

export interface SettlementSummary {
  merchantId: string
  autoSettleEnabled: boolean
  autoSettleHour: number
  mdrRateBps: number
  bankAccount: string | null
  history: SettlementRecordView[]
}

const MIN_INSTANT_WITHDRAW_VND = 10_000n

const VIETNAM_BANK_BINS: Record<string, string> = {
  namabank: '970428',
  vietcombank: '970436',
  vcb: '970436',
  mbbank: '970422',
  mb: '970422',
  techcombank: '970407',
  tcb: '970407',
  bidv: '970418',
  vietinbank: '970415',
  acb: '970416',
  vpbank: '970432',
  tpbank: '970423',
  agribank: '970405',
  sacombank: '970403',
  vib: '970441',
  hdbank: '970437',
  ocb: '970448',
  msb: '970426',
  shb: '970443',
  eximbank: '970431',
  lpbank: '970449',
  lienvietpostbank: '970449',
  seabank: '970406'
}

function resolveBankBin(bankName?: string, bankBin?: string): string | null {
  const direct = (bankBin || '').trim()
  if (/^\d{6}$/.test(direct)) return direct
  const rawName = (bankName || '').trim()
  if (/^\d{6}$/.test(rawName)) return rawName
  if (!rawName) return null
  const normalized = rawName.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (VIETNAM_BANK_BINS[normalized]) return VIETNAM_BANK_BINS[normalized]
  for (const [key, bin] of Object.entries(VIETNAM_BANK_BINS)) {
    if (normalized.includes(key)) return bin
  }
  return null
}

function parseWholeVnd(raw: string): bigint {
  const cleaned = raw.trim().replace(/\.0+$/, '')
  if (!/^\d+$/.test(cleaned)) {
    throw new HttpError(400, 'INVALID_AMOUNT', 'Số tiền phải là số nguyên dương VND')
  }
  return BigInt(cleaned)
}

function serializeSettlement(row: {
  id: string
  merchantId: string
  mode: string
  grossAmount: string
  feeAmount: string
  netAmount: string
  destination: string
  status: string
  walletTransactionId: string | null
  referenceId: string
  note: string | null
  createdAt: Date
}): SettlementRecordView {
  return {
    id: row.id,
    merchantId: row.merchantId,
    mode: row.mode as SettlementRecordView['mode'],
    grossAmount: row.grossAmount,
    feeAmount: row.feeAmount,
    netAmount: row.netAmount,
    destination: row.destination,
    status: row.status as SettlementRecordView['status'],
    walletTransactionId: row.walletTransactionId,
    referenceId: row.referenceId,
    note: row.note,
    createdAt: row.createdAt.toISOString()
  }
}

async function verifyOwnerPin(
  pin: string,
  paymentId: string,
  amount: string,
  gatewayToken: string | undefined,
  requestId?: string
): Promise<void> {
  if (!gatewayToken) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Thiếu phiên đăng nhập để xác thực mã PIN')
  }

  let response: Response
  try {
    response = await fetch(`${env.authServiceUrl.replace(/\/+$/, '')}/api/auth/pin/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-gateway-token': gatewayToken,
        ...(requestId ? { 'x-request-id': requestId } : {})
      },
      body: JSON.stringify({ pin, paymentId, amount }),
      signal: AbortSignal.timeout(5000)
    })
  } catch {
    throw new HttpError(503, 'AUTH_SERVICE_UNAVAILABLE', 'Không thể xác thực mã PIN lúc này. Vui lòng thử lại.')
  }

  let body: { success?: boolean; error?: { code?: string; message?: string } } | null = null
  try {
    body = (await response.json()) as { success?: boolean; error?: { code?: string; message?: string } }
  } catch {
    body = null
  }

  if (!response.ok || body?.success !== true) {
    const code = body?.error?.code || 'INVALID_PIN'
    const message = body?.error?.message || 'Mã PIN giao dịch không đúng.'
    throw new HttpError(response.status >= 400 && response.status < 500 ? response.status : 400, code, message)
  }
}

async function transferMerchantToPersonalWallet(params: {
  merchantId: string
  ownerId: string
  amount: string
  referenceId: string
  note: string
  requestId?: string
}): Promise<{ transactionId: string | null }> {
  const url = `${env.walletServiceUrl.replace(/\/+$/, '')}/api/wallets/${encodeURIComponent(params.merchantId)}/transfer`
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-key': env.internalKey,
        ...(params.requestId ? { 'x-request-id': params.requestId } : {})
      },
      body: JSON.stringify({
        toUserId: params.ownerId,
        fromOwnerType: 'MERCHANT',
        toOwnerType: 'USER',
        amount: params.amount,
        referenceId: params.referenceId,
        note: params.note
      }),
      signal: AbortSignal.timeout(8000)
    })
  } catch {
    throw new HttpError(503, 'WALLET_SERVICE_UNAVAILABLE', 'Dịch vụ ví tạm thời không khả dụng')
  }

  const body = (await response.json().catch(() => null)) as {
    success?: boolean
    data?: { transactionId?: string }
    error?: { code?: string; message?: string }
  } | null

  if (!response.ok || body?.success !== true) {
    throw new HttpError(
      response.status >= 400 && response.status < 500 ? response.status : 502,
      body?.error?.code || 'WALLET_TRANSFER_FAILED',
      body?.error?.message || 'Không thể chuyển tiền từ ví Merchant về ví cá nhân'
    )
  }

  return { transactionId: body.data?.transactionId ?? null }
}

async function debitMerchantToBankSettlement(params: {
  merchantId: string
  amount: string
  referenceId: string
  note: string
  requestId?: string
}): Promise<{ transactionId: string | null }> {
  const url = `${env.walletServiceUrl.replace(/\/+$/, '')}/api/wallets/${encodeURIComponent(params.merchantId)}/debit?ownerType=MERCHANT`
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-key': env.internalKey,
        ...(params.requestId ? { 'x-request-id': params.requestId } : {})
      },
      body: JSON.stringify({
        amount: params.amount,
        referenceId: params.referenceId,
        transferType: 'PAYMENT',
        systemCode: 'SETTLEMENT',
        note: params.note
      }),
      signal: AbortSignal.timeout(8000)
    })
  } catch {
    throw new HttpError(503, 'WALLET_SERVICE_UNAVAILABLE', 'Dịch vụ ví tạm thời không khả dụng')
  }

  const body = (await response.json().catch(() => null)) as {
    success?: boolean
    data?: { transactionId?: string }
    error?: { code?: string; message?: string }
  } | null

  if (!response.ok || body?.success !== true) {
    throw new HttpError(
      response.status >= 400 && response.status < 500 ? response.status : 502,
      body?.error?.code || 'WALLET_DEBIT_FAILED',
      body?.error?.message || 'Không thể thực hiện đối soát về tài khoản ngân hàng'
    )
  }

  return { transactionId: body.data?.transactionId ?? null }
}

async function refundMerchantBankSettlement(params: {
  merchantId: string
  amount: string
  referenceId: string
  note: string
  requestId?: string
}): Promise<void> {
  const url = `${env.walletServiceUrl.replace(/\/+$/, '')}/api/wallets/${encodeURIComponent(params.merchantId)}/credit?ownerType=MERCHANT`
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-key': env.internalKey,
        ...(params.requestId ? { 'x-request-id': params.requestId } : {})
      },
      body: JSON.stringify({
        amount: params.amount,
        referenceId: params.referenceId,
        transferType: 'REFUND',
        systemCode: 'SETTLEMENT',
        note: params.note
      }),
      signal: AbortSignal.timeout(8000)
    })
    if (!response.ok) {
      console.error(`[merchant-settlement] Refund merchant wallet failed (${response.status}) for ${params.referenceId}`)
    }
  } catch (err) {
    console.error(`[merchant-settlement] Refund merchant wallet error for ${params.referenceId}:`, err)
  }
}

interface InternalPayoutResult {
  provider: 'payos' | 'mock'
  outcome: 'SUCCESS' | 'FAILED' | 'PENDING'
  bankTransactionId?: string | null
  failureCode?: string | null
}

async function executeInternalBankPayout(params: {
  referenceId: string
  amount: string
  bankBin: string
  accountNumber: string
  requestId?: string
}): Promise<InternalPayoutResult> {
  const url = `${env.paymentServiceUrl.replace(/\/+$/, '')}/internal/payouts`
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-key': env.internalKey,
        ...(params.requestId ? { 'x-request-id': params.requestId } : {})
      },
      body: JSON.stringify({
        referenceId: params.referenceId,
        amount: params.amount,
        bankBin: params.bankBin,
        accountNumber: params.accountNumber
      }),
      signal: AbortSignal.timeout(20000)
    })
  } catch {
    throw new HttpError(
      503,
      'PAYOUT_STATUS_UNKNOWN',
      'Không nhận được phản hồi từ cổng chi trả ngân hàng. Vui lòng kiểm tra lại lịch sử đối soát trước khi thử lại.'
    )
  }

  const body = (await response.json().catch(() => null)) as {
    success?: boolean
    data?: InternalPayoutResult
    error?: { code?: string; message?: string }
  } | null

  if (!response.ok || body?.success !== true || !body.data) {
    if (response.status >= 400 && response.status < 500) {
      return {
        provider: 'payos',
        outcome: 'FAILED',
        bankTransactionId: null,
        failureCode: body?.error?.code || `HTTP_${response.status}`
      }
    }
    throw new HttpError(
      503,
      body?.error?.code || 'PAYOUT_STATUS_UNKNOWN',
      body?.error?.message || 'Cổng chi trả ngân hàng đang bận hoặc chưa xác nhận được trạng thái.'
    )
  }

  return body.data
}

export async function getSettlementSummary(merchantId: string): Promise<SettlementSummary> {
  const merchant = await prisma.merchant.findFirst({
    where: { id: merchantId, deletedAt: null }
  })
  if (!merchant) throw new HttpError(404, 'MERCHANT_NOT_FOUND', 'Không tìm thấy hồ sơ Merchant')

  const history = await prisma.merchantSettlement.findMany({
    where: { merchantId: merchant.id },
    orderBy: { createdAt: 'desc' },
    take: 20
  })

  return {
    merchantId: merchant.id,
    autoSettleEnabled: merchant.autoSettleEnabled,
    autoSettleHour: merchant.autoSettleHour,
    mdrRateBps: merchant.mdrRateBps,
    bankAccount: merchant.bankAccount,
    history: history.map(serializeSettlement)
  }
}

export async function updateSettlementConfig(
  merchantId: string,
  input: { autoSettleEnabled?: boolean; autoSettleHour?: number; bankAccount?: string | null }
): Promise<SettlementSummary> {
  await prisma.merchant.update({
    where: { id: merchantId },
    data: {
      ...(typeof input.autoSettleEnabled === 'boolean' ? { autoSettleEnabled: input.autoSettleEnabled } : {}),
      ...(typeof input.autoSettleHour === 'number' ? { autoSettleHour: input.autoSettleHour } : {}),
      ...(input.bankAccount !== undefined ? { bankAccount: input.bankAccount } : {})
    }
  })
  return getSettlementSummary(merchantId)
}

export async function withdrawMerchantInstant(params: {
  merchantId: string
  ownerId: string
  businessName: string
  bankAccount: string | null
  overrideBankName?: string
  overrideBankBin?: string
  overrideBankAccount?: string
  amount: string
  destinationType: SettlementDestinationType
  pin: string
  gatewayToken: string | undefined
  requestId?: string
}): Promise<{ settlement: SettlementRecordView; wallet: Awaited<ReturnType<typeof getMerchantWalletBalance>> }> {
  const amountBigInt = parseWholeVnd(params.amount)
  if (amountBigInt < MIN_INSTANT_WITHDRAW_VND) {
    throw new HttpError(400, 'INVALID_AMOUNT', 'Số tiền rút tối thiểu là 10.000 ₫')
  }

  const effectiveBankAccount = (params.overrideBankAccount || params.bankAccount || '').trim()
  const effectiveBankName = (params.overrideBankName || '').trim()
  const resolvedBankBin = params.destinationType === 'BANK_ACCOUNT'
    ? resolveBankBin(effectiveBankName, params.overrideBankBin)
    : null

  if (params.destinationType === 'BANK_ACCOUNT' && !effectiveBankAccount) {
    throw new HttpError(
      400,
      'BANK_ACCOUNT_REQUIRED',
      'Vui lòng chọn ngân hàng và nhập số tài khoản nhận tiền.'
    )
  }
  if (params.destinationType === 'BANK_ACCOUNT' && !resolvedBankBin) {
    throw new HttpError(
      400,
      'UNSUPPORTED_BANK',
      `Không xác định được mã BIN cho ngân hàng "${effectiveBankName || 'chưa chọn'}". Vui lòng chọn ngân hàng hợp lệ.`
    )
  }

  const walletBefore = await getMerchantWalletBalance(params.merchantId, params.requestId)
  const available = parseWholeVnd(walletBefore.availableBalance)
  if (available < amountBigInt) {
    throw new HttpError(400, 'INSUFFICIENT_FUNDS', 'Số dư khả dụng trong ví Merchant không đủ.')
  }

  const settlementId = randomUUID()
  const amountStr = amountBigInt.toString()

  // Xác thực mã PIN 6 số của chủ cửa hàng trước khi dịch chuyển tiền
  await verifyOwnerPin(params.pin, settlementId, amountStr, params.gatewayToken, params.requestId)

  const referenceId = `msettle-${settlementId}`
  let walletTransactionId: string | null = null
  let destination: string
  let mode: 'INSTANT_WALLET' | 'INSTANT_BANK'
  let note: string

  if (params.destinationType === 'PERSONAL_WALLET') {
    mode = 'INSTANT_WALLET'
    destination = 'Ví cá nhân FinVault'
    note = `Rút nhanh từ ví Merchant (${params.businessName}) về ví cá nhân`
    const res = await transferMerchantToPersonalWallet({
      merchantId: params.merchantId,
      ownerId: params.ownerId,
      amount: amountStr,
      referenceId,
      note,
      requestId: params.requestId
    })
    walletTransactionId = res.transactionId
  } else {
    mode = 'INSTANT_BANK'
    destination = effectiveBankName
      ? `${effectiveBankName} · STK ${effectiveBankAccount}`
      : `STK ${effectiveBankAccount} (Napas 24/7)`
    note = `Rút nhanh từ ví Merchant (${params.businessName}) về ${destination}`
    const res = await debitMerchantToBankSettlement({
      merchantId: params.merchantId,
      amount: amountStr,
      referenceId,
      note,
      requestId: params.requestId
    })
    walletTransactionId = res.transactionId

    const payout = await executeInternalBankPayout({
      referenceId,
      amount: amountStr,
      bankBin: resolvedBankBin!,
      accountNumber: effectiveBankAccount,
      requestId: params.requestId
    })

    if (payout.outcome === 'FAILED') {
      await refundMerchantBankSettlement({
        merchantId: params.merchantId,
        amount: amountStr,
        referenceId: `msettle-refund-${settlementId}`,
        note: `Hoàn tiền rút ngân hàng thất bại (${payout.failureCode || 'PAYOUT_FAILED'})`,
        requestId: params.requestId
      })
      await prisma.merchantSettlement.create({
        data: {
          id: settlementId,
          merchantId: params.merchantId,
          ownerId: params.ownerId,
          mode,
          grossAmount: amountStr,
          feeAmount: '0',
          netAmount: amountStr,
          destination,
          status: 'FAILED',
          walletTransactionId,
          referenceId,
          note: `${note} — Chi trả thất bại (${payout.failureCode || 'PAYOUT_FAILED'}), đã hoàn tiền về ví Merchant`
        }
      })
      throw new HttpError(
        502,
        'PAYOUT_FAILED',
        `Chuyển khoản qua PayOS thất bại (${payout.failureCode || 'PAYOUT_FAILED'}). Tiền đã được hoàn lại vào ví Merchant.`
      )
    }

    if (payout.bankTransactionId) {
      note = `${note} · Mã PayOS: ${payout.bankTransactionId}`
    } else if (payout.outcome === 'PENDING') {
      note = `${note} · PayOS đang xử lý`
    }
  }

  const eventId = randomUUID()
  const occurredAt = new Date().toISOString()

  const created = await prisma.$transaction(async (tx) => {
    const row = await tx.merchantSettlement.create({
      data: {
        id: settlementId,
        merchantId: params.merchantId,
        ownerId: params.ownerId,
        mode,
        grossAmount: amountStr,
        feeAmount: '0',
        netAmount: amountStr,
        destination,
        status: 'COMPLETED',
        walletTransactionId,
        referenceId,
        note
      }
    })

    await tx.merchantOutboxEvent.create({
      data: {
        id: eventId,
        aggregateId: settlementId,
        aggregateVersion: 1,
        eventType: 'funding.cashout_completed',
        payload: {
          eventId,
          eventType: 'funding.cashout_completed',
          eventVersion: 1,
          occurredAt,
          data: {
            cashOutId: settlementId,
            userId: params.ownerId,
            amount: amountStr,
            ...(walletTransactionId ? { walletTransactionId } : {})
          }
        }
      }
    })

    return row
  })

  const walletAfter = await getMerchantWalletBalance(params.merchantId, params.requestId)
  return {
    settlement: serializeSettlement(created),
    wallet: walletAfter
  }
}

export async function runTPlusOneSettlementForMerchant(params: {
  merchantId: string
  requestId?: string
  silentIfEmpty?: boolean
}): Promise<{ settled: boolean; settlement?: SettlementRecordView; wallet?: Awaited<ReturnType<typeof getMerchantWalletBalance>> }> {
  const merchant = await prisma.merchant.findFirst({
    where: { id: params.merchantId, deletedAt: null, status: 'APPROVED' }
  })
  if (!merchant) {
    if (params.silentIfEmpty) return { settled: false }
    throw new HttpError(404, 'MERCHANT_NOT_FOUND', 'Không tìm thấy cửa hàng đã duyệt')
  }

  if (!merchant.bankAccount?.trim()) {
    if (params.silentIfEmpty) return { settled: false }
    throw new HttpError(
      400,
      'BANK_ACCOUNT_REQUIRED',
      'Vui lòng cập nhật số tài khoản ngân hàng liên kết để chạy đối soát tự động (T+1).'
    )
  }

  const walletBefore = await getMerchantWalletBalance(merchant.id, params.requestId)
  const gross = parseWholeVnd(walletBefore.availableBalance)
  if (gross <= 0n) {
    if (params.silentIfEmpty) return { settled: false }
    throw new HttpError(400, 'NOTHING_TO_SETTLE', 'Ví Merchant hiện không có số dư khả dụng để đối soát.')
  }

  const mdrBps = BigInt(Math.max(0, merchant.mdrRateBps || 0))
  const fee = (gross * mdrBps) / 10_000n
  const net = gross - fee

  const settlementId = randomUUID()
  const referenceId = `mt1-${settlementId}`
  const destination = `STK ${merchant.bankAccount.trim()} (Đối soát T+1)`
  const note = `Đối soát tự động T+1 (${merchant.businessName}) về ${merchant.bankAccount.trim()} · Phí MDR: ${fee.toString()}đ`

  const res = await debitMerchantToBankSettlement({
    merchantId: merchant.id,
    amount: gross.toString(),
    referenceId,
    note,
    requestId: params.requestId
  })

  const created = await prisma.merchantSettlement.create({
    data: {
      id: settlementId,
      merchantId: merchant.id,
      ownerId: merchant.ownerId,
      mode: 'AUTO_T_PLUS_1',
      grossAmount: gross.toString(),
      feeAmount: fee.toString(),
      netAmount: net.toString(),
      destination,
      status: 'COMPLETED',
      walletTransactionId: res.transactionId,
      referenceId,
      note
    }
  })

  const walletAfter = await getMerchantWalletBalance(merchant.id, params.requestId)
  return {
    settled: true,
    settlement: serializeSettlement(created),
    wallet: walletAfter
  }
}

function getVietnamDateParts(now = new Date()): { dateKey: string; hour: number; startOfDayUtc: Date } {
  const vnMs = now.getTime() + 7 * 60 * 60 * 1000
  const vnDate = new Date(vnMs)
  const y = vnDate.getUTCFullYear()
  const m = String(vnDate.getUTCMonth() + 1).padStart(2, '0')
  const d = String(vnDate.getUTCDate()).padStart(2, '0')
  const hour = vnDate.getUTCHours()
  const startOfDayUtc = new Date(`${y}-${m}-${d}T00:00:00.000+07:00`)
  return { dateKey: `${y}-${m}-${d}`, hour, startOfDayUtc }
}

/**
 * Scheduler đối soát tự động cuối ngày (T+1) cho tất cả Merchant bật autoSettleEnabled.
 */
export function startAutoSettlementScheduler(intervalMs = 15 * 60 * 1000): () => void {
  let running = false

  const tick = async () => {
    if (running) return
    running = true
    try {
      const { hour, startOfDayUtc } = getVietnamDateParts()
      const merchants = await prisma.merchant.findMany({
        where: {
          status: 'APPROVED',
          deletedAt: null,
          autoSettleEnabled: true,
          bankAccount: { not: null },
          autoSettleHour: { lte: hour }
        }
      })

      for (const merchant of merchants) {
        const alreadyToday = await prisma.merchantSettlement.findFirst({
          where: {
            merchantId: merchant.id,
            mode: 'AUTO_T_PLUS_1',
            createdAt: { gte: startOfDayUtc }
          }
        })
        if (alreadyToday) continue

        try {
          const result = await runTPlusOneSettlementForMerchant({
            merchantId: merchant.id,
            silentIfEmpty: true
          })
          if (result.settled && result.settlement) {
            console.log(
              `[Merchant T+1] Đã đối soát tự động ${result.settlement.netAmount} VND cho ${merchant.businessName} (${merchant.id})`
            )
          }
        } catch (err) {
          console.error(`[Merchant T+1] Lỗi đối soát cho merchant ${merchant.id}:`, err)
        }
      }
    } catch (err) {
      console.error('[Merchant T+1] Lỗi vòng lặp scheduler:', err)
    } finally {
      running = false
    }
  }

  const timer = setInterval(() => {
    void tick()
  }, intervalMs)
  timer.unref()

  return () => clearInterval(timer)
}
