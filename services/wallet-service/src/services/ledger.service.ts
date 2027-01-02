import { LedgerDirection, OwnerType, Prisma, PrismaClient, SystemWalletCode, TransferType, Wallet } from "@prisma/client";
import { randomUUID } from "crypto";
import { DomainException } from "../utils/domain.exception";
import { TransferDto, CreditDto, DebitDto } from "../dtos/wallet.dto";
import { assertWalletActive, conflict, decimalToString, insufficientBalance, money } from "../utils/wallet.helpers";

import { LimitService } from "./limit.service";
import { drainOutbox } from "../jobs/outbox.scheduler";
import { isPeerWalletPayment } from "../jobs/wallet-event-routing";

const HttpStatus = { NOT_FOUND: 404, BAD_REQUEST: 400, INTERNAL_SERVER_ERROR: 500 };
const prisma = new PrismaClient();

export class LedgerService {
  constructor(private readonly limitService: LimitService = new LimitService()) {}

  getSystemWalletCode(transferType: TransferType): SystemWalletCode {
    switch (transferType) {
      case TransferType.TOPUP:
        return SystemWalletCode.CLEARING_TOPUP;
      case TransferType.PAYMENT:
      case TransferType.REFUND:
      case TransferType.ADJUSTMENT:
      default:
        return SystemWalletCode.SETTLEMENT;
    }
  }

  // Kiểm tra có tồn tại không
  // Dùng để tra cứu thông tin bên ngoài -> danh sách khóa chính id của ví trong bảng Wallet.
  async getWalletIds(
    tx: Prisma.TransactionClient, 
    specs: { userId?: string; ownerType: OwnerType; systemCode?: SystemWalletCode }[]
  ): Promise<number[]> {
    const ids: number[] = [];
    for (const spec of specs) {
      if (spec.systemCode) {
        const w = await tx.wallet.findUnique({ where: { systemCode: spec.systemCode }, select: { id: true } });
        if (!w) throw new DomainException(HttpStatus.INTERNAL_SERVER_ERROR, "SYSTEM_WALLET_NOT_FOUND", `System wallet ${spec.systemCode} missing`);
        ids.push(w.id);
      } else if (spec.userId) {
        const w = await tx.wallet.findFirst({ where: { userId: spec.userId, ownerType: spec.ownerType }, select: { id: true } });
        if (!w) throw new DomainException(HttpStatus.NOT_FOUND, "WALLET_NOT_FOUND", "Wallet was not found");
        ids.push(w.id);
      } else if (spec.ownerType === OwnerType.SYSTEM) {
        // Fallback default system wallet: SETTLEMENT
        const w = await tx.wallet.findUnique({ where: { systemCode: SystemWalletCode.SETTLEMENT }, select: { id: true } });
        if (!w) throw new DomainException(HttpStatus.INTERNAL_SERVER_ERROR, "SYSTEM_WALLET_NOT_FOUND", "System wallet SETTLEMENT missing");
        ids.push(w.id);
      }
    }
    return ids;
  }

  // Dùng để khóa cứng các dòng ví trong Database rồi đọc dữ liệu mới nhất của các ví đó ra trong phạm vi transaction hiện tại.
  async lockAndFetchWalletsTx(tx: Prisma.TransactionClient, ids: number[]): Promise<Record<number, Wallet>> {
    const sortedIds = [...new Set(ids)].sort((a, b) => a - b);
    if (sortedIds.length > 0) {
      await tx.$queryRaw`SELECT id FROM "Wallet" WHERE id IN (${Prisma.join(sortedIds)}) ORDER BY id FOR UPDATE`;
    }
    const wallets = await tx.wallet.findMany({ where: { id: { in: sortedIds } } });
    const map: Record<number, Wallet> = {};
    for (const w of wallets) map[w.id] = w;
    return map;
  }

