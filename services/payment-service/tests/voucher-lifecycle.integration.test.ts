import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { DomainException } from '../src/utils/domain.exception';
import {
  PaymentStatus,
  PaymentType,
  UserVoucherStatus,
  VoucherDiscountType,
  VoucherStatus,
} from '../src/utils/enums';

const databaseUrl = process.env.VOUCHER_TEST_DATABASE_URL;

if (databaseUrl) {
  process.env.DATABASE_URL = databaseUrl;
  process.env.PAYMENT_DATABASE_URL = databaseUrl;
  process.env.INTERNAL_KEY = process.env.INTERNAL_KEY || 'synthetic-voucher-dot2-test-key';
}

const BUYER_A = '11111111-1111-4111-8111-111111111111';
const BUYER_B = '22222222-2222-4222-8222-222222222222';
const MERCHANT_ID = '33333333-3333-4333-8333-333333333333';
const MERCHANT_OWNER_ID = '44444444-4444-4444-8444-444444444444';
const OUTLET_ID = '55555555-5555-4555-8555-555555555555';
const FAKE_QR_TOKEN = 'djF8bWVyY2hhbnR8b3V0bGV0fENPREUxfDE3MDAwMDAwMDA.dot2TestSignature';

let prisma: any;
let VoucherService: any;
let consumeReservedVoucherInTx: any;
let releaseReservedVoucherInTx: any;
let MerchantPaymentService: any;
let PaymentService: any;
let sweepExpiredPayments: any;

function createMockMerchant(active = true) {
  return {
    resolveQr: async () => ({
      merchantId: MERCHANT_ID,
      outletId: OUTLET_ID,
      outletCode: 'SHOP01',
      businessName: 'FinVault Coffee',
      outletName: 'CN 1',
      active,
      ownerId: MERCHANT_OWNER_ID,
    }),
    checkMerchantActive: async () => ({ active }),
  } as any;
}

function createMockWallet(options?: {
  captureError?: Error;
  holdError?: Error;
  holdCalls?: Array<{ userId: string; amount: string; holdId: string }>;
  captureCalls?: Array<{ userId: string; holdId: string }>;
  releaseCalls?: Array<{ userId: string; holdId: string }>;
}) {
  const holdCalls = options?.holdCalls ?? [];
  const captureCalls = options?.captureCalls ?? [];
  const releaseCalls = options?.releaseCalls ?? [];

  return {
    createHold: async (userId: string, amount: string, holdId: string) => {
      holdCalls.push({ userId, amount, holdId });
      if (options?.holdError) throw options.holdError;
      return { ok: true };
    },
    captureHold: async (userId: string, holdId: string) => {
      captureCalls.push({ userId, holdId });
      if (options?.captureError) throw options.captureError;
      return { ok: true };
    },
    releaseHold: async (userId: string, holdId: string) => {
      releaseCalls.push({ userId, holdId });
      return { ok: true };
    },
    getBalance: async () => ({ status: 'ACTIVE', balance: '9999999', availableBalance: '9999999' }),
  } as any;
}

async function seedVoucher(overrides: Record<string, unknown> = {}) {
  const suffix = randomUUID().slice(0, 8).toUpperCase();
  return await prisma.voucher.create({
    data: {
      code: `V_${suffix}`,
      title: `Test Voucher ${suffix}`,
      discountType: VoucherDiscountType.FIXED,
      discountValue: '20000',
      maxDiscountAmount: null,
      minOrderAmount: '50000',
      applicableTypes: ['MERCHANT_QR', 'PHONE_TOPUP', 'BILL_PAYMENT'],
      totalQuota: 10,
      usedCount: 0,
      perUserLimit: 1,
      startAt: new Date(Date.now() - 60_000),
      endAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      status: VoucherStatus.ACTIVE,
      ...overrides,
    },
  });
}

const skipReason =
  !databaseUrl &&
  'Set VOUCHER_TEST_DATABASE_URL to run Voucher Dot 2 integration tests against an isolated PostgreSQL database';

