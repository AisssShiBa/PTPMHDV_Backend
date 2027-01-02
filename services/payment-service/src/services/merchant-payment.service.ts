import crypto, { randomUUID } from 'crypto';
import { IdempotencyStatus } from '@prisma/client';
import { MerchantClient } from '../clients/merchant.client';
import { WalletClient } from '../clients/wallet.client';
import { DomainException } from '../utils/domain.exception';
import { PaymentStatus, PaymentType } from '../utils/enums';
import { prisma } from '../utils/prisma';
import {
  formatVndDecimal,
  releaseReservedVoucherInTx,
  reserveUserVoucherInTx,
} from './voucher.service';

export interface MerchantCheckoutDto {
  userId: string;
  qrToken: string;
  amount: string;
  note?: string;
  voucherCode?: string;
  idempotencyKey: string;
}

export interface MerchantPaymentResponse {
  id: string;
  userId: string;
  status: string;
  amount: string;
  originalAmount: string | null;
  discountAmount: string | null;
  voucherCode: string | null;
  userVoucherId: string | null;
  type: string;
  referenceId: string;
  destinationUserId: string | null;
  destinationOwnerType: string | null;
  holdExpiresAt: Date | string | null;
  merchant: {
    merchantId: string;
    outletId: string;
    businessName: string;
  };
  [key: string]: unknown;
}

function normalizeCanonicalVnd(amount: string): string {
  const trimmed = amount.trim();
  const intPart = trimmed.endsWith('.00') ? trimmed.slice(0, -3) : trimmed;
  if (!/^[1-9]\d{0,17}$/.test(intPart) || BigInt(intPart) <= 0n) {
    throw new DomainException(400, 'INVALID_AMOUNT', 'Số tiền thanh toán phải là chuỗi số nguyên dương VND.');
  }
  return intPart;
}

