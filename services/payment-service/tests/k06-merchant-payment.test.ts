import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { IdempotencyStatus } from '@prisma/client';
import { prisma } from '../src/utils/prisma';
import { PaymentService } from '../src/services/payment.service';
import { MerchantPaymentService } from '../src/services/merchant-payment.service';
import { merchantCheckoutSchema } from '../src/validations/payment.validation';
import { DomainException } from '../src/utils/domain.exception';
import { PaymentStatus, PaymentType } from '../src/utils/enums';

const BUYER_ID = '11111111-1111-4111-8111-111111111111';
const MERCHANT_ID = '22222222-2222-4222-8222-222222222222';
const MERCHANT_OWNER_ID = '33333333-3333-4333-8333-333333333333';
const OUTLET_ID = '44444444-4444-4444-8444-444444444444';
const PAYMENT_ID = '55555555-5555-4555-8555-555555555555';
const FAKE_QR_TOKEN = 'djF8bWVyY2hhbnR8b3V0bGV0fENPREUxfDE3MDAwMDAwMDA.validSignatureMock';

let originalFindUnique: any;
let originalCreate: any;
let originalUpdate: any;
let originalTransaction: any;

beforeEach(() => {
  originalFindUnique = prisma.payment.findUnique;
  originalCreate = prisma.payment.create;
  originalUpdate = prisma.payment.update;
  originalTransaction = prisma.$transaction;
});

afterEach(() => {
  (prisma.payment as any).findUnique = originalFindUnique;
  (prisma.payment as any).create = originalCreate;
  (prisma.payment as any).update = originalUpdate;
  (prisma as any).$transaction = originalTransaction;
});

test('1. T20: Valid signed QR + APPROVED merchant creates hold targeting MERCHANT wallet from QR (including > MAX_SAFE_INTEGER amount)', async () => {
  const hugeAmount = '9007199254740995';
  const holdCalls: any[] = [];
  let createdData: any = null;

  (prisma.payment as any).findUnique = async () => null;
  (prisma.payment as any).create = async ({ data }: any) => {
    createdData = data;
    return { ...data, id: PAYMENT_ID };
  };
  (prisma.payment as any).update = async ({ data }: any) => ({
    ...createdData,
    ...data,
    id: PAYMENT_ID,
  });

  const mockWallet = {
    createHold: async (...args: any[]) => {
      holdCalls.push(args);
      return { ok: true };
    },
  } as any;

  const mockMerchant = {
    resolveQr: async () => ({
      merchantId: MERCHANT_ID,
      outletId: OUTLET_ID,
      outletCode: 'SHOP01',
      businessName: 'Cà phê FinVault',
      outletName: 'CN 1',
      active: true,
      ownerId: MERCHANT_OWNER_ID,
    }),
  } as any;

  const svc = new MerchantPaymentService(mockWallet, mockMerchant);
  const res = await svc.checkout({
    userId: BUYER_ID,
    qrToken: FAKE_QR_TOKEN,
    amount: hugeAmount,
    note: 'Thanh toán cà phê',
    idempotencyKey: 'k06-key-001',
  });

  assert.equal(res.replayed, false);
  assert.equal(res.payment.amount, hugeAmount);
  assert.equal(res.payment.destinationUserId, MERCHANT_ID);
  assert.equal(res.payment.destinationOwnerType, 'MERCHANT');
  assert.equal(res.payment.referenceId, OUTLET_ID);
  assert.deepEqual(res.payment.merchant, {
    merchantId: MERCHANT_ID,
    outletId: OUTLET_ID,
    businessName: 'Cà phê FinVault',
  });

  assert.equal(holdCalls.length, 1);
  assert.equal(holdCalls[0][0], BUYER_ID);
  assert.equal(holdCalls[0][1], hugeAmount);
  assert.equal(holdCalls[0][4], MERCHANT_ID);
  assert.equal(holdCalls[0][5], 'MERCHANT');
});

test('2. T20: Rejects client-supplied merchantId/destinationOwnerType on merchantCheckoutSchema AND closes loophole on legacy /checkout & /p2p/checkout', async () => {
  // 2A. merchantCheckoutSchema.strict() rejects merchantId / destinationUserId / destinationOwnerType
  const parsed = merchantCheckoutSchema.safeParse({
    headers: { 'idempotency-key': 'k06-key-strict' },
    body: {
      qrToken: FAKE_QR_TOKEN,
      amount: '50000',
      merchantId: MERCHANT_ID,
    },
  });
  assert.equal(parsed.success, false, 'merchantCheckoutSchema must reject unknown merchantId field');

  // 2B. Legacy PaymentService.checkout rejects destinationOwnerType === MERCHANT with 403 MERCHANT_CHECKOUT_REQUIRED
  const paymentSvc = new PaymentService({} as any, {} as any);
  await assert.rejects(
    () =>
      paymentSvc.checkout({
        userId: BUYER_ID,
        amount: '50000',
        type: PaymentType.WALLET_TRANSFER,
        destinationUserId: MERCHANT_ID,
        destinationOwnerType: 'MERCHANT',
        callbackTopic: 'finvault.events',
        idempotencyKey: 'k06-legacy-block',
      }),
    (err: any) => err instanceof DomainException && err.status === 403 && err.code === 'MERCHANT_CHECKOUT_REQUIRED'
  );
});