  /* 
  Trung tâm xử lú nghiệp vụ chuyển tiền P2P giữa 2 người dùng ở tầng service:
    - Toàn vẹn số dư (ACID).
    - Chống Deadlock.
    - Kiểm soát hạn mức theo KYC.
    - Chống giao dịch trùng (Idempotency).
    - GHi sổ cái kép.
  */
  async transfer(dto: TransferDto) {
    const fromOwnerType = dto.fromOwnerType ?? OwnerType.USER;
    const toOwnerType = dto.toOwnerType ?? OwnerType.USER;
    // 1. Kiểm tra tính hợp lệ & Định dạng tiền.
    // Chặn chuyển cho chính cùng 1 ví.
    if (dto.fromUserId === dto.toUserId && fromOwnerType === toOwnerType) {
      throw new DomainException(HttpStatus.BAD_REQUEST, "SAME_WALLET_TRANSFER", "Wallets must differ");
    }
    const amount = money(dto.amount);

    // 2. Mở Database Transaction & Khóa ví chống Deadlock.
    const result = await prisma.$transaction(async (tx) => {
      const ids = await this.getWalletIds(tx, [
        { userId: dto.fromUserId, ownerType: fromOwnerType },
        { userId: dto.toUserId, ownerType: toOwnerType }
      ]);
      // Khó ví. 
      const wallets = await this.lockAndFetchWalletsTx(tx, ids);
      const from = wallets[ids[0]];
      const to = wallets[ids[1]];

      // 3. Kiểm tra trùng lặp (Idempotency Check).
      const replay = await tx.ledgerEntry.findUnique({
        where: { walletId_referenceId: { walletId: from.id, referenceId: dto.referenceId } }
      });

      // 4. Kiểm tra và giữ hạn mức ngày theo KYC (Daily Limit)
      if (!replay && from.ownerType === OwnerType.USER && from.userId) {
        await this.limitService.checkAndReserve(tx, from.userId, amount, from.kycTier ?? 0);
      }

      // 5. Thực hiện dịch chuyển dòng tiền. (Ghi số kép - Double-entry).
      return await this.moveMoneyTxInternal(tx, {
        fromWallet: from,
        toWallet: to,
        amount,
        referenceId: dto.referenceId,
        transferType: TransferType.P2P_TRANSFER,
        note: dto.note,
      });
    }, { maxWait: 15000, timeout: 25000 });
    // 6. Bắn sự kiện Outbox sau khi Commit thành công.
    void drainOutbox().catch(error => {
      console.error("[Wallet Outbox] Post-commit drain failed", error instanceof Error ? error.message : "unknown error");
    });
    return result;
  }

  // Chạy để cộng tiền.
  async credit(userId: string, dto: CreditDto, ownerType: OwnerType = OwnerType.USER) {
    // Chuẩn bị tham số.
    const transferType = dto.transferType ?? TransferType.TOPUP;
    const systemCode = dto.systemCode ?? this.getSystemWalletCode(transferType);
    const amount = money(dto.amount);
    
    // Chạy trọn vẹn trong một Database Transaction để đảm bảo nguyên tử. 
    const result = await prisma.$transaction(async (tx) => {
      const ids = await this.getWalletIds(tx, [
        { userId, ownerType },
        { ownerType: OwnerType.SYSTEM, systemCode }
      ]);
      const wallets = await this.lockAndFetchWalletsTx(tx, ids);
      const destination = wallets[ids[0]];
      const systemWallet = wallets[ids[1]];

      return await this.moveMoneyTxInternal(tx, {
        fromWallet: systemWallet,
        toWallet: destination,
        amount,
        referenceId: dto.referenceId,
        transferType,
        note: dto.note,
      });
    });
    // Đẩy sự kiện sau khi commit.
    void drainOutbox().catch(error => {
      console.error("[Wallet Outbox] Post-commit drain failed", error instanceof Error ? error.message : "unknown error");
    });
    return result;
  }