before(async () => {
  if (!databaseUrl) return;
  const prismaMod = await import('../src/utils/prisma');
  prisma = prismaMod.prisma;
  const voucherMod = await import('../src/services/voucher.service');
  VoucherService = voucherMod.VoucherService;
  consumeReservedVoucherInTx = voucherMod.consumeReservedVoucherInTx;
  releaseReservedVoucherInTx = voucherMod.releaseReservedVoucherInTx;
  const merchantMod = await import('../src/services/merchant-payment.service');
  MerchantPaymentService = merchantMod.MerchantPaymentService;
  const paymentMod = await import('../src/services/payment.service');
  PaymentService = paymentMod.PaymentService;
  const expiryMod = await import('../src/jobs/payment-expiry.job');
  sweepExpiredPayments = expiryMod.sweepExpiredPayments;
});

after(async () => {
  if (prisma) {
    await prisma.$disconnect();
  }
});

test('BE-04: claim atomic, perUserLimit, parallel quota=1 race, and user isolation', { skip: skipReason }, async () => {
  const voucherSvc = new VoucherService(prisma);

  // 1. User A claims successfully, then hits perUserLimit -> 409 VOUCHER_ALREADY_CLAIMED
  const v1 = await seedVoucher({ totalQuota: 5, perUserLimit: 1 });
  const claimed = await voucherSvc.claimVoucher(BUYER_A, v1.code);
  assert.equal(claimed.status, UserVoucherStatus.CLAIMED);
  assert.equal(claimed.userId, BUYER_A);

  const available = await voucherSvc.listAvailableVouchers(BUYER_A, 'MERCHANT_QR');
  const foundInList = available.find((item: any) => item.code === v1.code);
  assert.ok(foundInList);
  assert.equal(foundInList.isClaimedByMe, true);
  assert.equal(foundInList.claimedCountByMe, 1);
  assert.equal(foundInList.remainingQuota, 5);

  await assert.rejects(
    () => voucherSvc.claimVoucher(BUYER_A, v1.code),
    (err: unknown) =>
      err instanceof DomainException && err.status === 409 && err.code === 'VOUCHER_ALREADY_CLAIMED'
  );

  // 2. User B previewing or checking out with User A's voucher (not claimed by B) -> 404 VOUCHER_NOT_FOUND
  await assert.rejects(
    () =>
      voucherSvc.previewVoucher(BUYER_B, {
        voucherCode: v1.code,
        paymentType: 'MERCHANT_QR',
        amount: '100000',
      }),
    (err: unknown) =>
      err instanceof DomainException && err.status === 404 && err.code === 'VOUCHER_NOT_FOUND'
  );

  const merchantSvc = new MerchantPaymentService(createMockWallet(), createMockMerchant());
  await assert.rejects(
    () =>
      merchantSvc.checkout({
        userId: BUYER_B,
        qrToken: FAKE_QR_TOKEN,
        amount: '100000',
        voucherCode: v1.code,
        idempotencyKey: `iso-${randomUUID()}`,
      }),
    (err: unknown) =>
      err instanceof DomainException && err.status === 404 && err.code === 'VOUCHER_NOT_FOUND'
  );

  // 3. Two parallel claims when totalQuota = 1 -> exactly 1 succeeds, 1 gets 409 VOUCHER_OUT_OF_QUOTA
  const vQuotaOne = await seedVoucher({ totalQuota: 1, perUserLimit: 1 });
  const results = await Promise.allSettled([
    voucherSvc.claimVoucher(BUYER_A, vQuotaOne.code),
    voucherSvc.claimVoucher(BUYER_B, vQuotaOne.code),
  ]);
  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
  assert.equal(fulfilled.length, 1, 'Exactly one parallel claim must succeed when totalQuota = 1');
  assert.equal(rejected.length, 1);
  assert.ok(rejected[0].reason instanceof DomainException);
  assert.equal(rejected[0].reason.status, 409);
  assert.equal(rejected[0].reason.code, 'VOUCHER_OUT_OF_QUOTA');
});

