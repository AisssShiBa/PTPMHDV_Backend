import { PrismaClient, VoucherDiscountType, VoucherStatus } from '@prisma/client';
import { prisma as defaultPrisma } from '../src/utils/prisma';

export interface SeedVoucherSpec {
  code: string;
  title: string;
  discountType: VoucherDiscountType;
  discountValue: string;
  maxDiscountAmount: string | null;
  minOrderAmount: string;
  applicableTypes: string[];
  totalQuota: number;
  perUserLimit: number;
  startAt: Date;
  endAt: Date;
  status: VoucherStatus;
}

export const DEFAULT_SEED_VOUCHERS: SeedVoucherSpec[] = [
  {
    code: 'CHAOBAN',
    title: 'Chào bạn mới - Giảm 10.000đ mọi dịch vụ',
    discountType: VoucherDiscountType.FIXED,
    discountValue: '10000',
    maxDiscountAmount: null,
    minOrderAmount: '20000',
    applicableTypes: [],
    totalQuota: 500,
    perUserLimit: 1,
    startAt: new Date('2026-01-01T00:00:00.000Z'),
    endAt: new Date('2027-12-31T23:59:59.000Z'),
    status: VoucherStatus.ACTIVE,
  },
  {
    code: 'QR10',
    title: 'Giảm 10% tối đa 20.000đ thanh toán QR cửa hàng',
    discountType: VoucherDiscountType.PERCENT,
    discountValue: '10',
    maxDiscountAmount: '20000',
    minOrderAmount: '50000',
    applicableTypes: ['MERCHANT_QR'],
    totalQuota: 300,
    perUserLimit: 2,
    startAt: new Date('2026-01-01T00:00:00.000Z'),
    endAt: new Date('2027-12-31T23:59:59.000Z'),
    status: VoucherStatus.ACTIVE,
  },
  {
    code: 'NAPTHE5K',
    title: 'Giảm 5.000đ nạp tiền điện thoại từ 50.000đ',
    discountType: VoucherDiscountType.FIXED,
    discountValue: '5000',
    maxDiscountAmount: null,
    minOrderAmount: '50000',
    applicableTypes: ['PHONE_TOPUP'],
    totalQuota: 200,
    perUserLimit: 2,
    startAt: new Date('2026-01-01T00:00:00.000Z'),
    endAt: new Date('2027-12-31T23:59:59.000Z'),
    status: VoucherStatus.ACTIVE,
  },
  {
    code: 'HOADON15K',
    title: 'Giảm 15.000đ thanh toán hóa đơn từ 100.000đ',
    discountType: VoucherDiscountType.FIXED,
    discountValue: '15000',
    maxDiscountAmount: null,
    minOrderAmount: '100000',
    applicableTypes: ['BILL_PAYMENT'],
    totalQuota: 200,
    perUserLimit: 1,
    startAt: new Date('2026-01-01T00:00:00.000Z'),
    endAt: new Date('2027-12-31T23:59:59.000Z'),
    status: VoucherStatus.ACTIVE,
  },
];

export async function seedDefaultVouchers(db: PrismaClient = defaultPrisma) {
  const results = [];
  for (const spec of DEFAULT_SEED_VOUCHERS) {
    const row = await db.voucher.upsert({
      where: { code: spec.code },
      update: {
        title: spec.title,
        discountType: spec.discountType,
        discountValue: spec.discountValue,
        maxDiscountAmount: spec.maxDiscountAmount,
        minOrderAmount: spec.minOrderAmount,
        applicableTypes: spec.applicableTypes,
        totalQuota: spec.totalQuota,
        perUserLimit: spec.perUserLimit,
        startAt: spec.startAt,
        endAt: spec.endAt,
        status: spec.status,
      },
      create: spec,
    });
    results.push(row);
  }
  return results;
}

if (require.main === module) {
  seedDefaultVouchers()
    .then((rows) => {
      console.log(`[seed:vouchers] Seeded ${rows.length} default vouchers: ${rows.map((r) => r.code).join(', ')}`);
      return defaultPrisma.$disconnect();
    })
    .catch(async (err) => {
      console.error('[seed:vouchers] Failed:', err);
      await defaultPrisma.$disconnect();
      process.exit(1);
    });
}