  // Chạy để trừ tiền.
  async debit(userId: string, dto: DebitDto, ownerType: OwnerType = OwnerType.USER) {
    // Chuẩn bị tham số.
    const transferType = dto.transferType ?? TransferType.PAYMENT;
    const systemCode = dto.systemCode ?? this.getSystemWalletCode(transferType);
    const amount = money(dto.amount);

    // Chạy trọn vẹn trong một Database Transaction để đảm bảo nguyên tử. 
    const result = await prisma.$transaction(async (tx) => {
      const ids = await this.getWalletIds(tx, [
        { userId, ownerType },
        { ownerType: OwnerType.SYSTEM, systemCode }
      ]);
      const wallets = await this.lockAndFetchWalletsTx(tx, ids);
      const source = wallets[ids[0]];
      const systemWallet = wallets[ids[1]];

      return await this.moveMoneyTxInternal(tx, {
        fromWallet: source,
        toWallet: systemWallet,
        amount,
        referenceId: dto.referenceId,
        transferType,
        note: dto.note,
      });
    });
    // Đẩy sự kiện sau khi commit.
    void drainOutbox().catch(error => {
      console.error("[Wallet Outbox] Post-commit drain failed", error instanceof Error ? error.message : "unknown error");
    });
    return result;
  }

  // Tìm và khóa (Lock) một Ví Hệ Thống (System Wallet) bên trong một Database Transaction.
  async getSystemWalletTx(tx: Prisma.TransactionClient, systemCode: SystemWalletCode = SystemWalletCode.SETTLEMENT): Promise<Wallet> {
    const ids = await this.getWalletIds(tx, [{ ownerType: OwnerType.SYSTEM, systemCode }]);
    const wallets = await this.lockAndFetchWalletsTx(tx, ids);
    return wallets[ids[0]];
  }

  // Tìm, khóa dòng và đọc ra một ví cụ thể trong phạm vi một Database Transaction.
  async findWalletTx(tx: Prisma.TransactionClient, userId: string, ownerType: OwnerType): Promise<Wallet> {
    const ids = await this.getWalletIds(tx, [{ userId, ownerType }]);
    const wallets = await this.lockAndFetchWalletsTx(tx, ids);
    return wallets[ids[0]];
  }

