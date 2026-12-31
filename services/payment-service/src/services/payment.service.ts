import { P2pService } from './p2p.service';
import { DomainException } from '../utils/domain.exception';
import { PaymentStatus, OutboxEventStatus, PaymentType } from '../utils/enums';
import { IdempotencyStatus, Prisma } from '@prisma/client';
import { TransactionTokenPayload } from '../middlewares/transactionToken';
import { prisma } from '../utils/prisma';
import { randomUUID } from 'crypto';
import * as crypto from 'crypto';
import { WalletClient } from '../clients/wallet.client';
import { MerchantClient } from '../clients/merchant.client';
import { drainOutbox } from '../jobs/outbox.job';
import {
  consumeReservedVoucherInTx,
  createVoucherException,
  formatVndDecimal,
  releaseReservedVoucherInTx,
  reserveUserVoucherInTx,
  VOUCHER_ERROR_CODES,
} from './voucher.service';

export interface CheckoutDto {
  userId: string;
  amount: number | string;
  type: PaymentType;
  referenceId?: string;
  destinationUserId?: string;
  destinationOwnerType?: string;
  callbackTopic: string;
  idempotencyKey: string;
  voucherCode?: string;
}

function triggerOutboxDrain(): void {
  void drainOutbox().catch(error => {
    console.error('[Payment Outbox] Post-commit drain failed', error instanceof Error ? error.message : 'unknown error');
  });
}

export class PaymentService {
  constructor(
    private walletClient: WalletClient = new WalletClient(),
    private merchantClient: MerchantClient = new MerchantClient()
  ) { }

