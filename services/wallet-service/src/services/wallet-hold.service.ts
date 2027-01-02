import { HoldStatus, LedgerDirection, OwnerType, Prisma, PrismaClient, SystemWalletCode, TransferType } from "@prisma/client";
import { randomUUID } from "crypto";
import { DomainException } from "../utils/domain.exception";
import { assertWalletActive, conflict, decimalToString, insufficientBalance, money } from "../utils/wallet.helpers";
import { LedgerService } from "./ledger.service";
import { LimitService } from "./limit.service";
import { getVnDay } from "../utils/timezone.helper";
import { drainOutbox } from "../jobs/outbox.scheduler";

const HttpStatus = { NOT_FOUND: 404, BAD_REQUEST: 400, CONFLICT: 409, INTERNAL_SERVER_ERROR: 500 };
// A hold may be pushed forward while its owner is still settling the payment,
// but never indefinitely: past this lifetime the caller must capture or release.
const HOLD_MAX_LIFETIME_MS = Number(process.env.WALLET_HOLD_MAX_LIFETIME_MS || 24 * 60 * 60 * 1000);
// Where a hold with no explicit destination settles when captured.
const CAPTURE_SYSTEM_CODE = SystemWalletCode.SETTLEMENT;
const prisma = new PrismaClient();

export interface ReleaseExpiredHoldsOptions {
  batchSize?: number;
  instanceId?: string;
  now?: Date;
  walletId?: number;
}

export interface ReleaseExpiredHoldsResult {
  instanceId: string;
  scanned: number;
  released: number;
  skipped: number;
  errors: number;
  durationMs: number;
}

export class WalletHoldService {
  constructor(
    private readonly ledgerService: LedgerService,
    private readonly limitService: LimitService = new LimitService()
  ) { }

  // Xử lý nghiệp vụ cốt lõi dùng để phong tỏa tạm thời một khoản tiền trong ví một cách an toán
  // đồng thời (chống trừ lố số dư, chống trùng giao dịch và chống deadlock)
  async createHold(
    userId: string,
    amountValue: string,
    referenceId: string,
    expiresAtValue: string,
    ownerType: OwnerType = OwnerType.USER,
    destUserId?: string,
    destOwnerType: OwnerType = OwnerType.USER,
  ) {
    // Validate đầu vào trước khi mở Transaction.
    const amount = money(amountValue);
    const expiresAt = new Date(expiresAtValue);
    if (expiresAt.getTime() <= Date.now()) {
      throw new DomainException(HttpStatus.BAD_REQUEST, "INVALID_HOLD_EXPIRY", "expiresAt must be in the future");
    }

    return await prisma.$transaction(async (tx) => {
      // 1. Lock Wallets:
      const ids = await this.ledgerService.getWalletIds(tx, [
        { userId, ownerType }, ...(destUserId ? [{ userId: destUserId, ownerType: destOwnerType }] : [])
      ]);
      if (ids[0] === ids[1]) throw conflict('SAME_WALLET_TRANSFER', 'Wallets must differ');
      const wallets = await this.ledgerService.lockAndFetchWalletsTx(tx, ids); // khóa.
      const wallet = wallets[ids[0]], destWallet = destUserId ? wallets[ids[1]] : null;

      const existing = await tx.walletHold.findUnique({
        where: { sourceWalletId_referenceId: { sourceWalletId: wallet.id, referenceId } }
      });

      if (existing) {
        if (!existing.amount.equals(amount) || existing.destinationWalletId !== (destWallet?.id ?? null)) {
          throw conflict("REFERENCE_ID_REUSED", "referenceId was used with a different amount");
        }
        return { hold: existing, replayed: true };
      }

      assertWalletActive(wallet); // Kiểm tra ví không bị LOCKED.
      if (destWallet) {
        assertWalletActive(destWallet);
      }

      // 2. Kiểm tra hạn mức TRƯỚC KHI kiểm tra số dư (áp dụng cho USER wallet)
      let usageDay: string | null = null;
      if (wallet.ownerType === OwnerType.USER && wallet.userId) {
        const reserve = await this.limitService.checkAndReserve(
          tx,
          wallet.userId,
          amount,
          wallet.kycTier ?? 0
        );
        usageDay = reserve.usageDay;
      }

      // 3. Kiểm tra số dư khả dụng (sau khi checkAndReserve)
      if (wallet.balance.sub(wallet.heldBalance).lt(amount)) {
        throw insufficientBalance();
      }

      // 4. Cập nhật heldBalance và tạo WalletHold
      await tx.wallet.update({
        where: { id: wallet.id },
        data: { heldBalance: { increment: amount } }
      });

      const hold = await tx.walletHold.create({
        data: {
          sourceWalletId: wallet.id,
          destinationWalletId: destWallet ? destWallet.id : null,
          amount,
          referenceId,
          expiresAt,
          usageDay,
          status: HoldStatus.PENDING,
        }
      });

      return { hold, replayed: false };
    }, { maxWait: 15000, timeout: 25000 });
  }