test('BE-06: parallel checkout race on same UserVoucher -> 1 RESERVED, 1 gets 409 VOUCHER_IN_USE', { skip: skipReason }, async () => {
  const voucherSvc = new VoucherService(prisma);
  const v = await seedVoucher({ discountValue: '20000', minOrderAmount: '50000' });
  await voucherSvc.claimVoucher(BUYER_A, v.code);

  const paymentSvc = new PaymentService(createMockWallet(), createMockMerchant());
  const results = await Promise.allSettled([
    paymentSvc.checkout({
      userId: BUYER_A,
      amount: '100000',
      type: PaymentType.PHONE_TOPUP,
      referenceId: 'topup-race-1',
      callbackTopic: 'finvault.events',
      idempotencyKey: `race-1-${randomUUID()}`,
      voucherCode: v.code,
    }),
    paymentSvc.checkout({
      userId: BUYER_A,
      amount: '100000',
      type: PaymentType.PHONE_TOPUP,
      referenceId: 'topup-race-2',
      callbackTopic: 'finvault.events',
      idempotencyKey: `race-2-${randomUUID()}`,
      voucherCode: v.code,
    }),
  ]);

  const fulfilled = results.filter((r) => r.status === 'fulfilled') as PromiseFulfilledResult<any>[];
  const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
  assert.equal(fulfilled.length, 1, 'Exactly one checkout must reserve the UserVoucher');
  assert.equal(rejected.length, 1);
  assert.ok(rejected[0].reason instanceof DomainException);
  assert.equal(rejected[0].reason.status, 409);
  assert.equal(rejected[0].reason.code, 'VOUCHER_IN_USE');

  const uv = await prisma.userVoucher.findUniqueOrThrow({
    where: { id: fulfilled[0].value.payment.userVoucherId },
  });
  assert.equal(uv.status, UserVoucherStatus.RESERVED);
  assert.equal(uv.paymentId, fulfilled[0].value.payment.id);
});

test('BE-06: Merchant QR holds finalAmount (80000, not 100000), idempotency detects voucherCode change, P2P blocked', { skip: skipReason }, async () => {
  const voucherSvc = new VoucherService(prisma);
  const v = await seedVoucher({ discountValue: '20000', minOrderAmount: '50000' });
  await voucherSvc.claimVoucher(BUYER_A, v.code);

  const holdCalls: Array<{ userId: string; amount: string; holdId: string }> = [];
  const merchantSvc = new MerchantPaymentService(
    createMockWallet({ holdCalls }),
    createMockMerchant()
  );

  const idemKey = `merchant-voucher-${randomUUID()}`;
  const res = await merchantSvc.checkout({
    userId: BUYER_A,
    qrToken: FAKE_QR_TOKEN,
    amount: '100000',
    voucherCode: v.code,
    idempotencyKey: idemKey,
  });

  assert.equal(res.replayed, false);
  assert.equal(res.payment.originalAmount, '100000');
  assert.equal(res.payment.discountAmount, '20000');
  assert.equal(res.payment.amount, '80000');
  assert.equal(res.payment.voucherCode, v.code);
  assert.equal(holdCalls.length, 1);
  assert.equal(holdCalls[0].amount, '80000', 'Wallet hold must be created for finalAmount (80000), NOT originalAmount (100000)');

  // Same Idempotency-Key with different (or omitted) voucherCode -> 422
  await assert.rejects(
    () =>
      merchantSvc.checkout({
        userId: BUYER_A,
        qrToken: FAKE_QR_TOKEN,
        amount: '100000',
        idempotencyKey: idemKey,
      }),
    (err: unknown) =>
      err instanceof DomainException &&
      err.status === 422 &&
      err.code === 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD'
  );

  // P2P WALLET_TRANSFER with voucherCode -> 400 VOUCHER_NOT_APPLICABLE
  const paymentSvc = new PaymentService(createMockWallet(), createMockMerchant());
  await assert.rejects(
    () =>
      paymentSvc.checkout({
        userId: BUYER_A,
        amount: '100000',
        type: PaymentType.WALLET_TRANSFER,
        destinationUserId: BUYER_B,
        destinationOwnerType: 'USER',
        callbackTopic: 'finvault.events',
        idempotencyKey: `p2p-block-${randomUUID()}`,
        voucherCode: v.code,
      }),
    (err: unknown) =>
      err instanceof DomainException && err.status === 400 && err.code === 'VOUCHER_NOT_APPLICABLE'
  );
});

