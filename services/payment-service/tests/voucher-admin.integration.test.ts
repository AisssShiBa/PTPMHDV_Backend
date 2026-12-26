import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';
import { createTestGatewayToken } from 'finvault-internal-auth';
import { DomainException } from '../src/utils/domain.exception';
import { PaymentStatus, PaymentType, UserVoucherStatus, VoucherStatus } from '../src/utils/enums';

const databaseUrl = process.env.VOUCHER_TEST_DATABASE_URL;
const skipReason =
  !databaseUrl &&
  'Set VOUCHER_TEST_DATABASE_URL to run Admin Voucher & Seed integration tests against an isolated PostgreSQL database';

if (databaseUrl) {
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = databaseUrl;
  process.env.PAYMENT_DATABASE_URL = databaseUrl;
  process.env.INTERNAL_KEY = process.env.INTERNAL_KEY || 'synthetic-voucher-dot3-test-key';
  delete process.env.GATEWAY_PUBLIC_KEY;
  delete process.env.GATEWAY_PUBLIC_KEY_FILE;
}

function signGatewayToken(userId: string, role: 'USER' | 'ADMIN'): string {
  return createTestGatewayToken(userId, role);
}

let prisma: any;
let server: Server | undefined;
let baseUrl = '';
let seedDefaultVouchers: any;
let PaymentService: any;

before(async () => {
  if (!databaseUrl) return;
  const prismaMod = await import('../src/utils/prisma');
  prisma = prismaMod.prisma;
  const seedMod = await import('../scripts/seed-vouchers');
  seedDefaultVouchers = seedMod.seedDefaultVouchers;
  const paymentMod = await import('../src/services/payment.service');
  PaymentService = paymentMod.PaymentService;
  const { default: app } = await import('../src/app');

  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) => {
      server!.close((err) => (err ? reject(err) : resolve()));
    });
  }
  if (prisma) {
    await prisma.$disconnect();
  }
});

test('BE-05 security: /api/admin/vouchers blocks unauthenticated (401) and USER role (403) at service layer', { skip: skipReason }, async () => {
  const noAuth = await fetch(`${baseUrl}/api/admin/vouchers`);
  assert.equal(noAuth.status, 401);
  await noAuth.arrayBuffer();

  const userToken = signGatewayToken(randomUUID(), 'USER');
  const userList = await fetch(`${baseUrl}/api/admin/vouchers`, {
    headers: { 'x-gateway-token': userToken },
  });
  assert.equal(userList.status, 403);
  await userList.arrayBuffer();

  const userCreate = await fetch(`${baseUrl}/api/admin/vouchers`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-gateway-token': userToken,
    },
    body: JSON.stringify({
      code: 'FORBIDDEN_CREATE',
      title: 'Should fail',
      discountType: 'FIXED',
      discountValue: '10000',
      totalQuota: 10,
      startAt: '2026-01-01T00:00:00.000Z',
      endAt: '2027-01-01T00:00:00.000Z',
    }),
  });
  assert.equal(userCreate.status, 403);
  await userCreate.arrayBuffer();
});