  // Tịnh tiến thời hạn expiresAt về phía tương lai mà không đụng chạm đến tiền
  // bạc: số tiền đang giữ, phần hạn mức đã bảo lưu và trạng thái đều được giữ
  // nguyên. Một bên gọi (caller) đang xử lý quyết toán thanh toán với bên ngoài 
  // sẽ sử dụng cơ chế này để duy trì hiệu lực của lệnh giữ tiền (hold) trong lúc
  // chờ đợi kết quả mà họ chưa thể biết ngày được. Việc gia hạn mang tính đơn điệu
  // (chỉ được tăng thêm, không được giảm) và Chỉ áp dụng cho trạng thái PENDING, do
  // đó nó không bao giờ có hể hồi sinh một lệnh giữ tiền đã bị trừ (captured) hoặc 
  // đã được giải phóng (released).
  async extendHold(
    userId: string,
    referenceId: string,
    expiresAtValue: string,
    ownerType: OwnerType = OwnerType.USER,
  ) {
    // Kiểm tra các biến số đầu vào.
    const requested = new Date(expiresAtValue);
    if (Number.isNaN(requested.getTime())) {
      throw new DomainException(HttpStatus.BAD_REQUEST, "INVALID_HOLD_EXPIRY", "expiresAt must be a valid date");
    }
    if (requested.getTime() <= Date.now()) {
      throw new DomainException(HttpStatus.BAD_REQUEST, "INVALID_HOLD_EXPIRY", "expiresAt must be in the future");
    }

    return await prisma.$transaction(async (tx) => {
      // Cùng một thứ tự khóa dòng (Lock Order) giống như các hàm capture, release và tiến trình sweeper: dòng
      // của bảng wallet luôn được khóa trước, nhờ đó hai worker chạy song song sẽ không bao giờ có thể gây Deadlock
      // lẫn nhau thông qua bảng WalletHold.  
      const wallet = await this.ledgerService.findWalletTx(tx, userId, ownerType);
      const hold = await tx.walletHold.findUnique({
        where: { sourceWalletId_referenceId: { sourceWalletId: wallet.id, referenceId } }
      });

      if (!hold) throw new DomainException(HttpStatus.NOT_FOUND, "HOLD_NOT_FOUND", "Hold was not found");
      if (hold.status === HoldStatus.CAPTURED) {
        throw conflict("HOLD_ALREADY_CAPTURED", "Captured holds cannot be extended");
      }
      if (hold.status !== HoldStatus.PENDING) {
        throw conflict("HOLD_NOT_EXTENDABLE", "Only a pending hold can be extended");
      }

      // Một mốc thơi gian hết hạn ngắn hơn hoặc bằng thời hạn hiện tại là một request gửi lặp lại (replay), chứ không
      // phải là một yêu cầu thu ngắn thời gian giữ tiền (shrink the hold)
      if (requested.getTime() <= hold.expiresAt.getTime()) {
        return { hold, replayed: true, extended: false };
      }
      if (requested.getTime() > hold.createdAt.getTime() + HOLD_MAX_LIFETIME_MS) {
        throw new DomainException(HttpStatus.BAD_REQUEST, "HOLD_LIFETIME_EXCEEDED",
          `A hold may not stay open longer than ${HOLD_MAX_LIFETIME_MS}ms`);
      }

      // Cập nhật có điều kiện (Conditional Update) bắt buộc trạng thái phải là PENDING và mốc thời gian hết hạn trong 
      // Database vẫn phải ngắn hơn mốc thời gian mới, nhờ đó một tiến trình hủy/ hết hạn đang chạy song song hoặc một 
      // request gia hạn cạnh tranh khác sẽ không bị ghi đè lên.
      const updated = await tx.walletHold.updateMany({
        where: { id: hold.id, status: HoldStatus.PENDING, expiresAt: { lt: requested } },
        data: { expiresAt: requested }
      });
      if (updated.count !== 1) {
        throw conflict("HOLD_NOT_EXTENDABLE", "Hold is no longer pending");
      }

      const extended = await tx.walletHold.findUnique({ where: { id: hold.id } });
      return { hold: extended!, replayed: false, extended: true };
    }, { maxWait: 15000, timeout: 25000 });
  }