  // Thực hiện:
  //  - Thực hiện trừ/ cộng tiền thật giữa 2 ví.
  //  - Ghi vết kế toán bút toán kép (Double-Entry) để phục vụ đối soát, sao kê và kiểm toán sau này.
  async moveMoneyTxInternal(tx: Prisma.TransactionClient, input: {
    fromWallet: Wallet;
    toWallet: Wallet;
    amount: Prisma.Decimal;
    referenceId: string;
    transferType: TransferType;
    consumeHeldFrom?: boolean;
    bypassLockedFrom?: boolean;
    note?: string;
  }) {
    const { fromWallet, toWallet, amount } = input;

    // 1. Chống thực hiện lặp lại (Idempotency Check)
    const replay = await tx.ledgerEntry.findUnique({
      where: { walletId_referenceId: { walletId: fromWallet.id, referenceId: input.referenceId } }
    });

    if (replay) {
      if (
        replay.direction !== LedgerDirection.DEBIT ||
        replay.transferType !== input.transferType ||
        !replay.amount.equals(amount)
      ) {
        // Ném lỗi gian lận cùng key nhưng tiền hoặc loại giao dịch đổi.
        throw conflict("REFERENCE_ID_REUSED", "referenceId was used with a different operation");
      }

      const toWalletDb = await tx.wallet.findUnique({ where: { id: toWallet.id } });
      const fromWalletDb = await tx.wallet.findUnique({ where: { id: fromWallet.id } });

      return {
        sourceWallet: fromWalletDb!,
        destinationWallet: toWalletDb!,
        transactionId: replay.transactionId,
        replayed: true,
      };
    }

    // 2. Kiểm tra trạng thái hoạt động và đơn vị tiền tệ.
    assertWalletActive(fromWallet, input.bypassLockedFrom);
    assertWalletActive(toWallet, false);

    if (fromWallet.currency !== toWallet.currency) throw conflict("CURRENCY_MISMATCH", "Wallet currencies must match");

    // 3. Kiểm tra và khấu trừ số dư ví nguồn (trừ tiền hold, tiền đi ra khỏi ví thật).
    if (input.consumeHeldFrom) {
      if (fromWallet.heldBalance.lt(amount)) throw conflict("HOLD_BALANCE_INCONSISTENT", "Hold amount exceeds held balance");
      await tx.wallet.update({
        where: { id: fromWallet.id },
        data: { heldBalance: { decrement: amount } }
      });
    } else if (fromWallet.ownerType !== OwnerType.SYSTEM && fromWallet.balance.sub(fromWallet.heldBalance).lt(amount)) {
      throw insufficientBalance();
    }

    // 4. Cập nhật số dư 2 ví trong Database.
    const updatedSource = await tx.wallet.update({
      where: { id: fromWallet.id },
      data: { balance: { decrement: amount } }
    });

    const updatedDest = await tx.wallet.update({
      where: { id: toWallet.id },
      data: { balance: { increment: amount } }
    });

    const transactionId = randomUUID();

    // 5. Bút toán kép vào Sổ cái kế toán (Double-Entry Ledger).
    // 5.1 Ghi nợ (DEBIT) cho ví nguồn.
    await tx.ledgerEntry.create({
      data: {
        transactionId,
        walletId: fromWallet.id,
        direction: LedgerDirection.DEBIT, // Chiều trừ tiền.
        amount,
        balanceAfter: updatedSource.balance, // Số dư ví sau khi bị trừ.
        referenceId: input.referenceId,
        transferType: input.transferType,
        note: input.note,
      }
    });

    // 5.2 Ghi có (CREDIT) cho ví đích.
    await tx.ledgerEntry.create({
      data: {
        transactionId,
        walletId: toWallet.id,
        direction: LedgerDirection.CREDIT, // Chiều cộng tiền.
        amount,
        balanceAfter: updatedDest.balance, // Số dư ví sau khi được cộng.
        referenceId: input.referenceId,
        transferType: input.transferType,
        note: input.note,
      }
    });

    // 6. Ghi nhận sự kiện Outbox để bắn thông báo.
    if (fromWallet.ownerType === OwnerType.USER && fromWallet.userId) {
      await tx.walletOutboxEvent.create({
        data: {
          topic: 'wallet.balance_deducted', // Sự kiện trừ tiền
          payload: {
            userId: fromWallet.userId,
            amount: decimalToString(amount),
            balanceAfter: decimalToString(updatedSource.balance),
            transferType: input.transferType,
            isPeerTransfer: isPeerWalletPayment(input.transferType, fromWallet.ownerType, toWallet.ownerType),
            referenceId: input.referenceId,
            transactionId,
            note: input.note || '',
          }
        }
      });
    }

    if (toWallet.ownerType === OwnerType.USER && toWallet.userId) {
      await tx.walletOutboxEvent.create({
        data: {
          topic: 'wallet.balance_added', // Sự kiện cộng tiền
          payload: {
            userId: toWallet.userId,
            amount: decimalToString(amount),
            balanceAfter: decimalToString(updatedDest.balance),
            transferType: input.transferType,
            isPeerTransfer: isPeerWalletPayment(input.transferType, fromWallet.ownerType, toWallet.ownerType),
            referenceId: input.referenceId,
            transactionId,
            note: input.note || '',
          }
        }
      });
    }

    // 7. Trả kết quả hoàn tất.
    return {
      sourceWallet: updatedSource,
      destinationWallet: updatedDest,
      transactionId,
      replayed: false,
    };
  }