test('3. T20: Invalid QR (400 INVALID_QR) and inactive merchant (409 MERCHANT_NOT_ACTIVE) never call wallet hold', async () => {
  let holdCalled = 0;
  (prisma.payment as any).findUnique = async () => null;
  const mockWallet = {
    createHold: async () => {
      holdCalled += 1;
    },
  } as any;

  const invalidQrSvc = new MerchantPaymentService(mockWallet, {
    resolveQr: async () => {
      throw new DomainException(400, 'INVALID_QR', 'Invalid QR');
    },
  } as any);

  await assert.rejects(
    () =>
      invalidQrSvc.checkout({
        userId: BUYER_ID,
        qrToken: 'tampered.token',
        amount: '50000',
        idempotencyKey: 'k06-bad-qr',
      }),
    (err: any) => err instanceof DomainException && err.status === 400 && err.code === 'INVALID_QR'
  );

  const inactiveSvc = new MerchantPaymentService(mockWallet, {
    resolveQr: async () => {
      throw new DomainException(409, 'MERCHANT_NOT_ACTIVE', 'Merchant rejected');
    },
  } as any);

  await assert.rejects(
    () =>
      inactiveSvc.checkout({
        userId: BUYER_ID,
        qrToken: FAKE_QR_TOKEN,
        amount: '50000',
        idempotencyKey: 'k06-inactive',
      }),
    (err: any) => err instanceof DomainException && err.status === 409 && err.code === 'MERCHANT_NOT_ACTIVE'
  );

  assert.equal(holdCalled, 0, 'wallet hold must never be called on invalid QR or inactive merchant');
});

test('4. T20: Idempotency replay returns completed payment even when merchant-service is DOWN; different amount with same key returns 422', async () => {
  let resolveCalls = 0;
  const storedByKey = new Map<string, any>();

  (prisma.payment as any).findUnique = async ({ where }: any) => {
    const key = where?.userId_idempotencyKey?.idempotencyKey;
    return storedByKey.get(key) ?? null;
  };
  (prisma.payment as any).create = async ({ data }: any) => {
    const row = { ...data, id: PAYMENT_ID };
    storedByKey.set(data.idempotencyKey, row);
    return row;
  };
  (prisma.payment as any).update = async ({ data }: any) => {
    const row = Array.from(storedByKey.values())[0];
    const updated = { ...row, ...data };
    storedByKey.set(updated.idempotencyKey, updated);
    return updated;
  };

  let merchantDown = false;
  const svc = new MerchantPaymentService(
    { createHold: async () => ({ ok: true }) } as any,
    {
      resolveQr: async () => {
        resolveCalls += 1;
        if (merchantDown) {
          throw new DomainException(503, 'MERCHANT_UNAVAILABLE', 'Merchant down');
        }
        return {
          merchantId: MERCHANT_ID,
          outletId: OUTLET_ID,
          outletCode: 'SHOP01',
          businessName: 'Shop A',
          outletName: 'CN 1',
          active: true,
          ownerId: MERCHANT_OWNER_ID,
        };
      },
    } as any
  );

  const first = await svc.checkout({
    userId: BUYER_ID,
    qrToken: FAKE_QR_TOKEN,
    amount: '100000',
    idempotencyKey: 'k06-idem-1',
  });
  assert.equal(first.replayed, false);
  assert.equal(resolveCalls, 1);

  // Now merchant-service goes DOWN -> retry with same key & payload MUST replay without calling merchant-service!
  merchantDown = true;
  const replayed = await svc.checkout({
    userId: BUYER_ID,
    qrToken: FAKE_QR_TOKEN,
    amount: '100000',
    idempotencyKey: 'k06-idem-1',
  });
  assert.equal(replayed.replayed, true);
  assert.equal(replayed.payment.id, PAYMENT_ID);
  assert.equal(resolveCalls, 1, 'completed replay must not call merchant-service');

  // Same key with different amount -> 422 IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD
  await assert.rejects(
    () =>
      svc.checkout({
        userId: BUYER_ID,
        qrToken: FAKE_QR_TOKEN,
        amount: '200000',
        idempotencyKey: 'k06-idem-1',
      }),
    (err: any) =>
      err instanceof DomainException &&
      err.status === 422 &&
      err.code === 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD'
  );
});