  async captureHold(
    userId: string,
    referenceId: string,
    ownerType: OwnerType = OwnerType.USER,
    subsidyAmountInput = '0',
  ) {
    const subsidy = new Prisma.Decimal(subsidyAmountInput || '0');
    if (!subsidy.isFinite() || subsidy.lt(0) || subsidy.decimalPlaces() > 2) {
      throw new DomainException(HttpStatus.BAD_REQUEST, 'INVALID_AMOUNT', 'subsidyAmount must be non-negative and have at most 2 decimal places');
    }

    // 1. Mở Transaction & Khóa tài khoản chống xung đột (Locking).
    const result = await prisma.$transaction(async (tx) => {
      const source = await tx.wallet.findUnique({ where: { userId_ownerType: { userId, ownerType } } });
      if (!source) throw new DomainException(404, 'WALLET_NOT_FOUND', 'Wallet not found');
      const candidate = await tx.walletHold.findUnique({ where: { sourceWalletId_referenceId: { sourceWalletId: source.id, referenceId } } });
      if (!candidate) throw new DomainException(404, 'HOLD_NOT_FOUND', 'Hold not found');
      const ids = [source.id];
      if (candidate.destinationWalletId) ids.push(candidate.destinationWalletId);
      else {
        const system = await tx.wallet.findUniqueOrThrow({ where: { systemCode: CAPTURE_SYSTEM_CODE } });
        ids.push(system.id);
      }

      let promoWalletId: number | null = null;
      // Nếu có giảm giá thì khóa thêm ví PROMO
      if (subsidy.gt(0) || candidate.subsidyAmount.gt(0)) {
        const promoWallet = await tx.wallet.findUnique({ where: { systemCode: SystemWalletCode.PROMO } });
        if (!promoWallet) {
          throw new DomainException(HttpStatus.INTERNAL_SERVER_ERROR, 'SYSTEM_WALLET_NOT_FOUND', 'System wallet PROMO missing');
        }
        promoWalletId = promoWallet.id;
        ids.push(promoWallet.id);
      }

      const wallets = await this.ledgerService.lockAndFetchWalletsTx(tx, ids); // Khóa ví.
      const wallet = wallets[source.id];
      const hold = await tx.walletHold.findUnique({
        where: { sourceWalletId_referenceId: { sourceWalletId: wallet.id, referenceId } }
      });

      // 2. Kiểm tra các trạng thái kết thức (Idempotency & replay).
      if (!hold) throw new DomainException(HttpStatus.NOT_FOUND, "HOLD_NOT_FOUND", "Hold was not found");

      if (hold.status === HoldStatus.CAPTURED) {
        if (!hold.subsidyAmount.equals(subsidy)) {
          throw conflict("REFERENCE_ID_REUSED", "referenceId was used with a different subsidyAmount");
        }
        return { expired: false as const, balance: wallet.balance, transactionId: hold.transactionId, replayed: true };
      }

      if (hold.status === HoldStatus.EXPIRED) {
        throw conflict("HOLD_EXPIRED", "Hold has expired and was released");
      }

      if (hold.status === HoldStatus.RELEASED) {
        throw conflict("HOLD_NOT_CAPTURABLE", "Hold has already been released");
      }

      // 3. Tự động xử lý hết hạn tại chỗ (Inline Expiry & Refund).
      // Xử lý Hold hết hạn inline
      if (hold.expiresAt.getTime() <= Date.now()) {
        const updated = await tx.walletHold.updateMany({
          where: { id: hold.id, status: HoldStatus.PENDING },
          data: { status: HoldStatus.EXPIRED }
        });

        if (updated.count === 1) {
          const currentHeld = wallet.heldBalance;
          if (currentHeld.lt(hold.amount)) {
            throw new DomainException(
              HttpStatus.BAD_REQUEST,
              'NEGATIVE_HELD_BALANCE',
              `heldBalance (${currentHeld.toString()}) would become negative if hold amount (${hold.amount.toString()}) is deducted`
            );
          }
          await tx.wallet.update({
            where: { id: wallet.id },
            data: { heldBalance: { decrement: hold.amount } }
          });

          // Hoàn hạn mức đúng row usageDay
          const usageDay = hold.usageDay || getVnDay(hold.createdAt);
          if (wallet.userId && wallet.ownerType === OwnerType.USER) {
            await this.limitService.refundUsage(tx, wallet.userId, hold.amount, usageDay);
          }
        }

        // Hãy hoàn tất việc giải phóng tiền đóng băng và hoàn lại hạn mức 
        // chi tiết trước. Nếu ném ra lỗi (throw error) ngay bên trong transaction
        // này thì sẽ làm rollback (hoàn tác) toàn bộ những thao tác đó, và
        // khiến cho lệnh giữ tiền này tiếp tục bị kẹt lại ở trạng thái PENDING.
        return { expired: true as const };
      }

      // 4. Thực hiện chuyển tiền số cái & cập nhật CAPTURED.
      let destWallet;
      if (hold.destinationWalletId) {
        destWallet = wallets[hold.destinationWalletId];
        if (!destWallet) throw new DomainException(HttpStatus.NOT_FOUND, "DESTINATION_NOT_FOUND", "Destination wallet not found");
      } else {
        const system = await tx.wallet.findUniqueOrThrow({ where: { systemCode: CAPTURE_SYSTEM_CODE } });
        destWallet = wallets[system.id];
      }

      const movement = subsidy.gt(0) && promoWalletId !== null
        ? await this.ledgerService.moveMoneyWithSubsidyTxInternal(tx, {
            fromWallet: wallet,
            promoWallet: wallets[promoWalletId],
            toWallet: destWallet,
            userAmount: hold.amount,
            subsidyAmount: subsidy,
            referenceId,
            transferType: TransferType.PAYMENT,
            consumeHeldFrom: true,
          })
        : await this.ledgerService.moveMoneyTxInternal(tx, {
            fromWallet: wallet,
            toWallet: destWallet,
            amount: hold.amount,
            referenceId,
            transferType: TransferType.PAYMENT,
            consumeHeldFrom: true,
          });

      await tx.walletHold.update({
        where: { id: hold.id },
        data: {
          status: HoldStatus.CAPTURED,
          transactionId: movement.transactionId,
          subsidyAmount: subsidy,
        }
      });

      return {
        expired: false as const,
        balance: movement.sourceWallet.balance,
        transactionId: movement.transactionId,
        replayed: movement.replayed,
      };
    }, { maxWait: 15000, timeout: 25000 });
    // 5. Xử lý sau khi hoàn tất Transaction (Outbox Drain).
    if (result.expired) throw conflict("HOLD_EXPIRED", "Hold has expired and was released");
    void drainOutbox().catch(error => {
      console.error('[Wallet Outbox] Post-commit drain failed', error instanceof Error ? error.message : 'unknown error');
    });
    return result;
  }