test('BE-05 CRUD: ADMIN creates voucher (201), rejects duplicate (409) and WALLET_TRANSFER (400), lists with stats, toggles PAUSED (200)', { skip: skipReason }, async () => {
  const adminToken = signGatewayToken(randomUUID(), 'ADMIN');
  const userId = randomUUID();
  const userToken = signGatewayToken(userId, 'USER');
  const code = `ADM_${randomUUID().slice(0, 8).toUpperCase()}`;

  // 1. Rejects WALLET_TRANSFER in applicableTypes -> 400
  const badTypeRes = await fetch(`${baseUrl}/api/admin/vouchers`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-gateway-token': adminToken,
    },
    body: JSON.stringify({
      code: `${code}_P2P`,
      title: 'Invalid P2P voucher',
      discountType: 'FIXED',
      discountValue: '10000',
      applicableTypes: ['WALLET_TRANSFER'],
      totalQuota: 10,
      startAt: '2026-01-01T00:00:00.000Z',
      endAt: '2027-12-31T23:59:59.000Z',
    }),
  });
  assert.equal(badTypeRes.status, 400);
  await badTypeRes.arrayBuffer();

  // 2. Creates valid voucher -> 201
  const createRes = await fetch(`${baseUrl}/api/admin/vouchers`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-gateway-token': adminToken,
    },
    body: JSON.stringify({
      code,
      title: 'Admin Test 15K',
      discountType: 'FIXED',
      discountValue: '15000',
      minOrderAmount: '50000',
      applicableTypes: ['MERCHANT_QR', 'PHONE_TOPUP'],
      totalQuota: 20,
      perUserLimit: 1,
      startAt: '2026-01-01T00:00:00.000Z',
      endAt: '2027-12-31T23:59:59.000Z',
    }),
  });
  assert.equal(createRes.status, 201);
  const createdBody = (await createRes.json()) as any;
  assert.equal(createdBody.success, true);
  assert.equal(createdBody.data.code, code);
  assert.equal(createdBody.data.status, VoucherStatus.ACTIVE);
  const voucherId = createdBody.data.id;

  // 3. Duplicate code -> 409 VOUCHER_CODE_ALREADY_EXISTS
  const dupRes = await fetch(`${baseUrl}/api/admin/vouchers`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-gateway-token': adminToken,
    },
    body: JSON.stringify({
      code,
      title: 'Duplicate',
      discountType: 'FIXED',
      discountValue: '5000',
      totalQuota: 5,
      startAt: '2026-01-01T00:00:00.000Z',
      endAt: '2027-12-31T23:59:59.000Z',
    }),
  });
  assert.equal(dupRes.status, 409);
  const dupBody = (await dupRes.json()) as any;
  assert.equal(dupBody.error.code, 'VOUCHER_CODE_ALREADY_EXISTS');

  // 4. User claims voucher -> stats reflect claimedCount = 1
  const claimRes = await fetch(`${baseUrl}/api/vouchers/${code}/claim`, {
    method: 'POST',
    headers: { 'x-gateway-token': userToken },
  });
  assert.equal(claimRes.status, 201);
  await claimRes.arrayBuffer();

  const listRes = await fetch(`${baseUrl}/api/admin/vouchers?search=${code}`, {
    headers: { 'x-gateway-token': adminToken },
  });
  assert.equal(listRes.status, 200);
  const listBody = (await listRes.json()) as any;
  const found = listBody.data.find((v: any) => v.id === voucherId);
  assert.ok(found);
  assert.equal(found.stats.claimedCount, 1);
  assert.equal(found.stats.usedCount, 0);
  assert.equal(found.remainingQuota, 20);

  // 5. ADMIN pauses voucher -> 200; then another user trying to claim gets 400 VOUCHER_NOT_APPLICABLE
  //    and existing user previewing gets eligible=false, errorCode=VOUCHER_NOT_APPLICABLE
  const pauseRes = await fetch(`${baseUrl}/api/admin/vouchers/${voucherId}/status`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
      'x-gateway-token': adminToken,
    },
    body: JSON.stringify({ status: 'PAUSED' }),
  });
  assert.equal(pauseRes.status, 200);
  const pauseBody = (await pauseRes.json()) as any;
  assert.equal(pauseBody.data.status, VoucherStatus.PAUSED);

  const otherUserToken = signGatewayToken(randomUUID(), 'USER');
  const blockedClaim = await fetch(`${baseUrl}/api/vouchers/${code}/claim`, {
    method: 'POST',
    headers: { 'x-gateway-token': otherUserToken },
  });
  assert.equal(blockedClaim.status, 400);
  const blockedClaimBody = (await blockedClaim.json()) as any;
  assert.equal(blockedClaimBody.error.code, 'VOUCHER_NOT_APPLICABLE');

  const previewRes = await fetch(`${baseUrl}/api/vouchers/preview`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-gateway-token': userToken,
    },
    body: JSON.stringify({
      voucherCode: code,
      paymentType: 'MERCHANT_QR',
      amount: '100000',
    }),
  });
  assert.equal(previewRes.status, 200);
  const previewBody = (await previewRes.json()) as any;
  assert.equal(previewBody.data.eligible, false);
  assert.equal(previewBody.data.errorCode, 'VOUCHER_NOT_APPLICABLE');
});