  async checkout(dto: CheckoutDto) {
    const destUserId = dto.destinationUserId || (dto.type === PaymentType.WALLET_TRANSFER ? dto.referenceId : undefined);
    const destOwnerType = dto.destinationOwnerType || (destUserId ? 'USER' : undefined);

    // K06: Đóng lỗ hổng — không cho phép client tự gửi destinationOwnerType = MERCHANT trên /checkout chung.
    if (destOwnerType === 'MERCHANT') {
      throw new DomainException(
        403,
        'MERCHANT_CHECKOUT_REQUIRED',
        'Thanh toán cho cửa hàng bắt buộc sử dụng /api/payments/merchant/checkout kèm mã QR đã ký.'
      );
    }

    const normalizedVoucherCode = dto.voucherCode?.trim()
      ? dto.voucherCode.trim().toUpperCase()
      : undefined;

    // Kiểm loại giao dịch
    if (dto.type === PaymentType.WALLET_TRANSFER) {
      if (normalizedVoucherCode) {
        throw createVoucherException(
          VOUCHER_ERROR_CODES.VOUCHER_NOT_APPLICABLE,
          'Voucher không áp dụng cho giao dịch chuyển tiền P2P.'
        );
      }
      // Kiểm tra người nhận 
      if (!destUserId) throw new DomainException(400, 'DESTINATION_REQUIRED', 'A destination wallet is required');
      // Chuyển giao toàn bộ cho P2P checkout
      return new P2pService(this.walletClient).checkout({ ...dto, destinationUserId: destUserId, destinationOwnerType: destOwnerType });
    }

    // Kiểm tra nghiệp vụ người nhận: khác người gửi (không gửi cho chính mình), tồn tại, ví ACTIVE
    if (destUserId) {
      if (destUserId === dto.userId) {
        throw new DomainException(400, 'SELF_TRANSFER_NOT_ALLOWED', 'Không thể chuyển tiền cho chính mình');
      }
      const destWallet = await this.walletClient.getBalance(destUserId);
      if (!destWallet) {
        throw new DomainException(404, 'DESTINATION_WALLET_NOT_FOUND', 'Người nhận không tồn tại hoặc chưa kích hoạt ví');
      }
      if (destWallet.status !== 'ACTIVE') {
        throw new DomainException(400, 'DESTINATION_WALLET_NOT_ACTIVE', 'Ví người nhận không ở trạng thái hoạt động');
      }
    }


    // Băng thông tin nội bộ nội dung đơn hàng tránh trường hợp client dùng lại idempotencyKey cũ nhưng thay đổi số tiền.
    const baseHashData = `${dto.amount}|${dto.type}|${dto.referenceId || ''}|${destUserId || ''}|${dto.callbackTopic}`;
    const hashData = normalizedVoucherCode ? `${baseHashData}|VOUCHER:${normalizedVoucherCode}` : baseHashData;
    const requestHash = crypto.createHash('sha256').update(hashData).digest('hex');

    const paymentId = randomUUID();
    const holdId = randomUUID();
    const holdExpiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 phút (theo yêu cầu P0-3)
    const idempotencyExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 giờ

    let payment: any;

    // 1. Thử tranh khóa (Acquire Lock) bằng cách CREATE thẳng
    try {
      if (normalizedVoucherCode) {
        payment = await prisma.$transaction(async (tx) => {
          const reserved = await reserveUserVoucherInTx(tx, {
            userId: dto.userId,
            voucherCode: normalizedVoucherCode,
            paymentId,
            paymentType: dto.type,
            amount: dto.amount.toString(),
          });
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
              type: dto.type,
              referenceId: dto.referenceId || '',
              destinationUserId: destUserId || null,
              destinationOwnerType: destOwnerType || null,
              callbackTopic: dto.callbackTopic,
              idempotencyKey: dto.idempotencyKey,
              requestHash,
              idempotencyStatus: IdempotencyStatus.PROCESSING,
              idempotencyExpiresAt,
              status: PaymentStatus.PENDING,
              holdId: effectiveHoldId,
              holdExpiresAt: holdExpiresAt,
              histories: {
                create: {
                  id: randomUUID(),
                  toStatus: PaymentStatus.PENDING,
                  note: 'Payment checkout created in PROCESSING state',
                }
              }
            }
          });
        });
      } else {
        payment = await prisma.payment.create({
          data: {
            id: paymentId,
            userId: dto.userId,
            amount: dto.amount,
            type: dto.type,
            referenceId: dto.referenceId || '',
            destinationUserId: destUserId || null,
            destinationOwnerType: destOwnerType || null,
            callbackTopic: dto.callbackTopic,
            idempotencyKey: dto.idempotencyKey,
            requestHash,
            idempotencyStatus: IdempotencyStatus.PROCESSING,
            idempotencyExpiresAt,
            status: PaymentStatus.PENDING,
            holdId: holdId,
            holdExpiresAt: holdExpiresAt,
            histories: {
              create: {
                id: randomUUID(),
                toStatus: PaymentStatus.PENDING,
                note: 'Payment checkout created in PROCESSING state',
              }
            }
          }
        });
      }
    } catch (err: any) {
      if (err.code === 'P2002') { // Lỗi Unique Constraint (Idempotency Key đã tồn tại)
        const existing = await prisma.payment.findUnique({
          where: { userId_idempotencyKey: { userId: dto.userId, idempotencyKey: dto.idempotencyKey } }
        });

        // Kiểm tra cùng key nhưng đổi nội dung => Lỗi 422.
        if (!existing) throw new DomainException(500, 'INTERNAL_ERROR', 'Idempotency conflict but record missing');

        // Kiểm tra tính toàn vẹn Payload
        if (existing.requestHash !== requestHash && existing.requestHash !== 'LEGACY') {
          throw new DomainException(422, 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD', 'Idempotency key reused with different payload');
        }

        // Xử lý State Machine, đơn hàng trước đó đang chạy dở => Báo bận 409.
        if (existing.idempotencyStatus === IdempotencyStatus.PROCESSING) {
          throw new DomainException(409, 'IDEMPOTENCY_REQUEST_IN_PROGRESS', 'Request in progress. Please retry later.');
        }

        // Nếu đơn hàng trước đã hoàn tất => Trả về kết quả cũ ngay (không trừ tiền lần 2)
        if (existing.idempotencyStatus === IdempotencyStatus.COMPLETED) {
          return { payment: existing, replayed: true };
        }

        // Nếu đơn truóc đó bị FAILED => Cho phép thử lại.
        if (existing.idempotencyStatus === IdempotencyStatus.FAILED) {
          // Retry an toàn
          if (normalizedVoucherCode) {
            payment = await prisma.$transaction(async (tx) => {
              const reserved = await reserveUserVoucherInTx(tx, {
                userId: dto.userId,
                voucherCode: normalizedVoucherCode,
                paymentId: existing.id,
                paymentType: dto.type,
                amount: dto.amount.toString(),
              });
              const effectiveHoldId = BigInt(reserved.finalAmount) > 0n ? holdId : null;
              const updateRes = await tx.payment.updateMany({
                where: { id: existing.id, idempotencyStatus: IdempotencyStatus.FAILED },
                data: {
                  idempotencyStatus: IdempotencyStatus.PROCESSING,
                  status: PaymentStatus.PENDING,
                  amount: reserved.finalAmount,
                  originalAmount: reserved.originalAmount,
                  discountAmount: reserved.discountAmount,
                  voucherCode: reserved.voucherCode,
                  userVoucherId: reserved.userVoucherId,
                  requestHash,
                  holdId: effectiveHoldId,
                  holdExpiresAt,
                  idempotencyExpiresAt
                }
              });
              if (updateRes.count === 0) {
                throw new DomainException(409, 'IDEMPOTENCY_REQUEST_IN_PROGRESS', 'Request in progress by another thread.');
              }
              return {
                ...existing,
                idempotencyStatus: IdempotencyStatus.PROCESSING,
                status: PaymentStatus.PENDING,
                amount: reserved.finalAmount,
                originalAmount: reserved.originalAmount,
                discountAmount: reserved.discountAmount,
                voucherCode: reserved.voucherCode,
                userVoucherId: reserved.userVoucherId,
                holdId: effectiveHoldId,
                holdExpiresAt,
              };
            });
          } else {
            const updateRes = await prisma.payment.updateMany({
              where: { id: existing.id, idempotencyStatus: IdempotencyStatus.FAILED },
              data: {
                idempotencyStatus: IdempotencyStatus.PROCESSING, // Cập nhật lại thành PROCESSING và cấp holdId mới.
                requestHash,
                holdId,
                holdExpiresAt,
                idempotencyExpiresAt
              }
            });
            if (updateRes.count === 0) {
              throw new DomainException(409, 'IDEMPOTENCY_REQUEST_IN_PROGRESS', 'Request in progress by another thread.');
            }
            payment = { ...existing, idempotencyStatus: IdempotencyStatus.PROCESSING, holdId, holdExpiresAt };
          }
        }
      } else {
        throw err;
      }
    }

    // 2. Chạy nghiệp vụ Side-effect (Call sang Wallet Service)
    const holdAmountStr = formatVndDecimal(payment.amount) ?? payment.amount.toString();
    const shouldHoldWallet = Boolean(payment.holdId) && BigInt(holdAmountStr) > 0n;
    if (shouldHoldWallet) {
      try {
        const destinationUserId = payment.destinationUserId || undefined;
        const destinationOwnerType = payment.destinationOwnerType || (destinationUserId ? 'USER' : undefined);
        await this.walletClient.createHold(dto.userId, holdAmountStr, payment.holdId!, payment.holdExpiresAt!.toISOString(), destinationUserId, destinationOwnerType);
      } catch (err: any) {
        // Nếu hold xịt, nhả khóa về FAILED cho phép retry và nhả voucher nếu có
        if (payment.userVoucherId) {
          await prisma.$transaction(async (tx) => {
            await tx.payment.update({
              where: { id: payment.id! },
              data: {
                idempotencyStatus: IdempotencyStatus.FAILED,
                status: PaymentStatus.FAILED,
                failureReason: 'Hold failed: ' + (err.message || 'Unknown')
              }
            });
            await releaseReservedVoucherInTx(tx, {
              userVoucherId: payment.userVoucherId,
              paymentId: payment.id!,
            });
          });
        } else {
          await prisma.payment.update({
            where: { id: payment.id! },
            data: {
              idempotencyStatus: IdempotencyStatus.FAILED,
              status: PaymentStatus.FAILED,
              failureReason: 'Hold failed: ' + (err.message || 'Unknown')
            }
          });
        }
        if (err instanceof DomainException) throw err;
        throw new DomainException(500, 'INTERNAL_ERROR', 'Failed to communicate with wallet service for hold');
      }
    }

    // 3. Hoàn tất Idempotency Lock
    const finalizedPayment = await prisma.payment.update({
      where: { id: payment.id! },
      data: { idempotencyStatus: IdempotencyStatus.COMPLETED } // Đóng dấu hoàn tất việc tạo đơn.
    });

    return { payment: finalizedPayment, replayed: false };
  }

  // Khác hàng confirm (yêu cầu thêm mã PIN).
  async confirm(id: string, requesterUserId: string, tokenPayload: TransactionTokenPayload) {
    const payment = await prisma.payment.findUnique({ where: { id } });
    if (!payment) throw new DomainException(404, 'NOT_FOUND', 'Payment not found');
    if (
      payment.type === PaymentType.WALLET_TRANSFER &&
      payment.destinationOwnerType !== 'MERCHANT' &&
      payment.status !== PaymentStatus.PROCESSING
    ) {
      const result = await new P2pService(this.walletClient).confirm(id, requesterUserId, tokenPayload);
      triggerOutboxDrain();
      return result;
    }

    // 1. Kiểm tra quyền sở hữu (ownership)
    if (payment.userId !== requesterUserId || tokenPayload.sub !== requesterUserId) {
      throw new DomainException(403, 'FORBIDDEN', 'Bạn không có quyền xác nhận thanh toán này');
    }

    // 2. Kiểm tra claims gắn chặt với paymentId và amount
    if (tokenPayload.paymentId !== payment.id) {
      throw new DomainException(403, 'FORBIDDEN', 'Transaction token does not match payment ID');
    }

    const tokenAmount = new Prisma.Decimal(tokenPayload.amount);
    if (!tokenAmount.equals(payment.amount)) {
      throw new DomainException(403, 'FORBIDDEN', 'Transaction token amount does not match payment amount');
    }

    // 3. Kiểm tra trạng thái Payment
    if (payment.status === PaymentStatus.SUCCESS) {
      throw new DomainException(409, 'PAYMENT_ALREADY_CONFIRMED', 'Payment has already been confirmed');
    }

    if (payment.status !== PaymentStatus.PENDING && payment.status !== PaymentStatus.PROCESSING) {
      throw new DomainException(409, 'CONFLICT', `Payment is in ${payment.status} status. Cannot confirm.`);
    }

    // 4. Kiểm tra TTL giữ tiền (nếu còn ở PENDING)
    if (payment.status === PaymentStatus.PENDING && payment.holdExpiresAt && payment.holdExpiresAt.getTime() < Date.now()) {
      if (payment.holdId) {
        // Nhả tiền.
        await this.walletClient.releaseHold(payment.userId, payment.holdId);
      }
      // Cập nhật đã hết hạn
      await prisma.$transaction(async tx => {
        const updated = await tx.payment.update({
          where: { id },
          data: {
            status: PaymentStatus.EXPIRED,
            histories: {
              create: {
                id: randomUUID(),
                fromStatus: payment.status,
                toStatus: PaymentStatus.EXPIRED,
                note: 'Hold expired during confirm',
              }
            }
          }
        });
        // Tạp sự kiện thông báo đã hết hạn vào outbox.
        await tx.outboxEvent.create({
          data: {
            id: randomUUID(),
            aggregateId: id,
            eventType: 'PAYMENT_EXPIRED',
            topic: payment.callbackTopic,
            payload: JSON.parse(JSON.stringify(updated)),
            status: OutboxEventStatus.PENDING,
          }
        });
        if (payment.userVoucherId) {
          await releaseReservedVoucherInTx(tx, {
            userVoucherId: payment.userVoucherId,
            paymentId: payment.id,
          });
        }
      });
      triggerOutboxDrain();
      throw new DomainException(410, 'PAYMENT_EXPIRED', 'Hold has expired, please checkout again');
    }

    // 4b. K06/K16: Với giao dịch MERCHANT còn PENDING, kiểm tra lại merchant còn active NGOÀI transaction và TRƯỚC khi tiêu thụ jti.
    let merchantOwnerId: string | undefined;
    if (payment.destinationOwnerType === 'MERCHANT' && payment.status === PaymentStatus.PENDING) {
      if (!payment.destinationUserId) {
        throw new DomainException(409, 'MERCHANT_NOT_ACTIVE', 'Thiếu thông tin cửa hàng trên giao dịch.');
      }
      // Lỗi mạng/5xx sẽ ném 503 MERCHANT_UNAVAILABLE ngay tại đây: không tiêu thụ token, không FAILED, không release hold.
      const activeCheck = await this.merchantClient.checkMerchantActive(payment.destinationUserId);
      merchantOwnerId = activeCheck.ownerId;
      if (!activeCheck.active) {
        if (payment.holdId) {
          await this.walletClient.releaseHold(payment.userId, payment.holdId);
        }
        await prisma.$transaction(async (tx) => {
          const updated = await tx.payment.update({
            where: { id },
            data: {
              status: PaymentStatus.FAILED,
              failureCode: 'MERCHANT_NOT_ACTIVE',
              failureReason: 'Merchant is not active or approved',
              histories: {
                create: {
                  id: randomUUID(),
                  fromStatus: payment.status,
                  toStatus: PaymentStatus.FAILED,
                  note: 'Merchant inactive during confirm; hold released',
                },
              },
            },
          });
          await tx.outboxEvent.create({
            data: {
              id: randomUUID(),
              aggregateId: id,
              eventType: 'PAYMENT_FAILED',
              topic: payment.callbackTopic,
              payload: JSON.parse(JSON.stringify(updated)),
              status: OutboxEventStatus.PENDING,
            },
          });
          if (payment.userVoucherId) {
            await releaseReservedVoucherInTx(tx, {
              userVoucherId: payment.userVoucherId,
              paymentId: payment.id,
            });
          }
        });
        triggerOutboxDrain();
        throw new DomainException(409, 'MERCHANT_NOT_ACTIVE', 'Cửa hàng hiện không hoạt động hoặc đã bị từ chối.');
      }
    }

    // 5. PENDING -> PROCESSING và consume token chống replay
    if (payment.status === PaymentStatus.PENDING) {
      // Lần đầu tiên. 
      await prisma.$transaction(async (tx) => {
        // Đưa mã định dang của token (jti) vào danh sách "Đã sử dụng"
        try {
          await tx.usedTransactionToken.create({
            data: {
              jti: tokenPayload.jti,
              paymentId: payment.id,
              userId: tokenPayload.sub,
            }
          });
        } catch (err: any) {
          if (err.code === 'P2002') { // Xử lý khi trùng mã jti
            throw new DomainException(409, 'TXN_TOKEN_REUSED', 'Transaction token has already been used');
          }
          throw err;
        }

        // Chuyển trạng thái đơn hàng sang PROCESSING
        await tx.payment.update({
          where: { id },
          data: {
            status: PaymentStatus.PROCESSING,
            histories: {
              create: {
                id: randomUUID(),
                fromStatus: PaymentStatus.PENDING,
                toStatus: PaymentStatus.PROCESSING,
                note: 'Payment status changed to PROCESSING before capture',
              }
            }
          }
        });
      });
    } else {
      // Khách hàng ấn lại (retry), mạng bị lag.
      try {
        await prisma.usedTransactionToken.create({
          data: {
            jti: tokenPayload.jti,
            paymentId: payment.id,
            userId: tokenPayload.sub,
          }
        });
      } catch (err: any) {
        if (err.code === 'P2002') {
          const used = await prisma.usedTransactionToken.findUnique({
            where: { jti: tokenPayload.jti }
          });
          // Token này đã được dùng cho ĐƠN KHÁC -> CHẶN.
          if (!used || used.paymentId !== payment.id) {
            throw new DomainException(409, 'TXN_TOKEN_REUSED', 'Transaction token has already been used');
          }
        } else {
          // Nếu đúng là token của CHÍNH ĐƠN NÀY đang thử lại -> CHO PHÉP ĐI TIẾP.
          throw err;
        }
      }
    }

    // 6. Gọi captureHold (lũy đẳng theo referenceId) kèm subsidyAmount nếu có voucher;
    //    nếu finalAmount = 0 (holdId === null) nhưng có discountAmount > 0 -> gọi settlePromoOnly.
    try {
      const subsidyAmount = payment.discountAmount ? payment.discountAmount.toFixed(2) : '0.00';
      const hasSubsidy = payment.discountAmount !== null && payment.discountAmount.gt(0);

      if (payment.holdId) {
        // Gọi API trừ tiền, chuyển tiền từ đóng băng sang trừ thật (kèm bù từ PROMO nếu có).
        await this.walletClient.captureHold(payment.userId, payment.holdId, hasSubsidy ? subsidyAmount : undefined);
      } else if (hasSubsidy) {
        await this.walletClient.settlePromoOnly({
          referenceId: payment.id,
          amount: subsidyAmount,
          destinationUserId: payment.destinationOwnerType === 'MERCHANT' ? payment.destinationUserId ?? undefined : undefined,
          destinationOwnerType: payment.destinationOwnerType === 'MERCHANT' ? 'MERCHANT' : 'SYSTEM',
          note: `Voucher 100% subsidy (${payment.voucherCode ?? payment.id})`,
        });
      }

      // Capture thành công -> chuyển sang SUCCESS, tiêu thụ voucher (nếu có), ghi outbox event PAYMENT_SUCCESS
      const completed = await prisma.$transaction(async (tx) => {
        const updated = await tx.payment.update({
          where: { id },
          data: {
            status: PaymentStatus.SUCCESS,
            histories: {
              create: {
                id: randomUUID(),
                fromStatus: PaymentStatus.PROCESSING,
                toStatus: PaymentStatus.SUCCESS,
                note: payment.holdId ? 'Wallet capture successful' : 'Zero-amount payment confirmed via voucher',
              }
            }
          }
        });

        if (payment.userVoucherId) {
          await consumeReservedVoucherInTx(tx, {
            userVoucherId: payment.userVoucherId,
            paymentId: payment.id,
          });
        }

        // Tạo sự kiện và đẩy lên Event
        const outboxPayload = JSON.parse(JSON.stringify(updated));
        if (merchantOwnerId) {
          outboxPayload.receiverAuthUserId = merchantOwnerId;
        }
        if (payment.destinationOwnerType === 'MERCHANT' && payment.merchantBusinessName && !outboxPayload.note) {
          outboxPayload.note = `Thanh toán tại ${payment.merchantBusinessName}`;
        }
        await tx.outboxEvent.create({
          data: {
            id: randomUUID(),
            aggregateId: id,
            eventType: 'PAYMENT_SUCCESS',
            topic: payment.callbackTopic,
            payload: outboxPayload,
            status: OutboxEventStatus.PENDING,
          }
        });

        return updated;
      });
      triggerOutboxDrain();
      return completed;
    } catch (captureError: any) {
      console.error(`Confirm payment capture error for ${id}:`, captureError);

      // Nếu capture lỗi dứt khoát (Deterministic, e.g. 4xx từ wallet):
      // -> FAILED, release hold, hoàn usage, ghi sự kiện outbox PAYMENT_FAILED
      // Tuyệt đối không gọi credit (compensate) tạo tiền từ hư không (P0-4)!
      // Ánh xạ HOLD_EXPIRED hoặc HOLD_NOT_CAPTURABLE -> EXPIRED (410 PAYMENT_EXPIRED)
      const isHoldExpired =
        captureError.code === 'HOLD_EXPIRED' ||
        captureError.code === 'HOLD_NOT_CAPTURABLE' ||
        captureError.message?.includes('HOLD_EXPIRED') ||
        captureError.message?.includes('HOLD_NOT_CAPTURABLE') ||
        captureError.message?.includes('Hold has expired') ||
        captureError.message?.includes('Hold has already been released');

      // Hold nếu hết hạn thì gọi mở hold tiền.
      if (isHoldExpired) {
        if (payment.holdId) {
          await this.walletClient.releaseHold(payment.userId, payment.holdId);
        }

        const expiredNote = captureError.message || 'Hold expired or not capturable';

        await prisma.$transaction(async (tx) => {
          const updated = await tx.payment.update({
            where: { id },
            data: {
              status: PaymentStatus.EXPIRED, // Chuyển đổi trạng thái thành hết hạn.
              failureReason: expiredNote,
              histories: {
                create: {
                  id: randomUUID(),
                  fromStatus: PaymentStatus.PROCESSING,
                  toStatus: PaymentStatus.EXPIRED,
                  note: expiredNote,
                }
              }
            }
          });

          // Phát sự kiện PAYMENT_EXPIRED  lên RabbitMQ.
          await tx.outboxEvent.create({
            data: {
              id: randomUUID(),
              aggregateId: id,
              eventType: 'PAYMENT_EXPIRED',
              topic: payment.callbackTopic,
              payload: JSON.parse(JSON.stringify(updated)),
              status: OutboxEventStatus.PENDING,
            }
          });
          if (payment.userVoucherId) {
            await releaseReservedVoucherInTx(tx, {
              userVoucherId: payment.userVoucherId,
              paymentId: payment.id,
            });
          }
        });

        triggerOutboxDrain();
        // Ném lỗi 410 phiên thanh toán hết hạn cho khách hàng.
        throw new DomainException(410, 'PAYMENT_EXPIRED', captureError.message || 'Giao dịch thanh toán đã hết hạn');
      }

      // Lỗi nghiệp vũ mã < 400 thì mở hold tiền.
      if (captureError.isDeterministic || (captureError instanceof DomainException && captureError.status < 500)) {
        if (payment.holdId) {
          // Gọi mở hold tiền
          await this.walletClient.releaseHold(payment.userId, payment.holdId);
        }

        const failureNote = captureError.message || 'Capture failed deterministically';

        await prisma.$transaction(async (tx) => {
          const updated = await tx.payment.update({
            where: { id },
            data: {
              status: PaymentStatus.FAILED, // Cập nhật trạng thái FAILED
              failureReason: failureNote,
              histories: {
                create: {
                  id: randomUUID(),
                  fromStatus: PaymentStatus.PROCESSING,
                  toStatus: PaymentStatus.FAILED,
                  note: failureNote,
                }
              }
            }
          });

          // Tạo sự kiện cho Outbox Event.
          await tx.outboxEvent.create({
            data: {
              id: randomUUID(),
              aggregateId: id,
              eventType: 'PAYMENT_FAILED',
              topic: payment.callbackTopic,
              payload: JSON.parse(JSON.stringify(updated)),
              status: OutboxEventStatus.PENDING,
            }
          });
          if (payment.userVoucherId) {
            await releaseReservedVoucherInTx(tx, {
              userVoucherId: payment.userVoucherId,
              paymentId: payment.id,
            });
          }
        });

        triggerOutboxDrain();
        throw new DomainException(400, 'PAYMENT_FAILED', captureError.message || 'Thanh toán thất bại');
      }

      // Không chắc kết quả (timeout, network error, 5xx):
      // Giữ PROCESSING và cho phép thử lại capture (vì capture theo referenceId là lũy đẳng).
      await prisma.paymentHistory.create({
        data: {
          id: randomUUID(),
          paymentId: id,
          fromStatus: PaymentStatus.PROCESSING,
          toStatus: PaymentStatus.PROCESSING,
          note: `Capture timed out or network error: ${captureError.message}. Kept PROCESSING for retry.`,
        }
      }).catch((e: any) => console.error('Failed to log history for indeterminate error:', e));

      throw new DomainException(504, 'GATEWAY_TIMEOUT', 'Giao dịch đang được xử lý hoặc kết nối tới ví bị gián đoạn. Vui lòng thử lại sau.');
    }
  }

  // Xác nhận hoàn tất trừ tiền dành cho các service nội bộ, yêu cầu kèm chìa khóa.
  async internalConfirm(id: string) {
    const payment = await prisma.payment.findUnique({ where: { id } });
    if (!payment) throw new DomainException(404, 'NOT_FOUND', 'Payment not found');
    // Cấm loại chuyển tiền P2P.
    // Chuyển tiền cá nhân bắt buộc người gửi , các service nội bộ không được tự ý chuyển tiền hộ.
    if (payment.type === PaymentType.WALLET_TRANSFER) {
      throw new DomainException(403, 'TRANSACTION_TOKEN_REQUIRED', 'Wallet transfers require user PIN authorization');
    }

    // Kiểm tra trạng thái đơn hàng.
    if (payment.status === PaymentStatus.SUCCESS) {
      throw new DomainException(409, 'PAYMENT_ALREADY_CONFIRMED', 'Payment has already been confirmed');
    }

    if (payment.status !== PaymentStatus.PENDING && payment.status !== PaymentStatus.PROCESSING) {
      throw new DomainException(409, 'CONFLICT', `Payment is in ${payment.status} status. Cannot confirm.`);
    }

    // Kiểm tra hạn giữ tiền (Hold TTL) đã hết hạn chưa.
    if (payment.status === PaymentStatus.PENDING && payment.holdExpiresAt && payment.holdExpiresAt.getTime() < Date.now()) {
      if (payment.holdId) {
        // Gọi API sang wallet trả tiền
        await this.walletClient.releaseHold(payment.userId, payment.holdId);
      }
      await prisma.$transaction(async tx => {
        // update trạng thái đơn hàng.
        const updated = await tx.payment.update({
          where: { id },
          data: {
            status: PaymentStatus.EXPIRED,
            histories: {
              create: {
                id: randomUUID(),
                fromStatus: payment.status,
                toStatus: PaymentStatus.EXPIRED,
                note: 'Hold expired during internal confirm',
              }
            }
          }
        });
        // tạo sư kiện báo đơn hàng hết hạn
        await tx.outboxEvent.create({
          data: {
            id: randomUUID(),
            aggregateId: id,
            eventType: 'PAYMENT_EXPIRED',
            topic: payment.callbackTopic,
            payload: JSON.parse(JSON.stringify(updated)),
            status: OutboxEventStatus.PENDING,
          }
        });
        if (payment.userVoucherId) {
          await releaseReservedVoucherInTx(tx, {
            userVoucherId: payment.userVoucherId,
            paymentId: payment.id,
          });
        }
      });
      triggerOutboxDrain();
      throw new DomainException(410, 'PAYMENT_EXPIRED', 'Hold has expired, please checkout again');
    }

    // Chuyển trạng thái PENDING sang PROCESSING trước khi gọi ví.
    if (payment.status === PaymentStatus.PENDING) {
      await prisma.payment.update({
        where: { id },
        data: {
          status: PaymentStatus.PROCESSING,
          histories: {
            create: {
              id: randomUUID(),
              fromStatus: PaymentStatus.PENDING,
              toStatus: PaymentStatus.PROCESSING,
              note: 'Internal payment status changed to PROCESSING before capture',
            }
          }
        }
      });
    }

    try {
      // Gọi API sang wallet service (kèm subsidyAmount nếu có voucher; nếu finalAmount = 0 -> gọi settlePromoOnly)
      const subsidyAmount = payment.discountAmount ? payment.discountAmount.toFixed(2) : '0.00';
      const hasSubsidy = payment.discountAmount !== null && payment.discountAmount.gt(0);

      if (payment.holdId) {
        await this.walletClient.captureHold(payment.userId, payment.holdId, hasSubsidy ? subsidyAmount : undefined);
      } else if (hasSubsidy) {
        await this.walletClient.settlePromoOnly({
          referenceId: payment.id,
          amount: subsidyAmount,
          destinationUserId: payment.destinationOwnerType === 'MERCHANT' ? payment.destinationUserId ?? undefined : undefined,
          destinationOwnerType: payment.destinationOwnerType === 'MERCHANT' ? 'MERCHANT' : 'SYSTEM',
          note: `Voucher 100% subsidy (${payment.voucherCode ?? payment.id})`,
        });
      }

      const completed = await prisma.$transaction(async (tx) => {
        // update trạng thái đơn hàng thành công.
        const updated = await tx.payment.update({
          where: { id },
          data: {
            status: PaymentStatus.SUCCESS,
            histories: {
              create: {
                id: randomUUID(),
                fromStatus: PaymentStatus.PROCESSING,
                toStatus: PaymentStatus.SUCCESS,
                note: payment.holdId ? 'Internal wallet capture successful' : 'Zero-amount internal payment confirmed via voucher',
              }
            }
          }
        });

        if (payment.userVoucherId) {
          await consumeReservedVoucherInTx(tx, {
            userVoucherId: payment.userVoucherId,
            paymentId: payment.id,
          });
        }

        let internalMerchantOwnerId: string | undefined;
        if (payment.destinationOwnerType === 'MERCHANT' && payment.destinationUserId) {
          try {
            const activeInfo = await this.merchantClient.checkMerchantActive(payment.destinationUserId);
            internalMerchantOwnerId = activeInfo.ownerId;
          } catch {
            // Non-fatal: still complete payment capture even if merchant lookup hiccups
          }
        }

        // tạo sự kiện đơn hàng thành công
        const internalOutboxPayload = JSON.parse(JSON.stringify(updated));
        if (internalMerchantOwnerId) {
          internalOutboxPayload.receiverAuthUserId = internalMerchantOwnerId;
        }
        if (payment.destinationOwnerType === 'MERCHANT' && payment.merchantBusinessName && !internalOutboxPayload.note) {
          internalOutboxPayload.note = `Thanh toán tại ${payment.merchantBusinessName}`;
        }
        await tx.outboxEvent.create({
          data: {
            id: randomUUID(),
            aggregateId: id,
            eventType: 'PAYMENT_SUCCESS',
            topic: payment.callbackTopic,
            payload: internalOutboxPayload,
            status: OutboxEventStatus.PENDING,
          }
        });

        return updated;
      });
      triggerOutboxDrain();
      return completed;
    } catch (captureError: any) {
      console.error(`Internal confirm payment capture error for ${id}:`, captureError);

      const isHoldExpired =
        captureError.code === 'HOLD_EXPIRED' ||
        captureError.code === 'HOLD_NOT_CAPTURABLE' ||
        captureError.message?.includes('HOLD_EXPIRED') ||
        captureError.message?.includes('HOLD_NOT_CAPTURABLE') ||
        captureError.message?.includes('Hold has expired') ||
        captureError.message?.includes('Hold has already been released');

      if (isHoldExpired) {
        // Trường hợp hết hạn thì nhả tiền ví.
        if (payment.holdId) {
          await this.walletClient.releaseHold(payment.userId, payment.holdId);
        }

        const expiredNote = captureError.message || 'Hold expired or not capturable';

        await prisma.$transaction(async (tx) => {
          const updated = await tx.payment.update({
            where: { id },
            data: {
              status: PaymentStatus.EXPIRED,
              failureReason: expiredNote,
              histories: {
                create: {
                  id: randomUUID(),
                  fromStatus: PaymentStatus.PROCESSING,
                  toStatus: PaymentStatus.EXPIRED,
                  note: expiredNote,
                }
              }
            }
          });

          await tx.outboxEvent.create({
            data: {
              id: randomUUID(),
              aggregateId: id,
              eventType: 'PAYMENT_EXPIRED',
              topic: payment.callbackTopic,
              payload: JSON.parse(JSON.stringify(updated)),
              status: OutboxEventStatus.PENDING,
            }
          });
          if (payment.userVoucherId) {
            await releaseReservedVoucherInTx(tx, {
              userVoucherId: payment.userVoucherId,
              paymentId: payment.id,
            });
          }
        });

        triggerOutboxDrain();
        // Lỗi 410 cho đơn hàng bị hết hạn.
        throw new DomainException(410, 'PAYMENT_EXPIRED', captureError.message || 'Giao dịch thanh toán đã hết hạn');
      }

      // Lỗi 4x chuyển FAILD.
      if (captureError.isDeterministic || (captureError instanceof DomainException && captureError.status < 500)) {
        if (payment.holdId) {
          await this.walletClient.releaseHold(payment.userId, payment.holdId);
        }

        const failureNote = captureError.message || 'Internal capture failed deterministically';

        await prisma.$transaction(async (tx) => {
          const updated = await tx.payment.update({
            where: { id },
            data: {
              status: PaymentStatus.FAILED,
              failureReason: failureNote,
              histories: {
                create: {
                  id: randomUUID(),
                  fromStatus: PaymentStatus.PROCESSING,
                  toStatus: PaymentStatus.FAILED,
                  note: failureNote,
                }
              }
            }
          });

          await tx.outboxEvent.create({
            data: {
              id: randomUUID(),
              aggregateId: id,
              eventType: 'PAYMENT_FAILED',
              topic: payment.callbackTopic,
              payload: JSON.parse(JSON.stringify(updated)),
              status: OutboxEventStatus.PENDING,
            }
          });
          if (payment.userVoucherId) {
            await releaseReservedVoucherInTx(tx, {
              userVoucherId: payment.userVoucherId,
              paymentId: payment.id,
            });
          }
        });

        triggerOutboxDrain();
        throw new DomainException(400, 'PAYMENT_FAILED', captureError.message || 'Thanh toán nội bộ thất bại');
      }

      // Trường hợp bị lỗi mạng cho phép thử lại (retry) an toàn.
      await prisma.paymentHistory.create({
        data: {
          id: randomUUID(),
          paymentId: id,
          fromStatus: PaymentStatus.PROCESSING,
          toStatus: PaymentStatus.PROCESSING,
          note: `Internal capture timed out or indeterminate network error: ${captureError.message}. Kept PROCESSING for retry.`,
        }
      }).catch((e: any) => console.error('Failed to log history for indeterminate internal error:', e));

      throw new DomainException(504, 'GATEWAY_TIMEOUT', 'Giao dịch đang được xử lý hoặc kết nối tới ví bị gián đoạn. Vui lòng thử lại sau.');
    }
  }

  async refund(id: string, requesterId?: string, requesterRole?: string) {
    const refunded = await prisma.$transaction(async (tx) => {
      const rows: any[] = await tx.$queryRaw`
        SELECT "id", "status", "amount", "userId", "holdId", "destinationUserId", "destinationOwnerType", "refundRequestedAt", "refundedAt"
        FROM "Payment"
        WHERE "id" = ${id}::uuid
        FOR UPDATE
      `;

      if (!rows || rows.length === 0) {
        throw new DomainException(404, 'NOT_FOUND', 'Payment not found');
      }
      const payment = rows[0];

      // K06: Chặn hoàn tiền cho giao dịch MERCHANT cho đến khi có thiết kế trích nguồn từ ví MERCHANT thay vì SETTLEMENT.
      if (payment.destinationOwnerType === 'MERCHANT') {
        throw new DomainException(
          409,
          'MERCHANT_REFUND_NOT_SUPPORTED',
          'Hoàn tiền cho giao dịch thanh toán Merchant chưa được hỗ trợ.'
        );
      }

      if (payment.status === PaymentStatus.REFUNDING || payment.status === PaymentStatus.REFUNDED) {
        const current = await tx.payment.findUnique({ where: { id } });
        return { ...current, replayed: true };
      }

      if (payment.status === PaymentStatus.REFUND_FAILED) {
        throw new DomainException(409, 'REFUND_ALREADY_FAILED', 'Payment refund has failed and cannot be re-initiated');
      }
      if (payment.status !== PaymentStatus.SUCCESS) {
        throw new DomainException(409, 'INVALID_PAYMENT_STATUS', `Payment is in ${payment.status} status. Cannot initiate refund.`);
      }

      const requestedAt = new Date();
      const referenceId = `refund_${id}`;
      const initiator = requesterId || (requesterRole === 'ADMIN' ? 'ADMIN' : 'INTERNAL');

      const updated = await tx.payment.update({
        where: { id },
        data: {
          status: PaymentStatus.REFUNDING,
          refundRequestedAt: requestedAt,
          histories: {
            create: {
              id: randomUUID(),
              fromStatus: PaymentStatus.SUCCESS,
              toStatus: PaymentStatus.REFUNDING,
              note: `Refund saga initiated by ${initiator}`,
            },
          },
        },
      });

      await tx.outboxEvent.create({
        data: {
          id: randomUUID(),
          aggregateId: id,
          eventType: 'payment.refund_requested',
          topic: 'payment.refund_requested',
          payload: {
            paymentId: id,
            referenceId,
            originalHoldId: payment.holdId ?? null,
            userId: payment.userId,
            destinationUserId: payment.destinationUserId ?? null,
            amount: new Prisma.Decimal(payment.amount).toFixed(2),
            requestedBy: initiator,
            requestedAt: requestedAt.toISOString(),
          },
          status: OutboxEventStatus.PENDING,
        },
      });

      return { ...updated, replayed: false };
    }, { maxWait: 10000, timeout: 25000 });
    triggerOutboxDrain();
    return refunded;
  }

  // Thêm yêu cầu api phải chính là người dùng gọi hoặc là tài khoản admin
  // Tránh hiện một người khác có mã paymentId có thể hủy.
  async cancel(id: string, requesterId: string, requesterRole?: string) {
    const payment = await prisma.payment.findUnique({ where: { id } });
    if (!payment) throw new DomainException(404, 'NOT_FOUND', 'Payment not found');
    
    // Kiểm tra loại này có phải là P2P (WALLET_TRANSFER không phải MERCHANT) không ?
    if (payment.type === PaymentType.WALLET_TRANSFER && payment.destinationOwnerType !== 'MERCHANT') {
      const result = await new P2pService(this.walletClient).cancel(id, requesterRole === 'ADMIN' ? undefined : requesterId);
      triggerOutboxDrain();
      return result;
    }

    // 1. Kiểm tra quyền sở hữu, chỉ admin hoặc chủ đơn hàng mới có quyền hủy
    if (requesterRole !== 'ADMIN' && payment.userId !== requesterId) {
      throw new DomainException(403, 'FORBIDDEN', 'Payment belongs to another user');
    }
    //2. Trạng thái giao dịch phải hợp lệ.
    if (payment.status !== PaymentStatus.PENDING) {
      throw new DomainException(409, 'CONFLICT', `Payment is in ${payment.status} status. Cannot cancel.`);
    }

    //3. Mở khóa tiền tạm giữ bên Wallet Service
    if (payment.holdId) {
      await this.walletClient.releaseHold(payment.userId, payment.holdId);
    }

    // Cập nhật có điều kiện PENDING -> CANCELLED, ghi lịch sử và nhả voucher (nếu có)
    return await prisma.$transaction(async (tx) => {
      const updateRes = await tx.payment.updateMany({
        where: { id, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.CANCELLED },
      });

      if (updateRes.count !== 1) {
        throw new DomainException(409, 'CONFLICT', 'Payment is no longer in PENDING status. Cannot cancel.');
      }

      await tx.paymentHistory.create({
        data: {
          id: randomUUID(),
          paymentId: id,
          fromStatus: PaymentStatus.PENDING,
          toStatus: PaymentStatus.CANCELLED,
          note:
            requesterRole === 'ADMIN' && payment.userId !== requesterId
              ? 'Admin cancelled and hold released'
              : 'User cancelled and hold released',
        },
      });

      if (payment.userVoucherId) {
        await releaseReservedVoucherInTx(tx, {
          userVoucherId: payment.userVoucherId,
          paymentId: payment.id,
        });
      }

      return await tx.payment.findUnique({ where: { id } });
    });
  }

  // Chỉ người dùng hoặc admin mới được quyền gọi
  async getById(id: string, requesterId: string, requesterRole?: string) {
    const payment = await prisma.payment.findUnique({
      where: { id },
      include: { histories: true }
    });
    if (!payment) throw new DomainException(404, 'NOT_FOUND', 'Payment not found');
    // Kiểm tra người dùng có phải là Admin hoặc chính user đó gọi không ?
    if (requesterRole !== 'ADMIN' && payment.userId !== requesterId) {
      throw new DomainException(403, 'FORBIDDEN', 'Payment belongs to another user');
    }
    return payment;
  }

  // Lấy danh sách các giao dịch thanh toán (có hỗ trợ lọc theo trạng thái và loại thanh toán)
  async list(userId?: string, type?: string, status?: string) {
    return await prisma.payment.findMany({
      where: {
        ...(userId && { userId }),
        ...(type && { type: type as PaymentType }),
        ...(status && { status: status as PaymentStatus }),
      },
      orderBy: { createdAt: 'desc' }
    });
  }

  // Luồng chuyển tiền p2p thông qua payment service để quản lý transaction
  // Luồng này sẽ tạo payment với status PENDING và hold số tiền tương ứng
  // Sau đó user sẽ confirm payment để hoàn tất transaction
  // Hoặc user có thể cancel payment để hoàn tác transaction
  // ** Luồng này dùng cho người dùng cuối user
  async p2pQuote(
    senderId: string,
    destinationUserId: string,
    amountStr: string,
    destinationOwnerType: 'USER' | 'MERCHANT' | 'SYSTEM' = 'USER'
  ) {
    if (destinationOwnerType === 'USER' && senderId === destinationUserId) {
      throw new DomainException(400, 'SELF_TRANSFER_NOT_ALLOWED', 'Không thể chuyển tiền cho chính mình');
    }

    const amountNum = Number(amountStr);
    if (isNaN(amountNum) || amountNum <= 0) {
      throw new DomainException(400, 'INVALID_AMOUNT', 'Số tiền không hợp lệ');
    }

    // 1. Kiểm tra ví người nhận có tồn tại không
    const destWallet = await this.walletClient.getBalance(destinationUserId, destinationOwnerType);
    if (!destWallet) {
      throw new DomainException(404, 'DESTINATION_WALLET_NOT_FOUND', 'Người nhận không tồn tại hoặc chưa kích hoạt ví');
    }
    if (destWallet.status && destWallet.status !== 'ACTIVE') {
      throw new DomainException(400, 'DESTINATION_WALLET_NOT_ACTIVE', 'Ví người nhận không ở trạng thái hoạt động');
    }

    // 2. Kiểm tra số dư khả dụng của người gửi
    const senderWallet = await this.walletClient.getBalance(senderId, 'USER');
    if (!senderWallet) {
      throw new DomainException(404, 'SENDER_WALLET_NOT_FOUND', 'Ví người gửi không tồn tại');
    }

    const availableBalance = Number(senderWallet.availableBalance ?? senderWallet.balance);
    if (availableBalance < amountNum) {
      throw new DomainException(400, 'INSUFFICIENT_FUNDS', 'Số dư khả dụng không đủ để thực hiện giao dịch');
    }

    // 3. TTL 60 giây
    const expiresAt = new Date(Date.now() + 60 * 1000).toISOString();

    return {
      destinationUserId,
      destinationOwnerType,
      amount: amountStr,
      fee: 0,
      expiresAt
    };
  }

  // Luồng chuyển tiền P2P checkout chuẩn hóa
  async p2pCheckout(dto: {
    senderId: string;
    destinationUserId: string;
    destinationOwnerType?: string;
    amount: string;
    idempotencyKey: string;
    note?: string;
  }) {
    // Kiểm tra tính hợp lệ của số tiền.
    const amountNum = Number(dto.amount);
    if (isNaN(amountNum) || amountNum <= 0) {
      throw new DomainException(400, 'INVALID_AMOUNT', 'Số tiền không hợp lệ');
    }

    return await this.checkout({
      userId: dto.senderId,
      amount: dto.amount,
      type: PaymentType.WALLET_TRANSFER,
      referenceId: dto.destinationUserId,
      destinationUserId: dto.destinationUserId,
      destinationOwnerType: dto.destinationOwnerType || 'USER',
      callbackTopic: 'payment.p2p.events',
      idempotencyKey: dto.idempotencyKey,
    });
  }
}