  // Chuyển đổi theo cơ chế SKIP LOCKED
  // Tránh tình trạng nhiều server chạy song song cùng nhảy vào quét tranh chấp
  async releaseHold(
    userId: string,
    referenceId: string,
    ownerType: OwnerType = OwnerType.USER,
  ) {
    return await prisma.$transaction(async (tx) => {
      const wallet = await this.ledgerService.findWalletTx(tx, userId, ownerType);
      //1. Khóa ví trước để đảm bảo thứ tự khóa nhất quán (Ví -> Hold)
      // Chống tranh chấp.
      await tx.$queryRaw`SELECT id FROM "Wallet" WHERE id = ${wallet.id} FOR UPDATE`;
      const hold = await tx.walletHold.findUnique({
        where: { sourceWalletId_referenceId: { sourceWalletId: wallet.id, referenceId } }
      });

      //2. Kiểm tra trạng thái Hold.
      if (!hold) throw new DomainException(HttpStatus.NOT_FOUND, "HOLD_NOT_FOUND", "Hold was not found");
      if (hold.status === HoldStatus.CAPTURED) throw conflict("HOLD_ALREADY_CAPTURED", "Captured holds cannot be released");
      if (hold.status === HoldStatus.RELEASED || hold.status === HoldStatus.EXPIRED) {
        return { hold, replayed: true };
      }

      //3. Cập nhật trạng thái nguyên tử 
      const status = hold.expiresAt.getTime() <= Date.now() ? HoldStatus.EXPIRED : HoldStatus.RELEASED;

      // Idempotent state transition: updateMany chỉ thành công khi status đang là PENDING
      const updated = await tx.walletHold.updateMany({
        where: { id: hold.id, status: HoldStatus.PENDING },
        data: { status }
      });

      //4. Giải phóng tiền và hoàn hạn mức chi tiêu.
      if (updated.count === 1) {
        const currentHeld = wallet.heldBalance;
        if (currentHeld.lt(hold.amount)) {
          throw new DomainException(
            HttpStatus.BAD_REQUEST,
            'NEGATIVE_HELD_BALANCE',
            `heldBalance (${currentHeld.toString()}) would become negative if hold amount (${hold.amount.toString()}) is deducted`
          );
        }
        await tx.wallet.update({
          where: { id: wallet.id },
          data: { heldBalance: { decrement: hold.amount } }
        });

        // Hoàn lại hạn mức đúng row usageDay
        const usageDay = hold.usageDay || getVnDay(hold.createdAt);
        if (wallet.userId && wallet.ownerType === OwnerType.USER) {
          await this.limitService.refundUsage(tx, wallet.userId, hold.amount, usageDay);
        }
      }

      const updatedHold = await tx.walletHold.findUnique({ where: { id: hold.id } });
      return { hold: updatedHold!, replayed: updated.count === 0 };
    });
  }