  /**
   * Bút toán kép 3 chân (3-leg) dành cho các giao dịch thanh toán có voucher trợ giá:
   * - Ghi Nợ (DEBIT) ví USER: trừ userAmount (đồng thời tiêu thụ heldBalance - phần tiền
   * đang giữ tạm - khi consumeHeldFrom = true).
   * - Ghi Nợ (DEBIT) ví hệ thống PROMO: trừ subsidyAmount (phần tiền sàn bù giá cho voucher).
   * - Ghi có (CREDIT) ví ĐÍCH (DEST): cộng đủ userAmount _ subsidyAmount.
   */
  async moveMoneyWithSubsidyTxInternal(tx: Prisma.TransactionClient, input: {
    fromWallet: Wallet;
    promoWallet: Wallet;
    toWallet: Wallet;
    userAmount: Prisma.Decimal;
    subsidyAmount: Prisma.Decimal;
    referenceId: string;
    transferType: TransferType;
    consumeHeldFrom?: boolean;
    note?: string;
  }) {
    // 1. Tính tổng số tiền hòa & kiểm tra Idempotency Replay
    const { fromWallet, promoWallet, toWallet, userAmount, subsidyAmount } = input;
    const totalAmount = userAmount.add(subsidyAmount);

    const replayUser = await tx.ledgerEntry.findUnique({
      where: { walletId_referenceId: { walletId: fromWallet.id, referenceId: input.referenceId } }
    });
    const replayPromo = await tx.ledgerEntry.findUnique({
      where: { walletId_referenceId: { walletId: promoWallet.id, referenceId: input.referenceId } }
    });

    if (replayUser || replayPromo) {
      if (
        !replayUser ||
        !replayPromo ||
        replayUser.direction !== LedgerDirection.DEBIT ||
        replayPromo.direction !== LedgerDirection.DEBIT ||
        replayUser.transferType !== input.transferType ||
        replayPromo.transferType !== input.transferType ||
        !replayUser.amount.equals(userAmount) ||
        !replayPromo.amount.equals(subsidyAmount)
      ) {
        throw conflict("REFERENCE_ID_REUSED", "referenceId was used with a different operation");
      }

      const [fromWalletDb, promoWalletDb, toWalletDb] = await Promise.all([
        tx.wallet.findUnique({ where: { id: fromWallet.id } }),
        tx.wallet.findUnique({ where: { id: promoWallet.id } }),
        tx.wallet.findUnique({ where: { id: toWallet.id } }),
      ]);

      return {
        sourceWallet: fromWalletDb!,
        promoWallet: promoWalletDb!,
        destinationWallet: toWalletDb!,
        transactionId: replayUser.transactionId,
        replayed: true,
      };
    }

    // 2. Kiểm tra trạng thái ví, tiền tệ, ngân sách
    assertWalletActive(fromWallet, false);
    assertWalletActive(promoWallet, false);
    assertWalletActive(toWallet, false);

    if (fromWallet.currency !== toWallet.currency || promoWallet.currency !== toWallet.currency) {
      throw conflict("CURRENCY_MISMATCH", "Wallet currencies must match");
    }

    if (process.env.PROMO_ENFORCE_BUDGET === 'true' && promoWallet.balance.lt(subsidyAmount)) {
      throw new DomainException(422, "PROMO_BUDGET_EXCEEDED", "Promo wallet does not have enough budget");
    }

    // 3. Kiểm tra & trừ heldBalance (nếu thanh toán từ lệnh Hold)
    // Kiểm tra cả số tiền đang hold, vì nếu balance 100 mà held 0 -> 80, nếu chỉ trừ balance 
    // thì held vẫn kẹt số dư người dùng 20 - 80 = - 60
    if (input.consumeHeldFrom) {
      if (fromWallet.heldBalance.lt(userAmount)) {
        throw conflict("HOLD_BALANCE_INCONSISTENT", "Hold amount exceeds held balance");
      }
      await tx.wallet.update({
        where: { id: fromWallet.id },
        data: { heldBalance: { decrement: userAmount } }
      });
    } else if (fromWallet.ownerType !== OwnerType.SYSTEM && fromWallet.balance.sub(fromWallet.heldBalance).lt(userAmount)) {
      throw insufficientBalance();
    }

    // 4. Cập nhật số dư của cả 3 ví.
    const updatedSource = await tx.wallet.update({
      where: { id: fromWallet.id },
      data: { balance: { decrement: userAmount } }
    });

    const updatedPromo = await tx.wallet.update({
      where: { id: promoWallet.id },
      data: { balance: { decrement: subsidyAmount } }
    });

    const updatedDest = await tx.wallet.update({
      where: { id: toWallet.id },
      data: { balance: { increment: totalAmount } }
    });

    // 5. Ghi 3 dòng bút toán vào LedgerEntry.
    const transactionId = randomUUID();

    await tx.ledgerEntry.create({
      data: {
        transactionId,
        walletId: fromWallet.id,
        direction: LedgerDirection.DEBIT,
        amount: userAmount,
        balanceAfter: updatedSource.balance,
        referenceId: input.referenceId,
        transferType: input.transferType,
        note: input.note,
      }
    });

    await tx.ledgerEntry.create({
      data: {
        transactionId,
        walletId: promoWallet.id,
        direction: LedgerDirection.DEBIT,
        amount: subsidyAmount,
        balanceAfter: updatedPromo.balance,
        referenceId: input.referenceId,
        transferType: input.transferType,
        note: input.note || `Voucher subsidy for ${input.referenceId}`,
      }
    });

    await tx.ledgerEntry.create({
      data: {
        transactionId,
        walletId: toWallet.id,
        direction: LedgerDirection.CREDIT,
        amount: totalAmount,
        balanceAfter: updatedDest.balance,
        referenceId: input.referenceId,
        transferType: input.transferType,
        note: input.note,
      }
    });

    // 6. Ghi Outbox Events thông báo biến động số dư.
    if (fromWallet.ownerType === OwnerType.USER && fromWallet.userId) {
      await tx.walletOutboxEvent.create({
        data: {
          topic: 'wallet.balance_deducted',
          payload: {
            userId: fromWallet.userId,
            amount: decimalToString(userAmount),
            balanceAfter: decimalToString(updatedSource.balance),
            transferType: input.transferType,
            isPeerTransfer: false,
            referenceId: input.referenceId,
            transactionId,
            note: input.note || '',
          }
        }
      });
    }

    if ((toWallet.ownerType === OwnerType.USER || toWallet.ownerType === OwnerType.MERCHANT) && toWallet.userId) {
      await tx.walletOutboxEvent.create({
        data: {
          topic: 'wallet.balance_added',
          payload: {
            userId: toWallet.userId,
            amount: decimalToString(totalAmount),
            balanceAfter: decimalToString(updatedDest.balance),
            transferType: input.transferType,
            isPeerTransfer: false,
            referenceId: input.referenceId,
            transactionId,
            note: input.note || '',
          }
        }
      });
    }

    // 7. Trả kết quả
    return {
      sourceWallet: updatedSource,
      promoWallet: updatedPromo,
      destinationWallet: updatedDest,
      transactionId,
      replayed: false,
    };
  }

