import { OwnerType, Prisma, PrismaClient, SystemWalletCode, WalletStatus, TransferType, LedgerDirection } from "@prisma/client";
import { DomainException } from "../utils/domain.exception";
import { CreateWalletDto, HistoryQueryDto, ListWalletsDto } from "../dtos/wallet.dto";
import { decimalToString } from "../utils/wallet.helpers";
import { decodeCursor, encodeCursor, KeysetCursor } from "../utils/cursor.helper";

const HttpStatus = { NOT_FOUND: 404, BAD_REQUEST: 400, INTERNAL_SERVER_ERROR: 500 };
const prisma = new PrismaClient();

export interface GetMeLedgerOptions {
  cursor?: string;
  limit?: number;
  startDate?: Date;
  endDate?: Date;
  type?: TransferType | 'WITHDRAW';
  direction?: LedgerDirection;
}

export class WalletService {
  constructor() {
    // System wallets are seeded via migration, no runtime creation
  }

  // Tạo ví mới cho một userId một cách an toàn:
  //    - Nếu ví đã tồn tại thì trả về ví cũ.
  //    - NẾu chưa có thì mới tạo ví mới.
  async createWallet(dto: CreateWalletDto) {
    const ownerType = dto.ownerType ?? OwnerType.USER;
    if (ownerType === OwnerType.SYSTEM) {
      throw new DomainException(HttpStatus.BAD_REQUEST, "INVALID_OWNER_TYPE", "SYSTEM wallets are managed by wallet-service only");
    }

    return await prisma.$transaction(async (tx) => {
      const existing = await tx.wallet.findUnique({
        where: { userId_ownerType: { userId: dto.userId, ownerType } }
      });
      if (existing) {
        return { wallet: existing, created: false };
      }

      const wallet = await tx.wallet.create({
        data: {
          userId: dto.userId,
          ownerType,
          currency: dto.currency ?? "VND",
          status: WalletStatus.ACTIVE,
        }
      });
      return { wallet, created: true };
    });
  }

  //Lấy số dư và trạng thái hiện tại của một ví theo userId 
  //  - Hỗ trợ tìm kiếm ví user/ merchant/System
  async getBalance(userId: string, ownerType: OwnerType = OwnerType.USER, systemCode?: SystemWalletCode) {
    let where: Prisma.WalletWhereInput;
    if (systemCode) {
      where = { systemCode };
    } else {
      where = { userId, ownerType };
    }

    const wallet = await prisma.wallet.findFirst({
      where
    });
    if (!wallet) throw new DomainException(HttpStatus.NOT_FOUND, "WALLET_NOT_FOUND", "Wallet was not found");
    return wallet;
  }

  // Dùng để lấy danh sách lịch sử giao dịhc (số cái LedgerEntry) của một ví theo tiêu chí:
  //  - Theo khoảng thời gian.
  //  - Phân trang theo số trang (page/limit).
  async getHistory(userId: string, query: HistoryQueryDto) {
    const ownerType = query.ownerType ?? OwnerType.USER;
    const wallet = await prisma.wallet.findFirst({ where: { userId, ownerType } });
    if (!wallet) throw new DomainException(HttpStatus.NOT_FOUND, "WALLET_NOT_FOUND", "Wallet was not found");

    const to = query.to ? new Date(query.to) : new Date();
    const from = query.from ? new Date(query.from) : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const [entries, total] = await Promise.all([
      prisma.ledgerEntry.findMany({
        where: {
          walletId: wallet.id,
          createdAt: { gte: from, lte: to }
        },
        orderBy: { id: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.ledgerEntry.count({
        where: {
          walletId: wallet.id,
          createdAt: { gte: from, lte: to }
        }
      })
    ]);

    const serializedEntries = entries.map(e => ({
      ...e,
      id: e.id.toString(),
    }));

    return { entries: serializedEntries, total, page, limit, from, to };
  }

  async listWallets(query: ListWalletsDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const where: any = {};
    // Tạo thêm điều kiện lọc:
    //  - Lọc theo userID.
    //  - Lọc theo loại chủ.
    //  - Lọc theo trạng thái lock hoặc unlock.
    if (query.userId) where.userId = query.userId;
    if (query.ownerType) where.ownerType = query.ownerType;
    if (query.status) where.status = query.status;

    const [wallets, total] = await Promise.all([
      prisma.wallet.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.wallet.count({ where })
    ]);

    return { wallets, total, page, limit };
  }

  async getMeLedger(userId: string, options: GetMeLedgerOptions) {
    // Tìm ví theo userId.
    const wallet = await prisma.wallet.findFirst({
      where: { userId, ownerType: OwnerType.USER },
    });
    if (!wallet) {
      throw new DomainException(HttpStatus.NOT_FOUND, "WALLET_NOT_FOUND", "Wallet was not found");
    }

    // Xử lý riêng type = "WITHDRAW"
    if (options.type === 'WITHDRAW') {
      return {
        items: [],
        nextCursor: null,
      };
    }

    // Giải mã con trỏ phân trang.
    let parsedCursor: KeysetCursor | undefined;
    if (options.cursor) {
      parsedCursor = decodeCursor(options.cursor);
    }

    const limit = options.limit ?? 20;

    const whereConditions: Prisma.LedgerEntryWhereInput[] = [
      { walletId: wallet.id }
    ];

    // Lọc theo hướng
    if (options.direction) {
      whereConditions.push({ direction: options.direction });
    }

    // Lọc theo loại hình giao dịch: ALL, TRANSFER, 2P2_TRANSFER, TOPUP, WITHDRAW, PAYMENT, REFUND, ADJUSTMENT.
    if (options.type) {
      whereConditions.push({ transferType: options.type });
    }

    // Lọc theo thời điểm bắt và kết thúc đầu 
    if (options.startDate || options.endDate) {
      const dateFilter: Prisma.DateTimeFilter = {};
      if (options.startDate) {
        dateFilter.gte = options.startDate;
      }
      if (options.endDate) {
        dateFilter.lte = options.endDate;
      }
      whereConditions.push({ createdAt: dateFilter });
    }

    if (parsedCursor) {
      whereConditions.push({
        OR: [
          { createdAt: { lt: parsedCursor.createdAt } },
          {
            AND: [
              { createdAt: parsedCursor.createdAt },
              { id: { lt: parsedCursor.id } },
            ],
          },
        ],
      });
    }

    const where: Prisma.LedgerEntryWhereInput = {
      AND: whereConditions,
    };

    // Kiểm tra xem phía sau có còn bảng ghi không.
    const entries = await prisma.ledgerEntry.findMany({
      where,
      orderBy: [
        { createdAt: 'desc' },
        { id: 'desc' },
      ],
      take: limit + 1,
    });

    const hasNextPage = entries.length > limit;
    const items = hasNextPage ? entries.slice(0, limit) : entries;
    const nextCursor = hasNextPage && items.length > 0
      ? encodeCursor(items[items.length - 1])
      : null;

    return {
      items: items.map((entry) => ({
        id: entry.id.toString(),
        transactionId: entry.transactionId,
        direction: entry.direction,
        amount: decimalToString(entry.amount),
        balanceAfter: decimalToString(entry.balanceAfter),
        referenceId: entry.referenceId,
        transferType: entry.transferType,
        note: entry.note,
        createdAt: entry.createdAt.toISOString(),
      })),
      nextCursor,
    };
  }

}