  async releaseExpiredHolds(
    optionsOrLimit?: number | ReleaseExpiredHoldsOptions
  ): Promise<ReleaseExpiredHoldsResult & { valueOf(): number }> {
    const startTime = Date.now();
    let batchSize = 100;
    let instanceId = process.env.INSTANCE_ID || process.env.HOSTNAME || randomUUID();
    let now = new Date();
    let walletId: number | undefined;

    if (typeof optionsOrLimit === 'number') {
      batchSize = optionsOrLimit;
    } else if (optionsOrLimit && typeof optionsOrLimit === 'object') {
      if (optionsOrLimit.batchSize !== undefined) batchSize = optionsOrLimit.batchSize;
      if (optionsOrLimit.instanceId !== undefined) instanceId = optionsOrLimit.instanceId;
      if (optionsOrLimit.now !== undefined) now = optionsOrLimit.now;
      if (optionsOrLimit.walletId !== undefined) walletId = optionsOrLimit.walletId;
    } else {
      const envBatch = process.env.WALLET_HOLD_EXPIRY_BATCH_SIZE;
      if (envBatch) {
        const parsed = parseInt(envBatch, 10);
        if (!isNaN(parsed) && parsed > 0) batchSize = parsed;
      }
    }

    const where: Prisma.WalletHoldWhereInput = {
      status: HoldStatus.PENDING,
      expiresAt: { lte: now }
    };
    if (walletId !== undefined) {
      where.sourceWalletId = walletId;
    }

    // 1. Quét danh sách ứng viên (candidate batch) không khóa theo thứ tự expiresAt ASC, id ASC
    const candidates = await prisma.walletHold.findMany({
      where,
      select: {
        id: true,
        sourceWalletId: true
      },
      orderBy: [
        { expiresAt: 'asc' },
        { id: 'asc' }
      ],
      take: batchSize
    });

    const scanned = candidates.length;
    let released = 0;
    let skipped = 0;
    let errors = 0;

    for (const candidate of candidates) {
      try {
        await prisma.$transaction(async (tx) => {
          // Khóa Ví trước để nhất quán thứ tự Ví -> Hold
          const walletRows = await tx.$queryRaw<Array<{
            id: number;
            heldBalance: Prisma.Decimal;
            userId: string | null;
            ownerType: OwnerType;
          }>>`
            SELECT id, "heldBalance", "userId", "ownerType"
            FROM "Wallet"
            WHERE id = ${candidate.sourceWalletId}
            FOR UPDATE
          `;

          if (!walletRows || walletRows.length === 0) {
            skipped++;
            return;
          }
          const wallet = walletRows[0];

          // Khóa Hold với SKIP LOCKED
          const holdRows = await tx.$queryRaw<Array<{
            id: string;
            amount: Prisma.Decimal;
            usageDay: string | null;
            createdAt: Date;
            status: HoldStatus;
            expiresAt: Date;
          }>>`
            SELECT id, amount, "usageDay", "createdAt", status, "expiresAt"
            FROM "WalletHold"
            WHERE id = ${candidate.id}::uuid
              AND status = ${HoldStatus.PENDING}::"HoldStatus"
              AND "expiresAt" <= ${now}
            FOR UPDATE SKIP LOCKED
          `;

          if (!holdRows || holdRows.length === 0) {
            // Đang bị instance khác khóa hoặc trạng thái đã đổi / chưa hết hạn
            skipped++;
            return;
          }

          const hold = holdRows[0];
          const holdAmount = new Prisma.Decimal(hold.amount);
          const currentHeld = new Prisma.Decimal(wallet.heldBalance);

          // Kiểm tra không để heldBalance âm - nếu sắp âm thì rollback transaction đó, không clamp im lặng
          if (currentHeld.lt(holdAmount)) {
            throw new DomainException(
              HttpStatus.BAD_REQUEST,
              'NEGATIVE_HELD_BALANCE',
              `heldBalance (${currentHeld.toString()}) would become negative if hold amount (${holdAmount.toString()}) is deducted`
            );
          }

          const usageDay = hold.usageDay || getVnDay(hold.createdAt);

          // Kiểm tra không để spentDay âm (nếu là USER wallet)
          if (wallet.userId && wallet.ownerType === OwnerType.USER) {
            const usageRows = await tx.$queryRaw<Array<{ spentDay: Prisma.Decimal }>>`
              SELECT "spentDay"
              FROM "UserDailyUsage"
              WHERE "userId" = ${wallet.userId} AND "day" = ${usageDay}
              FOR UPDATE
            `;
            if (usageRows && usageRows.length > 0) {
              const currentSpent = new Prisma.Decimal(usageRows[0].spentDay);
              if (currentSpent.lt(holdAmount)) {
                throw new DomainException(
                  HttpStatus.BAD_REQUEST,
                  'NEGATIVE_SPENT_DAY',
                  `spentDay (${currentSpent.toString()}) would become negative if hold amount (${holdAmount.toString()}) is refunded`
                );
              }
            }
          }

          // Cập nhật WalletHold PENDING -> EXPIRED có điều kiện
          const updated = await tx.walletHold.updateMany({
            where: { id: hold.id, status: HoldStatus.PENDING, expiresAt: { lt: new Date() } },
            data: { status: HoldStatus.EXPIRED }
          });

          if (updated.count !== 1) {
            skipped++;
            return;
          }

          // Trừ đúng amount của hold đó trên heldBalance
          await tx.wallet.update({
            where: { id: wallet.id },
            data: { heldBalance: { decrement: holdAmount } }
          });

          // Hoàn hạn mức đúng row usageDay (trừ trực tiếp không clamp GREATEST, kiểm tra không để âm)
          if (wallet.userId && wallet.ownerType === OwnerType.USER) {
            await this.limitService.refundUsage(tx, wallet.userId, holdAmount, usageDay);
          }

          released++;
        });
      } catch (e: any) {
        errors++;
        console.error(JSON.stringify({
          event: 'HOLD_RELEASE_ERROR',
          instanceId,
          holdId: candidate.id,
          walletId: candidate.sourceWalletId,
          code: e?.code || 'UNKNOWN_ERROR',
          message: e?.message || String(e)
        }));
      }
    }

    const durationMs = Date.now() - startTime;
    const summary = {
      instanceId,
      scanned,
      released,
      skipped,
      errors,
      durationMs,
      valueOf() { return this.released; }
    };

    console.log(JSON.stringify({
      instanceId,
      scanned,
      released,
      skipped,
      errors,
      durationMs
    }));

    return summary;
  }