  /**
   * Bút toán kép 3 chân đảo chiều (hoàn tiền) cho các giao dịch có trợ giá:
   * - Ghi Nợ (DEBIT) ví ĐÍCH (DEST): trừ lại userAmount + subsidyAmount.
   * - Ghi Có (CREDIT) ví USER: hoàn trả userAmount (đúng phần user đã trả).
   * - Ghi Có (CREDIT) ví hệ thống PROMO: hoàn trả subsidyAmount (đúng phần quỹ khuyến mãi đã bù)."
   */
  async reverseMoneyWithSubsidyTxInternal(tx: Prisma.TransactionClient, input: {
    fromWallet: Wallet;
    toWallet: Wallet;
    promoWallet: Wallet;
    userAmount: Prisma.Decimal;
    subsidyAmount: Prisma.Decimal;
    referenceId: string;
    note?: string;
  }) {
    // 1. Tính tổng tiền hoàn & kiểm tra Idempotency Replay
    const { fromWallet, toWallet, promoWallet, userAmount, subsidyAmount } = input;
    const totalAmount = userAmount.add(subsidyAmount);

    const replay = await tx.ledgerEntry.findUnique({
      where: { walletId_referenceId: { walletId: fromWallet.id, referenceId: input.referenceId } }
    });

    if (replay) {
      if (
        replay.direction !== LedgerDirection.DEBIT ||
        replay.transferType !== TransferType.REFUND ||
        !replay.amount.equals(totalAmount)
      ) {
        throw conflict("REFERENCE_ID_REUSED", "referenceId was used with a different operation");
      }

      const [fromWalletDb, toWalletDb, promoWalletDb] = await Promise.all([
        tx.wallet.findUnique({ where: { id: fromWallet.id } }),
        tx.wallet.findUnique({ where: { id: toWallet.id } }),
        tx.wallet.findUnique({ where: { id: promoWallet.id } }),
      ]);

      return {
        sourceWallet: fromWalletDb!,
        destinationWallet: toWalletDb!,
        promoWallet: promoWalletDb!,
        transactionId: replay.transactionId,
        replayed: true,
      };
    }

    //2. Kiểm tra trạng thái hoạt động & loại tiền tệ của 3 ví.
    assertWalletActive(fromWallet, false);
    assertWalletActive(toWallet, false);
    assertWalletActive(promoWallet, false);

    //3. Cập nhật số dư của 3 ví.
    if (fromWallet.currency !== toWallet.currency || promoWallet.currency !== toWallet.currency) {
      throw conflict("CURRENCY_MISMATCH", "Wallet currencies must match");
    }

    const updatedFrom = await tx.wallet.update({
      where: { id: fromWallet.id },
      data: { balance: { decrement: totalAmount } }
    });

    const updatedTo = await tx.wallet.update({
      where: { id: toWallet.id },
      data: { balance: { increment: userAmount } }
    });

    const updatedPromo = await tx.wallet.update({
      where: { id: promoWallet.id },
      data: { balance: { increment: subsidyAmount } }
    });

    // 4. Ghi 3 dòng bút toán vào sổ cái LedgerEntry.
    const transactionId = randomUUID();

    await tx.ledgerEntry.create({
      data: {
        transactionId,
        walletId: fromWallet.id,
        direction: LedgerDirection.DEBIT,
        amount: totalAmount,
        balanceAfter: updatedFrom.balance,
        referenceId: input.referenceId,
        transferType: TransferType.REFUND,
        note: input.note,
      }
    });

    await tx.ledgerEntry.create({
      data: {
        transactionId,
        walletId: toWallet.id,
        direction: LedgerDirection.CREDIT,
        amount: userAmount,
        balanceAfter: updatedTo.balance,
        referenceId: input.referenceId,
        transferType: TransferType.REFUND,
        note: input.note,
      }
    });

    await tx.ledgerEntry.create({
      data: {
        transactionId,
        walletId: promoWallet.id,
        direction: LedgerDirection.CREDIT,
        amount: subsidyAmount,
        balanceAfter: updatedPromo.balance,
        referenceId: input.referenceId,
        transferType: TransferType.REFUND,
        note: input.note || `Refund voucher subsidy for ${input.referenceId}`,
      }
    });

    // 5. Tạo sự kiện Outbox thôgn báo biến động số dư
    if (toWallet.ownerType === OwnerType.USER && toWallet.userId) {
      await tx.walletOutboxEvent.create({
        data: {
          topic: 'wallet.balance_added',
          payload: {
            userId: toWallet.userId,
            amount: decimalToString(userAmount),
            balanceAfter: decimalToString(updatedTo.balance),
            transferType: TransferType.REFUND,
            isPeerTransfer: false,
            referenceId: input.referenceId,
            transactionId,
            note: input.note || '',
          }
        }
      });
    }

    // 6. Trả kết quả.
    return {
      sourceWallet: updatedFrom,
      destinationWallet: updatedTo,
      promoWallet: updatedPromo,
      transactionId,
      replayed: false,
    };
  }

  // Tìm kiếm trên số cái (LedgerEntry) theo referenceId 
  async lookupByReferenceId(referenceId: string) {
    const entry = await prisma.ledgerEntry.findFirst({
      where: { referenceId },
      orderBy: { createdAt: 'desc' },
    });
    if (!entry) {
      return { exists: false };
    }
    return {
      exists: true,
      transactionId: entry.transactionId,
      referenceId: entry.referenceId,
      status: 'COMPLETED',
      amount: decimalToString(entry.amount),
      createdAt: entry.createdAt.toISOString(),
    };
  }
}