test('BE-07: confirm consumes voucher once (+1 usedCount, even if paused after reserve), refund keeps USED & refunds finalAmount', { skip: skipReason }, async () => {
  const voucherSvc = new VoucherService(prisma);
  const v = await seedVoucher({ discountValue: '20000', minOrderAmount: '50000' });
  const claimed = await voucherSvc.claimVoucher(BUYER_A, v.code);

  const paymentSvc = new PaymentService(createMockWallet(), createMockMerchant());
  const { payment } = await paymentSvc.checkout({
    userId: BUYER_A,
    amount: '100000',
    type: PaymentType.PHONE_TOPUP,
    referenceId: 'topup-confirm-1',
    callbackTopic: 'finvault.events',
    idempotencyKey: `confirm-${randomUUID()}`,
    voucherCode: v.code,
  });

  // Pause voucher AFTER reservation: confirm must still succeed per agreed rule
  await prisma.voucher.update({
    where: { id: v.id },
    data: { status: VoucherStatus.PAUSED },
  });

  const confirmed = await paymentSvc.confirm(payment.id, BUYER_A, {
    sub: BUYER_A,
    paymentId: payment.id,
    amount: '80000',
    jti: randomUUID(),
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 60,
  } as any);
  assert.equal(confirmed.status, PaymentStatus.SUCCESS);

  const uvAfterConfirm = await prisma.userVoucher.findUniqueOrThrow({ where: { id: claimed.id } });
  const voucherAfterConfirm = await prisma.voucher.findUniqueOrThrow({ where: { id: v.id } });
  assert.equal(uvAfterConfirm.status, UserVoucherStatus.USED);
  assert.ok(uvAfterConfirm.usedAt instanceof Date);
  assert.equal(voucherAfterConfirm.usedCount, 1);

  // Idempotent second consume must NOT increment usedCount a second time
  const consumedAgain = await prisma.$transaction((tx: any) =>
    consumeReservedVoucherInTx(tx, { userVoucherId: claimed.id, paymentId: payment.id })
  );
  assert.equal(consumedAgain, false);
  const voucherAfterSecondConsume = await prisma.voucher.findUniqueOrThrow({ where: { id: v.id } });
  assert.equal(voucherAfterSecondConsume.usedCount, 1);

  // Refund must emit finalAmount (80000.00), NOT restore voucher, NOT decrement usedCount
  await paymentSvc.refund(payment.id, 'ADMIN_USER', 'ADMIN');
  const refundOutbox = await prisma.outboxEvent.findFirst({
    where: { aggregateId: payment.id, eventType: 'payment.refund_requested' },
  });
  assert.ok(refundOutbox);
  assert.equal((refundOutbox.payload as any).amount, '80000.00');

  const uvAfterRefund = await prisma.userVoucher.findUniqueOrThrow({ where: { id: claimed.id } });
  const voucherAfterRefund = await prisma.voucher.findUniqueOrThrow({ where: { id: v.id } });
  assert.equal(uvAfterRefund.status, UserVoucherStatus.USED);
  assert.equal(voucherAfterRefund.usedCount, 1);
});