  async refundCapture(
    userId: string,
    input: {
      referenceId: string;
      originalReferenceId: string;
      amount: string;
    },
    ownerType: OwnerType = OwnerType.USER,
  ) {
    const reqAmount = money(input.amount);

    const result = await prisma.$transaction(async (tx) => {
      // 1. Tìm ví nguồn (ví nhận lại tiền hoàn)
      const source = await tx.wallet.findUnique({
        where: { userId_ownerType: { userId, ownerType } },
      });
      if (!source) {
        throw new DomainException(HttpStatus.NOT_FOUND, 'WALLET_NOT_FOUND', 'Wallet not found');
      }

      // Kiểm tra xem referenceId này đã được sử dụng ở hold nào khác chưa
      const holdWithRef = await tx.walletHold.findFirst({
        where: { refundReferenceId: input.referenceId },
      });

      // 2. Tìm bút toán Hold/Capture gốc theo sourceWalletId và originalReferenceId
      const candidate = await tx.walletHold.findUnique({
        where: {
          sourceWalletId_referenceId: {
            sourceWalletId: source.id,
            referenceId: input.originalReferenceId,
          },
        },
      });

      if (!candidate || (candidate.status !== HoldStatus.CAPTURED && candidate.status !== HoldStatus.REFUNDED)) {
        throw new DomainException(HttpStatus.NOT_FOUND, 'CAPTURE_NOT_FOUND', 'Original capture not found');
      }

      if (holdWithRef && holdWithRef.id !== candidate.id) {
        throw conflict('REFERENCE_ID_REUSED', 'referenceId was used with a different operation');
      }

      // 3. Xác định ví đối ứng (ví bị trừ tiền hoàn):
      //    P2P: ví đích ban đầu (destinationWalletId)
      //    Non-P2P: ví hệ thống SETTLEMENT
      let destWalletId: number;
      if (candidate.destinationWalletId) {
        destWalletId = candidate.destinationWalletId;
      } else {
        const system = await tx.wallet.findUniqueOrThrow({
          where: { systemCode: SystemWalletCode.SETTLEMENT },
        });
        destWalletId = system.id;
      }

      // 4. Khóa các ví theo thứ tự nhất quán để tránh deadlock
      const ids = [source.id, destWalletId];
      let promoWalletId: number | null = null;
      // Có trợ giá thì khóa thêm ví PROMO
      if (candidate.subsidyAmount.gt(0)) {
        const promoWallet = await tx.wallet.findUnique({ where: { systemCode: SystemWalletCode.PROMO } });
        if (!promoWallet) {
          throw new DomainException(HttpStatus.INTERNAL_SERVER_ERROR, 'SYSTEM_WALLET_NOT_FOUND', 'System wallet PROMO missing');
        }
        promoWalletId = promoWallet.id;
        ids.push(promoWallet.id);
      }
      const wallets = await this.ledgerService.lockAndFetchWalletsTx(tx, ids);
      const lockedSource = wallets[source.id];
      const lockedFrom = wallets[destWalletId];

      // 5. Re-fetch hold sau khi có lock để chống race condition
      const hold = await tx.walletHold.findUnique({
        where: {
          sourceWalletId_referenceId: {
            sourceWalletId: source.id,
            referenceId: input.originalReferenceId,
          },
        },
      });

      if (!hold || (hold.status !== HoldStatus.CAPTURED && hold.status !== HoldStatus.REFUNDED)) {
        throw new DomainException(HttpStatus.NOT_FOUND, 'CAPTURE_NOT_FOUND', 'Original capture not found');
      }

      // 6. Lũy đẳng và Chống hoàn đôi
      if (hold.status === HoldStatus.REFUNDED) {
        if (hold.refundReferenceId === input.referenceId) {
          if (!hold.amount.equals(reqAmount)) {
            throw conflict('REFERENCE_ID_REUSED', 'referenceId was used with a different operation');
          }
          return {
            transactionId: hold.refundTransactionId || '',
            referenceId: input.referenceId,
            status: 'COMPLETED',
            amount: decimalToString(hold.amount),
            originalReferenceId: input.originalReferenceId,
            createdAt: new Date(),
            replayed: true,
          };
        } else {
          throw conflict('ALREADY_REFUNDED', 'Capture has already been refunded');
        }
      }

      // 7. Kiểm tra số tiền hoàn (chỉ hỗ trợ hoàn toàn phần)
      if (!hold.amount.equals(reqAmount)) {
        throw new DomainException(422, 'AMOUNT_MISMATCH', 'Refund amount does not match original capture amount', {
          capturedAmount: hold.amount.toString(),
          refundAmount: reqAmount.toString(),
        });
      }

      // 8. Kiểm tra số dư ví bị trừ (INSUFFICIENT_FUNDS)
      const totalRefundAmount = hold.amount.add(hold.subsidyAmount);
      const available = lockedFrom.balance.sub(lockedFrom.heldBalance);
      if (lockedFrom.ownerType !== OwnerType.SYSTEM && available.lt(totalRefundAmount)) {
        throw new DomainException(422, 'INSUFFICIENT_FUNDS', 'Insufficient available balance for refund', {
          available: decimalToString(available),
          required: decimalToString(totalRefundAmount),
          missing: decimalToString(totalRefundAmount.sub(available)),
        });
      }

      // 9. Thực hiện bút toán đảo chiều (2 chân hoặc 3 chân nếu có subsidyAmount)
      const movement = hold.subsidyAmount.gt(0) && promoWalletId !== null
        ? await this.ledgerService.reverseMoneyWithSubsidyTxInternal(tx, {
            fromWallet: lockedFrom,
            toWallet: lockedSource,
            promoWallet: wallets[promoWalletId],
            userAmount: hold.amount,
            subsidyAmount: hold.subsidyAmount,
            referenceId: input.referenceId,
            note: `Refund for ${input.originalReferenceId}`,
          })
        : await this.ledgerService.moveMoneyTxInternal(tx, {
            fromWallet: lockedFrom,
            toWallet: lockedSource,
            amount: reqAmount,
            referenceId: input.referenceId,
            transferType: TransferType.REFUND,
            note: `Refund for ${input.originalReferenceId}`,
          });

      // 10. Cập nhật trạng thái WalletHold thành REFUNDED
      await tx.walletHold.update({
        where: { id: hold.id },
        data: {
          status: HoldStatus.REFUNDED,
          refundReferenceId: input.referenceId,
          refundTransactionId: movement.transactionId,
        },
      });

      return {
        transactionId: movement.transactionId,
        referenceId: input.referenceId,
        status: 'COMPLETED',
        amount: decimalToString(reqAmount),
        originalReferenceId: input.originalReferenceId,
        createdAt: new Date(),
        replayed: movement.replayed,
      };
    }, { maxWait: 15000, timeout: 25000 });

    void drainOutbox().catch(error => {
      console.error('[Wallet Outbox] Post-commit drain failed', error instanceof Error ? error.message : 'unknown error');
    });

    return result;
  }