test('5. T20/K16 Confirm: merchant-service 503 returns 503 without consuming jti or releasing hold; merchant REJECTED releases hold & marks FAILED', async () => {
  const basePendingMerchantPayment = {
    id: PAYMENT_ID,
    userId: BUYER_ID,
    amount: '100000',
    type: PaymentType.WALLET_TRANSFER,
    status: PaymentStatus.PENDING,
    destinationUserId: MERCHANT_ID,
    destinationOwnerType: 'MERCHANT',
    holdId: 'hold-001',
    holdExpiresAt: new Date(Date.now() + 60_000),
    callbackTopic: 'finvault.events',
  };

  const tokenPayload = {
    jti: 'jti-001',
    sub: BUYER_ID,
    paymentId: PAYMENT_ID,
    amount: '100000',
  } as any;

  // 5A. Merchant service down (503) -> MUST NOT touch $transaction (no jti consumed) or releaseHold
  let txCalled = 0;
  let releaseCalled = 0;
  (prisma.payment as any).findUnique = async () => basePendingMerchantPayment;
  (prisma as any).$transaction = async () => {
    txCalled += 1;
  };

  const svcDown = new PaymentService(
    {
      releaseHold: async () => {
        releaseCalled += 1;
      },
    } as any,
    {
      checkMerchantActive: async () => {
        throw new DomainException(503, 'MERCHANT_UNAVAILABLE', 'Down');
      },
    } as any
  );

  await assert.rejects(
    () => svcDown.confirm(PAYMENT_ID, BUYER_ID, tokenPayload),
    (err: any) => err instanceof DomainException && err.status === 503 && err.code === 'MERCHANT_UNAVAILABLE'
  );
  assert.equal(txCalled, 0, '503 during active check must NOT enter transaction or consume jti');
  assert.equal(releaseCalled, 0, '503 during active check must NOT release hold');

  // 5B. Merchant REJECTED between checkout and confirm -> releases hold & updates Payment to FAILED
  let updatedData: any = null;
  (prisma as any).$transaction = async (fn: any) =>
    fn({
      payment: {
        update: async ({ data }: any) => {
          updatedData = data;
          return { ...basePendingMerchantPayment, ...data };
        },
      },
      outboxEvent: { create: async () => ({}) },
    });

  const svcRejected = new PaymentService(
    {
      releaseHold: async () => {
        releaseCalled += 1;
      },
    } as any,
    {
      checkMerchantActive: async () => ({ active: false, status: 'REJECTED' }),
    } as any
  );

  await assert.rejects(
    () => svcRejected.confirm(PAYMENT_ID, BUYER_ID, tokenPayload),
    (err: any) => err instanceof DomainException && err.status === 409 && err.code === 'MERCHANT_NOT_ACTIVE'
  );
  assert.equal(releaseCalled, 1, 'inactive merchant must release hold');
  assert.equal(updatedData?.status, PaymentStatus.FAILED);
  assert.equal(updatedData?.failureCode, 'MERCHANT_NOT_ACTIVE');
});

test('6. T20/K13 Refund guard: blocks refund for destinationOwnerType === MERCHANT with 409 MERCHANT_REFUND_NOT_SUPPORTED', async () => {
  (prisma as any).$transaction = async (fn: any) =>
    fn({
      $queryRaw: async () => [
        {
          id: PAYMENT_ID,
          status: PaymentStatus.SUCCESS,
          amount: '100000.00',
          userId: BUYER_ID,
          holdId: 'hold-001',
          destinationUserId: MERCHANT_ID,
          destinationOwnerType: 'MERCHANT',
        },
      ],
    });

  const svc = new PaymentService({} as any, {} as any);
  await assert.rejects(
    () => svc.refund(PAYMENT_ID, 'admin-1', 'ADMIN'),
    (err: any) =>
      err instanceof DomainException &&
      err.status === 409 &&
      err.code === 'MERCHANT_REFUND_NOT_SUPPORTED'
  );
});

test('7. Static audit: new K06 merchant files have no Number()/parseFloat() on money and no console.* token leaks', () => {
  const files = [
    path.resolve(__dirname, '../src/clients/merchant.client.ts'),
    path.resolve(__dirname, '../src/services/merchant-payment.service.ts'),
  ];
  for (const filePath of files) {
    const content = fs.readFileSync(filePath, 'utf8');
    assert.equal(/\b(?:Number|parseFloat)\s*\(/.test(content), false, `${path.basename(filePath)} must not use Number()/parseFloat()`);
    assert.equal(/\bconsole\.(?:log|info|warn|error|debug)\s*\(/.test(content), false, `${path.basename(filePath)} must not log via console.*`);
  }
});