function buildRequestHash(amount: string, qrToken: string, note?: string, voucherCode?: string): string {
  const qrTokenHash = crypto.createHash('sha256').update(qrToken, 'utf8').digest('hex');
  const base = `${amount}|MERCHANT_QR|${qrTokenHash}|${(note || '').trim()}`;
  const raw = voucherCode ? `${base}|VOUCHER:${voucherCode}` : base;
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function attachMerchantMeta(payment: any): MerchantPaymentResponse {
  return {
    ...payment,
    amount: formatVndDecimal(payment.amount) ?? String(payment.amount),
    originalAmount: formatVndDecimal(payment.originalAmount),
    discountAmount: formatVndDecimal(payment.discountAmount),
    voucherCode: payment.voucherCode ?? null,
    userVoucherId: payment.userVoucherId ?? null,
    merchant: {
      merchantId: payment.destinationUserId || '',
      outletId: payment.merchantOutletId || payment.referenceId || '',
      businessName: payment.merchantBusinessName || '',
    },
  };
}

export class MerchantPaymentService {
  constructor(
    private readonly walletClient: WalletClient = new WalletClient(),
    private readonly merchantClient: MerchantClient = new MerchantClient()
  ) {}

  async checkout(dto: MerchantCheckoutDto): Promise<{ payment: MerchantPaymentResponse; replayed: boolean }> {
    const canonicalAmount = normalizeCanonicalVnd(dto.amount);
    const cleanNote = dto.note?.trim() || '';
    const normalizedVoucherCode = dto.voucherCode?.trim()
      ? dto.voucherCode.trim().toUpperCase()
      : undefined;
    const requestHash = buildRequestHash(canonicalAmount, dto.qrToken, cleanNote, normalizedVoucherCode);

    // 1. Kiểm tra idempotency replay TRƯỚC khi gọi merchant-service để các lần retry đơn đã hoàn tất vẫn hoạt động ngay cả khi merchant-service gặp sự cố.
    const existingBeforeResolve = await prisma.payment.findUnique({
      where: {
        userId_idempotencyKey: {
          userId: dto.userId,
          idempotencyKey: dto.idempotencyKey,
        },
      },
    });

    if (existingBeforeResolve) {
      if (existingBeforeResolve.requestHash !== requestHash) {
        throw new DomainException(
          422,
          'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD',
          'Idempotency key reused with different payload'
        );
      }
      if (existingBeforeResolve.idempotencyStatus === IdempotencyStatus.COMPLETED) {
        return { payment: attachMerchantMeta(existingBeforeResolve), replayed: true };
      }
      if (existingBeforeResolve.idempotencyStatus === IdempotencyStatus.PROCESSING) {
        throw new DomainException(
          409,
          'IDEMPOTENCY_REQUEST_IN_PROGRESS',
          'Request in progress. Please retry later.'
        );
      }
      throw new DomainException(
        409,
        'CHECKOUT_FAILED',
        'Previous checkout attempt failed. Please use a new Idempotency-Key.'
      );
    }

    // 2. Giải mã và xác thực chữ ký QR thông qua merchant-service (không bao giờ tin merchantId do client tự gửi lên).
    const resolved = await this.merchantClient.resolveQr(dto.qrToken);
    if (!resolved.active) {
      throw new DomainException(409, 'MERCHANT_NOT_ACTIVE', 'Cửa hàng hiện không hoạt động hoặc chưa được phê duyệt.');
    }
    if (resolved.ownerId && resolved.ownerId === dto.userId) {
      throw new DomainException(400, 'SELF_TRANSFER_NOT_ALLOWED', 'Không thể thanh toán cho cửa hàng của chính mình.');
    }

    const paymentId = randomUUID();
    const holdId = randomUUID();
    const holdExpiresAt = new Date(Date.now() + 5 * 60 * 1000);
    const idempotencyExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    let payment: any;
    let holdAmountStr = canonicalAmount;
    try {
      const historyNote = cleanNote
        ? `Merchant QR checkout (${resolved.outletCode}): ${cleanNote}`
        : `Merchant QR checkout (${resolved.outletCode})`;

      if (normalizedVoucherCode) {
        payment = await prisma.$transaction(async (tx) => {
          const reserved = await reserveUserVoucherInTx(tx, {
            userId: dto.userId,
            voucherCode: normalizedVoucherCode,
            paymentId,
            paymentType: 'MERCHANT_QR',
            amount: canonicalAmount,
          });
          holdAmountStr = reserved.finalAmount;
          const effectiveHoldId = BigInt(reserved.finalAmount) > 0n ? holdId : null;

          return await tx.payment.create({
            data: {
              id: paymentId,
              userId: dto.userId,
              amount: reserved.finalAmount,
              originalAmount: reserved.originalAmount,
              discountAmount: reserved.discountAmount,
              voucherCode: reserved.voucherCode,
              userVoucherId: reserved.userVoucherId,
              type: PaymentType.WALLET_TRANSFER,
              referenceId: resolved.outletId,
              destinationUserId: resolved.merchantId,
              destinationOwnerType: 'MERCHANT',
              merchantOutletId: resolved.outletId,
              merchantBusinessName: resolved.businessName,
              callbackTopic: 'finvault.events',
              idempotencyKey: dto.idempotencyKey,
              requestHash,
              idempotencyStatus: IdempotencyStatus.PROCESSING,
              idempotencyExpiresAt,
              status: PaymentStatus.PENDING,
              holdId: effectiveHoldId,
              holdExpiresAt,
              histories: {
                create: {
                  id: randomUUID(),
                  toStatus: PaymentStatus.PENDING,
                  note: historyNote,
                },
              },
            },
          });
        });
      } else {
        payment = await prisma.payment.create({
          data: {
            id: paymentId,
            userId: dto.userId,
            amount: canonicalAmount,
            type: PaymentType.WALLET_TRANSFER,
            referenceId: resolved.outletId,
            destinationUserId: resolved.merchantId,
            destinationOwnerType: 'MERCHANT',
            merchantOutletId: resolved.outletId,
            merchantBusinessName: resolved.businessName,
            callbackTopic: 'finvault.events',
            idempotencyKey: dto.idempotencyKey,
            requestHash,
            idempotencyStatus: IdempotencyStatus.PROCESSING,
            idempotencyExpiresAt,
            status: PaymentStatus.PENDING,
            holdId,
            holdExpiresAt,
            histories: {
              create: {
                id: randomUUID(),
                toStatus: PaymentStatus.PENDING,
                note: historyNote,
              },
            },
          },
        });
      }
    } catch (err: any) {
      if (err?.code === 'P2002') {
        const raced = await prisma.payment.findUnique({
          where: {
            userId_idempotencyKey: {
              userId: dto.userId,
              idempotencyKey: dto.idempotencyKey,
            },
          },
        });
        if (!raced) {
          throw new DomainException(500, 'INTERNAL_ERROR', 'Idempotency conflict but record missing');
        }
        if (raced.requestHash !== requestHash) {
          throw new DomainException(
            422,
            'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD',
            'Idempotency key reused with different payload'
          );
        }
        if (raced.idempotencyStatus === IdempotencyStatus.COMPLETED) {
          return { payment: attachMerchantMeta(raced), replayed: true };
        }
        if (raced.idempotencyStatus === IdempotencyStatus.PROCESSING) {
          throw new DomainException(409, 'IDEMPOTENCY_REQUEST_IN_PROGRESS', 'Request in progress. Please retry later.');
        }
        throw new DomainException(409, 'CHECKOUT_FAILED', 'Previous checkout attempt failed. Please use a new Idempotency-Key.');
      }
      throw err;
    }

    // 3. Tạo lệnh giữ tiền (hold) trên ví người mua trỏ tới ví MERCHANT (userId = merchantId, ownerType = 'MERCHANT').
    // Bỏ qua bước hold ví nếu voucher giảm giá khiến finalAmount về 0 VND.
    if (payment.holdId && BigInt(holdAmountStr) > 0n) {
      try {
        await this.walletClient.createHold(
          dto.userId,
          holdAmountStr,
          payment.holdId,
          payment.holdExpiresAt.toISOString(),
          resolved.merchantId,
          'MERCHANT'
        );
      } catch (err: any) {
        const isDeterministic = err instanceof DomainException && err.status >= 400 && err.status < 500;
        if (isDeterministic) {
          const mappedCode =
            err.status === 404 || err.code === 'DESTINATION_WALLET_NOT_FOUND'
              ? 'MERCHANT_WALLET_NOT_FOUND'
              : err.code;
          if (payment.userVoucherId) {
            await prisma.$transaction(async (tx) => {
              await tx.payment.update({
                where: { id: payment.id },
                data: {
                  status: PaymentStatus.FAILED,
                  idempotencyStatus: IdempotencyStatus.FAILED,
                  failureCode: mappedCode,
                  failureReason: err.message,
                },
              });
              await releaseReservedVoucherInTx(tx, {
                userVoucherId: payment.userVoucherId,
                paymentId: payment.id,
              });
            });
          } else {
            await prisma.payment.update({
              where: { id: payment.id },
              data: {
                status: PaymentStatus.FAILED,
                idempotencyStatus: IdempotencyStatus.FAILED,
                failureCode: mappedCode,
                failureReason: err.message,
              },
            });
          }
          if (mappedCode === 'MERCHANT_WALLET_NOT_FOUND') {
            throw new DomainException(404, 'MERCHANT_WALLET_NOT_FOUND', 'Ví của cửa hàng chưa được kích hoạt.');
          }
          throw err;
        }
        throw new DomainException(
          503,
          'WALLET_UNAVAILABLE',
          'Dịch vụ ví đang bận. Vui lòng thử lại với cùng mã giao dịch.'
        );
      }
    }

    const finalized = await prisma.payment.update({
      where: { id: payment.id },
      data: { idempotencyStatus: IdempotencyStatus.COMPLETED },
    });

    return { payment: attachMerchantMeta(finalized), replayed: false };
  }
}