  /**
   * Hạch toán bù 100% từ ví SYSTEM/PROMO sang SETTLEMENT hoặc MERCHANT (khi finalAmount = 0).
   */
  async settlePromoOnly(input: {
    referenceId: string;
    amount: string;
    destinationUserId?: string;
    destinationOwnerType?: 'MERCHANT' | 'SYSTEM';
    note?: string;
  }) {
    const amount = money(input.amount);

    const result = await prisma.$transaction(async (tx) => {
      const promoWallet = await tx.wallet.findUnique({ where: { systemCode: SystemWalletCode.PROMO } });
      if (!promoWallet) {
        throw new DomainException(HttpStatus.INTERNAL_SERVER_ERROR, 'SYSTEM_WALLET_NOT_FOUND', 'System wallet PROMO missing');
      }

      let destWalletId: number;
      if (input.destinationUserId && input.destinationOwnerType === 'MERCHANT') {
        const merchantWallet = await tx.wallet.findFirst({
          where: { userId: input.destinationUserId, ownerType: OwnerType.MERCHANT },
          select: { id: true },
        });
        if (!merchantWallet) {
          throw new DomainException(HttpStatus.NOT_FOUND, 'DESTINATION_NOT_FOUND', 'Destination merchant wallet not found');
        }
        destWalletId = merchantWallet.id;
      } else {
        const settlementWallet = await tx.wallet.findUnique({
          where: { systemCode: CAPTURE_SYSTEM_CODE },
          select: { id: true },
        });
        if (!settlementWallet) {
          throw new DomainException(HttpStatus.INTERNAL_SERVER_ERROR, 'SYSTEM_WALLET_NOT_FOUND', 'System wallet SETTLEMENT missing');
        }
        destWalletId = settlementWallet.id;
      }

      const wallets = await this.ledgerService.lockAndFetchWalletsTx(tx, [promoWallet.id, destWalletId]);
      const lockedPromo = wallets[promoWallet.id];
      const lockedDest = wallets[destWalletId];

      if (process.env.PROMO_ENFORCE_BUDGET === 'true' && lockedPromo.balance.lt(amount)) {
        throw new DomainException(422, 'PROMO_BUDGET_EXCEEDED', 'Promo wallet does not have enough budget');
      }

      return await this.ledgerService.moveMoneyTxInternal(tx, {
        fromWallet: lockedPromo,
        toWallet: lockedDest,
        amount,
        referenceId: input.referenceId,
        transferType: TransferType.PAYMENT,
        note: input.note || `Voucher 100% subsidy for ${input.referenceId}`,
      });
    }, { maxWait: 15000, timeout: 25000 });

    void drainOutbox().catch(error => {
      console.error('[Wallet Outbox] Post-commit drain failed', error instanceof Error ? error.message : 'unknown error');
    });

    return result;
  }

