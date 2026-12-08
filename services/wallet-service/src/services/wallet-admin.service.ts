import { LedgerDirection, OwnerType, PrismaClient, TransferType, WalletStatus } from "@prisma/client";
import { DomainException } from "../utils/domain.exception";
import { money } from "../utils/wallet.helpers";
import { LedgerService } from "./ledger.service";
import { AdjustDto } from "../dtos/wallet.dto";
import { drainOutbox } from "../jobs/outbox.scheduler";

const HttpStatus = { NOT_FOUND: 404 };
const prisma = new PrismaClient();

export class WalletAdminService {
  constructor(private readonly ledgerService: LedgerService) {}

  async adjust(userId: string, dto: AdjustDto, ownerType: OwnerType = OwnerType.USER) {
    // 1. Chuẩn hóa số tiền & xác định chiều CREDIT or DEBIT.
    //  - Nếu direction = DEBIT -> ví người dùng là source.
    //  - Nếu direction = CREDIT -> ví hệ thống là source.
    const amount = money(dto.amount);
    const userIsSource = dto.direction === LedgerDirection.DEBIT;

    // 2. Thực thi toàn bộ trong Database Transaction,
    const result = await prisma.$transaction(async (tx) => {
      // Đảm bảo ví vừa tồn tại và vừa được khóa.
      const userWallet = await this.ledgerService.findWalletTx(tx, userId, ownerType);
      // Tìm và khóa ví hệ thống.
      const systemWallet = await this.ledgerService.getSystemWalletTx(tx);

      //3. Thục hiện chuyển tiền và ghi bút toán kép (ledger).
      return await this.ledgerService.moveMoneyTxInternal(tx, {
        fromWallet: userIsSource ? userWallet : systemWallet,
        toWallet: userIsSource ? systemWallet : userWallet,
        amount,
        referenceId: dto.referenceId,
        transferType: TransferType.ADJUSTMENT,
        note: dto.reason,
        bypassLockedFrom: userIsSource,
      });
    });
    // 4. Bắn sự kiện.
    void drainOutbox().catch(error => {
      console.error("[Wallet Outbox] Post-commit drain failed", error instanceof Error ? error.message : "unknown error");
    });
    return result;
  }

  // Thực hiện chuyển trạng thái (status) dựa theo userId đã truyền vào:
  //  - Nếu LOCKED -> ACTIVE.
  //  - Nếu ACTIVE -> LOCKED 
  async setLock(userId: string, locked: boolean, ownerType: OwnerType = OwnerType.USER) {
    const status = locked ? WalletStatus.LOCKED : WalletStatus.ACTIVE;
    const wallet = await prisma.wallet.findFirst({ where: { userId, ownerType } });
    if (!wallet) throw new DomainException(HttpStatus.NOT_FOUND, "WALLET_NOT_FOUND", "Wallet was not found");

    return await prisma.wallet.update({
      where: { id: wallet.id },
      data: { status }
    });
  }
}