test('BE-07: cancel (PHONE_TOPUP & MERCHANT_QR), expiry sweep (CLAIMED vs EXPIRED), and capture 4xx failure all release voucher', { skip: skipReason }, async () => {
  const voucherSvc = new VoucherService(prisma);
  const mockWallet = createMockWallet();
  const mockMerchant = createMockMerchant();
  const paymentSvc = new PaymentService(mockWallet, mockMerchant);
  const merchantSvc = new MerchantPaymentService(mockWallet, mockMerchant);

  // 1. Cancel PHONE_TOPUP -> voucher released back to CLAIMED, idempotent second release
  const vCancel = await seedVoucher({ discountValue: '10000', minOrderAmount: '20000' });
  const uvCancel = await voucherSvc.claimVoucher(BUYER_A, vCancel.code);
  const topupCheckout = await paymentSvc.checkout({
    userId: BUYER_A,
    amount: '50000',
    type: PaymentType.PHONE_TOPUP,
    referenceId: 'topup-cancel',
    callbackTopic: 'finvault.events',
    idempotencyKey: `cancel-topup-${randomUUID()}`,
    voucherCode: vCancel.code,
  });
  const cancelledTopup = await paymentSvc.cancel(topupCheckout.payment.id, BUYER_A, 'USER');
  assert.equal(cancelledTopup.status, PaymentStatus.CANCELLED);

  let uvState = await prisma.userVoucher.findUniqueOrThrow({ where: { id: uvCancel.id } });
  assert.equal(uvState.status, UserVoucherStatus.CLAIMED);
  assert.equal(uvState.paymentId, null);

  // Idempotent second release
  const releasedAgain = await prisma.$transaction((tx: any) =>
    releaseReservedVoucherInTx(tx, { userVoucherId: uvCancel.id, paymentId: topupCheckout.payment.id })
  );
  assert.equal(releasedAgain, false);

  // 2. Cancel MERCHANT_QR (now routed to PaymentService.cancel instead of P2pService.cancel) -> released back to CLAIMED
  const merchantRes = await merchantSvc.checkout({
    userId: BUYER_A,
    qrToken: FAKE_QR_TOKEN,
    amount: '50000',
    voucherCode: vCancel.code,
    idempotencyKey: `cancel-merchant-${randomUUID()}`,
  });
  const cancelledMerchant = await paymentSvc.cancel(merchantRes.payment.id, BUYER_A, 'USER');
  assert.equal(cancelledMerchant.status, PaymentStatus.CANCELLED);
  uvState = await prisma.userVoucher.findUniqueOrThrow({ where: { id: uvCancel.id } });
  assert.equal(uvState.status, UserVoucherStatus.CLAIMED);
  assert.equal(uvState.paymentId, null);

  // 3. sweepExpiredPayments when voucher still valid -> CLAIMED
  const expValidRes = await paymentSvc.checkout({
    userId: BUYER_A,
    amount: '50000',
    type: PaymentType.BILL_PAYMENT,
    referenceId: 'bill-exp-1',
    callbackTopic: 'finvault.events',
    idempotencyKey: `exp-valid-${randomUUID()}`,
    voucherCode: vCancel.code,
  });
  await prisma.payment.update({
    where: { id: expValidRes.payment.id },
    data: { holdExpiresAt: new Date(Date.now() - 10_000) },
  });
  const sweep1 = await sweepExpiredPayments({
    paymentId: expValidRes.payment.id,
    walletClient: mockWallet,
    now: new Date(),
  });
  assert.equal(sweep1.expired, 1);
  uvState = await prisma.userVoucher.findUniqueOrThrow({ where: { id: uvCancel.id } });
  assert.equal(uvState.status, UserVoucherStatus.CLAIMED);
  assert.equal(uvState.paymentId, null);

  // 4. sweepExpiredPayments when voucher endAt already passed -> EXPIRED
  const expPastRes = await paymentSvc.checkout({
    userId: BUYER_A,
    amount: '50000',
    type: PaymentType.BILL_PAYMENT,
    referenceId: 'bill-exp-2',
    callbackTopic: 'finvault.events',
    idempotencyKey: `exp-past-${randomUUID()}`,
    voucherCode: vCancel.code,
  });
  const futureNow = new Date(Date.now() + 48 * 60 * 60 * 1000);
  await prisma.payment.update({
    where: { id: expPastRes.payment.id },
    data: { holdExpiresAt: new Date(Date.now() - 10_000) },
  });
  const sweep2 = await sweepExpiredPayments({
    paymentId: expPastRes.payment.id,
    walletClient: mockWallet,
    now: futureNow,
  });
  assert.equal(sweep2.expired, 1);
  uvState = await prisma.userVoucher.findUniqueOrThrow({ where: { id: uvCancel.id } });
  assert.equal(uvState.status, UserVoucherStatus.EXPIRED);
  assert.equal(uvState.paymentId, null);

  // 5. Capture fail deterministic (4xx) -> Payment FAILED & voucher released back to CLAIMED
  const vFail = await seedVoucher({ discountValue: '10000', minOrderAmount: '20000' });
  const uvFail = await voucherSvc.claimVoucher(BUYER_A, vFail.code);
  const failingCaptureSvc = new PaymentService(
    createMockWallet({
      captureError: new DomainException(400, 'INSUFFICIENT_FUNDS', 'Deterministic capture failure'),
    }),
    mockMerchant
  );
  const failCheckout = await failingCaptureSvc.checkout({
    userId: BUYER_A,
    amount: '50000',
    type: PaymentType.PHONE_TOPUP,
    referenceId: 'topup-capture-fail',
    callbackTopic: 'finvault.events',
    idempotencyKey: `cap-fail-${randomUUID()}`,
    voucherCode: vFail.code,
  });
  await assert.rejects(
    () =>
      failingCaptureSvc.confirm(failCheckout.payment.id, BUYER_A, {
        sub: BUYER_A,
        paymentId: failCheckout.payment.id,
        amount: '40000',
        jti: randomUUID(),
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 60,
      } as any),
    (err: unknown) => err instanceof DomainException && err.status === 400 && err.code === 'PAYMENT_FAILED'
  );
  const failedPayment = await prisma.payment.findUniqueOrThrow({ where: { id: failCheckout.payment.id } });
  assert.equal(failedPayment.status, PaymentStatus.FAILED);
  const uvAfterFail = await prisma.userVoucher.findUniqueOrThrow({ where: { id: uvFail.id } });
  assert.equal(uvAfterFail.status, UserVoucherStatus.CLAIMED);
  assert.equal(uvAfterFail.paymentId, null);
});