  /**
   * Hoàn tiền cho giao dịch giảm 100% (từ SETTLEMENT/MERCHANT về lại SYSTEM/PROMO).
   */
  async refundPromoOnly(input: {
    referenceId: string;
    originalReferenceId: string;
    amount: string;
    destinationUserId?: string;
    destinationOwnerType?: 'MERCHANT' | 'SYSTEM';
    note?: string;
  }) {
    // 1. Chuẩn hóa số tiền & mở Transaction
    const amount = money(input.amount);

    const result = await prisma.$transaction(async (tx) => {
      // 2. Tìm ví hệ thống
      const promoWallet = await tx.wallet.findUnique({ where: { systemCode: SystemWalletCode.PROMO } });
      if (!promoWallet) {
        throw new DomainException(HttpStatus.INTERNAL_SERVER_ERROR, 'SYSTEM_WALLET_NOT_FOUND', 'System wallet PROMO missing');
      }

      // 3. Xác định nguồn bị thu hồi tiền
      let sourceWalletId: number;
      if (input.destinationUserId && input.destinationOwnerType === 'MERCHANT') {
        const merchantWallet = await tx.wallet.findFirst({
          where: { userId: input.destinationUserId, ownerType: OwnerType.MERCHANT },
          select: { id: true },
        });
        if (!merchantWallet) {
          throw new DomainException(HttpStatus.NOT_FOUND, 'DESTINATION_NOT_FOUND', 'Destination merchant wallet not found');
        }
        sourceWalletId = merchantWallet.id;
      } else {
        const settlementWallet = await tx.wallet.findUnique({
          where: { systemCode: CAPTURE_SYSTEM_CODE },
          select: { id: true },
        });
        if (!settlementWallet) {
          throw new DomainException(HttpStatus.INTERNAL_SERVER_ERROR, 'SYSTEM_WALLET_NOT_FOUND', 'System wallet SETTLEMENT missing');
        }
        sourceWalletId = settlementWallet.id;
      }

      // 4. Khóa cả 2 ví để chống race condition & deadlock
      const wallets = await this.ledgerService.lockAndFetchWalletsTx(tx, [sourceWalletId, promoWallet.id]);
      const lockedSource = wallets[sourceWalletId];
      const lockedPromo = wallets[promoWallet.id];

      // 5. Đối chiếu bút toán chi PROMO gốc.
      const originalEntry = await tx.ledgerEntry.findUnique({
        where: { walletId_referenceId: { walletId: lockedPromo.id, referenceId: input.originalReferenceId } },
      });
      if (!originalEntry || originalEntry.direction !== LedgerDirection.DEBIT || !originalEntry.amount.equals(amount)) {
        throw new DomainException(HttpStatus.NOT_FOUND, 'CAPTURE_NOT_FOUND', 'Original promo subsidy capture not found');
      }

      // 6. Chuyển tiền hoàn về ví PROMO
      return await this.ledgerService.moveMoneyTxInternal(tx, {
        fromWallet: lockedSource,
        toWallet: lockedPromo,
        amount,
        referenceId: input.referenceId,
        transferType: TransferType.REFUND,
        note: input.note || `Refund 100% promo subsidy for ${input.originalReferenceId}`,
      });
    }, { maxWait: 15000, timeout: 25000 });

    // 7. Đẩy sự kiện Outbox sau khi commit.
    void drainOutbox().catch(error => {
      console.error('[Wallet Outbox] Post-commit drain failed', error instanceof Error ? error.message : 'unknown error');
    });

    return result;
  }
}
