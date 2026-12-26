import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  PaymentType,
  PrismaClient,
  UserVoucherStatus,
  VoucherDiscountType,
  VoucherStatus,
} from '@prisma/client';

const databaseUrl = process.env.VOUCHER_MIGRATION_TEST_DATABASE_URL;

test(
  'Voucher and UserVoucher schema constraints, defaults, FKs, and legacy Payment compatibility',
  {
    skip:
      !databaseUrl &&
      'Set VOUCHER_MIGRATION_TEST_DATABASE_URL to run against an isolated Payment PostgreSQL database',
  },
  async () => {
    const prisma = new PrismaClient({
      datasources: { db: { url: databaseUrl } },
    });

    const uniqueSuffix = randomUUID().slice(0, 8).toUpperCase();
    const voucherCode = `TESTVOUCHER_${uniqueSuffix}`;
    const userId = `user-test-${uniqueSuffix}`;
    const startAt = new Date('2026-12-01T00:00:00.000Z');
    const endAt = new Date('2027-01-31T23:59:59.000Z');

    try {
      // 1. Default values on Voucher
      const voucher = await prisma.voucher.create({
        data: {
          code: voucherCode,
          title: 'Giam 10K test migration',
          discountType: VoucherDiscountType.FIXED,
          discountValue: '10000',
          applicableTypes: ['MERCHANT_QR', 'PHONE_TOPUP'],
          totalQuota: 100,
          startAt,
          endAt,
        },
      });

      assert.equal(voucher.status, VoucherStatus.ACTIVE);
      assert.equal(voucher.usedCount, 0);
      assert.equal(voucher.perUserLimit, 1);
      assert.equal(voucher.minOrderAmount.toString(), '0');

      // 2. Unique constraint on Voucher.code
      await assert.rejects(
        () =>
          prisma.voucher.create({
            data: {
              code: voucherCode,
              title: 'Duplicate code should fail',
              discountType: VoucherDiscountType.FIXED,
              discountValue: '5000',
              applicableTypes: [],
              totalQuota: 10,
              startAt,
              endAt,
            },
          }),
        (err: any) => err?.code === 'P2002',
        'Duplicate Voucher.code must raise unique constraint violation (P2002)'
      );

      // 3. Default values on UserVoucher & valid FK UserVoucher.voucherId -> Voucher.id
      const userVoucher = await prisma.userVoucher.create({
        data: {
          userId,
          voucherId: voucher.id,
        },
      });
      assert.equal(userVoucher.status, UserVoucherStatus.CLAIMED);
      assert.equal(userVoucher.paymentId, null);
      assert.equal(userVoucher.usedAt, null);

      // 4. Foreign key violation: UserVoucher.voucherId -> non-existent Voucher.id
      await assert.rejects(
        () =>
          prisma.userVoucher.create({
            data: {
              userId,
              voucherId: randomUUID(),
            },
          }),
        (err: any) => err?.code === 'P2003',
        'Invalid UserVoucher.voucherId must raise foreign key violation (P2003)'
      );

      // 5. Legacy Payment insert (omitting all 4 voucher columns) succeeds with nulls
      const legacyPayment = await prisma.payment.create({
        data: {
          userId,
          amount: '50000',
          type: PaymentType.PHONE_TOPUP,
          referenceId: `ref-legacy-${uniqueSuffix}`,
          callbackTopic: 'finvault.events',
          idempotencyKey: `idem-legacy-${uniqueSuffix}`,
          requestHash: `hash-legacy-${uniqueSuffix}`,
          idempotencyExpiresAt: new Date(Date.now() + 86400000),
        },
      });

      const fetchedLegacy = await prisma.payment.findUniqueOrThrow({
        where: { id: legacyPayment.id },
      });
      assert.equal(fetchedLegacy.originalAmount, null);
      assert.equal(fetchedLegacy.discountAmount, null);
      assert.equal(fetchedLegacy.voucherCode, null);
      assert.equal(fetchedLegacy.userVoucherId, null);

      // 6. Foreign key violation: Payment.userVoucherId -> non-existent UserVoucher.id
      await assert.rejects(
        () =>
          prisma.payment.create({
            data: {
              userId,
              amount: '40000',
              originalAmount: '50000',
              discountAmount: '10000',
              voucherCode,
              userVoucherId: randomUUID(),
              type: PaymentType.PHONE_TOPUP,
              referenceId: `ref-bad-fk-${uniqueSuffix}`,
              callbackTopic: 'finvault.events',
              idempotencyKey: `idem-bad-fk-${uniqueSuffix}`,
              requestHash: `hash-bad-fk-${uniqueSuffix}`,
              idempotencyExpiresAt: new Date(Date.now() + 86400000),
            },
          }),
        (err: any) => err?.code === 'P2003',
        'Invalid Payment.userVoucherId must raise foreign key violation (P2003)'
      );

      // 7. Valid Payment with voucher columns & FK to UserVoucher
      const voucherPayment = await prisma.payment.create({
        data: {
          userId,
          amount: '40000',
          originalAmount: '50000',
          discountAmount: '10000',
          voucherCode,
          userVoucherId: userVoucher.id,
          type: PaymentType.PHONE_TOPUP,
          referenceId: `ref-voucher-${uniqueSuffix}`,
          callbackTopic: 'finvault.events',
          idempotencyKey: `idem-voucher-${uniqueSuffix}`,
          requestHash: `hash-voucher-${uniqueSuffix}`,
          idempotencyExpiresAt: new Date(Date.now() + 86400000),
        },
        include: { userVoucher: true },
      });

      assert.equal(voucherPayment.originalAmount?.toString(), '50000');
      assert.equal(voucherPayment.discountAmount?.toString(), '10000');
      assert.equal(voucherPayment.voucherCode, voucherCode);
      assert.equal(voucherPayment.userVoucherId, userVoucher.id);
      assert.equal(voucherPayment.userVoucher?.voucherId, voucher.id);
    } finally {
      await prisma.$disconnect();
    }
  }
);