test('BE-06/BE-07: zero-amount checkout (voucher covers 100%) skips createHold & captureHold and consumes voucher', { skip: skipReason }, async () => {
  const voucherSvc = new VoucherService(prisma);
  const vFull = await seedVoucher({ discountValue: '50000', minOrderAmount: '0' });
  const uvFull = await voucherSvc.claimVoucher(BUYER_A, vFull.code);

  const holdCalls: Array<{ userId: string; amount: string; holdId: string }> = [];
  const captureCalls: Array<{ userId: string; holdId: string }> = [];
  const paymentSvc = new PaymentService(
    createMockWallet({ holdCalls, captureCalls }),
    createMockMerchant()
  );

  const { payment } = await paymentSvc.checkout({
    userId: BUYER_A,
    amount: '30000',
    type: PaymentType.PHONE_TOPUP,
    referenceId: 'topup-zero-final',
    callbackTopic: 'finvault.events',
    idempotencyKey: `zero-final-${randomUUID()}`,
    voucherCode: vFull.code,
  });

  assert.equal(payment.amount.toString(), '0');
  assert.equal(payment.holdId, null);
  assert.equal(holdCalls.length, 0, 'createHold must be skipped when finalAmount === 0');

  const confirmed = await paymentSvc.confirm(payment.id, BUYER_A, {
    sub: BUYER_A,
    paymentId: payment.id,
    amount: '0',
    jti: randomUUID(),
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 60,
  } as any);
  assert.equal(confirmed.status, PaymentStatus.SUCCESS);
  assert.equal(captureCalls.length, 0, 'captureHold must be skipped when holdId === null');

  const uvAfter = await prisma.userVoucher.findUniqueOrThrow({ where: { id: uvFull.id } });
  assert.equal(uvAfter.status, UserVoucherStatus.USED);
});
