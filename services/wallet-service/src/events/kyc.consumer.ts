import { OwnerType, Prisma, PrismaClient } from '@prisma/client';
import { createConsumer, type EventConsumer, type InboxAdapter, type InboxResult } from 'finvault-events';
const prisma = new PrismaClient();
let consumer: EventConsumer | undefined;
let retry: NodeJS.Timeout | undefined;
let stopped = false;

// Bộ lắng nghe sự kiện RabbitMQ Consumer của wallet-service, có nhiệm vụ tự động khởi tạo
// ví và động bộ cấp độ KYC từ các service khác (auth-service, user-service, merchant-service)
// một cách an toàn, chống trùng lặp.

export function walletInbox(database = prisma): InboxAdapter {
  return {
    async runOnce<T>(args: { eventId: string; payloadHash: string }, handler: (tx: unknown) => Promise<T>): Promise<InboxResult<T>> {
      return database.$transaction(async tx => {
        const inserted = await tx.$executeRaw`INSERT INTO "WalletInbox" ("eventId", "payloadHash")
          VALUES (${args.eventId}, ${args.payloadHash}) ON CONFLICT ("eventId") DO NOTHING`;
        if (!inserted) {
          const previous = await tx.walletInbox.findUniqueOrThrow({ where: { eventId: args.eventId } });
          return previous.payloadHash === args.payloadHash ? { status: 'duplicate' } : { status: 'conflict' };
        }
        return { status: 'processed', result: await handler(tx) };
      });
    }
  };
}

// Khởi tạo, cấu hình và chạy RabbitMQ consumer cho wallet-service khi server khởi động.
export async function startKycConsumer(): Promise<void> {
  if (stopped) return;
  const url = process.env.RABBITMQ_URL;
  if (!url) throw new Error('RABBITMQ_URL is required for Wallet provisioning');
  consumer = createConsumer({ url, queue: 'wallet-service.kyc-updated',
    exchange: process.env.EVENT_EXCHANGE || 'finvault.events',
    bindings: ['user.registered', 'user.kyc_updated', 'merchant.status_updated'],
    // Đăng ký 3 route (bindings) tương ứng với 3 handler nghiệp vụ.
    inbox: walletInbox(), handlers: {
      // do auth-service bắn ra khi user đăng ký.
      // Tự động tạo ví cá nhân cho authUserId.
      'user.registered': async (event, context) => {
        const tx = context.tx as Prisma.TransactionClient;
        const data = event.data as { authUserId: string };
        await tx.wallet.upsert({ where: { userId_ownerType: { userId: data.authUserId, ownerType: OwnerType.USER } },
          create: { userId: data.authUserId, ownerType: OwnerType.USER }, update: {} });
      },
      // do user-service bắn ra khi duyệt / đổi hạng KYC 
      // Cập nhật kycTier cho ví của user
      'user.kyc_updated': async (event, context) => {
        const tx = context.tx as Prisma.TransactionClient;
        const data = event.data as { authUserId: string; kycTier: number };
        await tx.wallet.upsert({ where: { userId_ownerType: { userId: data.authUserId, ownerType: OwnerType.USER } },
          create: { userId: data.authUserId, ownerType: OwnerType.USER, kycTier: data.kycTier },
          update: { kycTier: data.kycTier } });
      },
      // do merchant-service bắn ra khi admini duyệt đối tác.
      // Kiểm tra data.status = APPROVED -> tự động tạo ví doanh nghiệp / đối tác cho merchantId.
      'merchant.status_updated': async (event, context) => {
        const data = event.data as { merchantId: string; status: string };
        const tx = context.tx as Prisma.TransactionClient;
        if (data.status === 'APPROVED') await tx.wallet.upsert({
          where: { userId_ownerType: { userId: data.merchantId, ownerType: OwnerType.MERCHANT } },
          create: { userId: data.merchantId, ownerType: OwnerType.MERCHANT }, update: {} });
      }
    } });
  try { await consumer.start(); }
  catch {
    await consumer.stop().catch(() => {});
    if (!stopped) retry = setTimeout(() => void startKycConsumer(), 2000);
  }
}

// Dùng consumer một cách an toàn.  
export async function stopKycConsumer() {
  stopped = true; // Đặt cờ dùng true để ngăn cơ chế retry tự động kết nối lại.
  clearTimeout(retry); // HỦy bộ đếm hẹn giờ thử lại sau 2s.
  await consumer?.stop(); // Ngừng nhận message từ RabbitMQ.
  await prisma.$disconnect();
}