test('BE-10: seedDefaultVouchers is idempotent across 2 consecutive runs with exact 4 default vouchers', { skip: skipReason }, async () => {
  const firstRun = await seedDefaultVouchers(prisma);
  const secondRun = await seedDefaultVouchers(prisma);

  const expectedCodes = ['CHAOBAN', 'HOADON15K', 'NAPTHE5K', 'QR10'];
  assert.deepEqual(
    firstRun.map((v: any) => v.code).sort(),
    expectedCodes
  );
  assert.deepEqual(
    secondRun.map((v: any) => v.code).sort(),
    expectedCodes
  );

  const dbRows = await prisma.voucher.findMany({
    where: { code: { in: expectedCodes } },
  });
  assert.equal(dbRows.length, 4);
});

test('BE-10: retry checkout after FAILED hold re-reserves released voucher with same Idempotency-Key', { skip: skipReason }, async () => {
  const userId = randomUUID();
  const userToken = signGatewayToken(userId, 'USER');
  await seedDefaultVouchers(prisma);

  const claimRes = await fetch(`${baseUrl}/api/vouchers/NAPTHE5K/claim`, {
    method: 'POST',
    headers: { 'x-gateway-token': userToken },
  });
  assert.equal(claimRes.status, 201);
  const claimed = ((await claimRes.json()) as any).data;

  let shouldFailHold = true;
  const holdAmounts: string[] = [];
  const mockWallet = {
    createHold: async (_uid: string, amount: string) => {
      holdAmounts.push(amount);
      if (shouldFailHold) {
        throw new DomainException(400, 'INSUFFICIENT_FUNDS', 'Insufficient balance on first attempt');
      }
      return { ok: true };
    },
  } as any;

  const paymentSvc = new PaymentService(mockWallet, {} as any);
  const idemKey = `retry-failed-${randomUUID()}`;

  // Attempt 1: hold fails -> Payment FAILED, voucher released back to CLAIMED
  await assert.rejects(
    () =>
      paymentSvc.checkout({
        userId,
        amount: '50000',
        type: PaymentType.PHONE_TOPUP,
        referenceId: 'retry-topup-1',
        callbackTopic: 'finvault.events',
        idempotencyKey: idemKey,
        voucherCode: 'NAPTHE5K',
      }),
    (err: unknown) => err instanceof DomainException && err.status === 400
  );

  const uvAfterFail = await prisma.userVoucher.findUniqueOrThrow({ where: { id: claimed.id } });
  assert.equal(uvAfterFail.status, UserVoucherStatus.CLAIMED);
  assert.equal(uvAfterFail.paymentId, null);

  // Attempt 2: same Idempotency-Key & voucherCode -> re-reserves voucher and succeeds with finalAmount 45000
  shouldFailHold = false;
  const retryRes = await paymentSvc.checkout({
    userId,
    amount: '50000',
    type: PaymentType.PHONE_TOPUP,
    referenceId: 'retry-topup-1',
    callbackTopic: 'finvault.events',
    idempotencyKey: idemKey,
    voucherCode: 'NAPTHE5K',
  });

  assert.equal(retryRes.replayed, false);
  assert.equal(retryRes.payment.status, PaymentStatus.PENDING);
  assert.equal(retryRes.payment.amount.toString(), '45000');
  assert.deepEqual(holdAmounts, ['45000', '45000']);

  const uvAfterRetry = await prisma.userVoucher.findUniqueOrThrow({ where: { id: claimed.id } });
  assert.equal(uvAfterRetry.status, UserVoucherStatus.RESERVED);
  assert.equal(uvAfterRetry.paymentId, retryRes.payment.id);
});
