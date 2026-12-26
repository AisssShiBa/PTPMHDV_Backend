import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assertVoucherApplicable,
  calculateVoucherDiscount,
  evaluateVoucherEligibility,
  VOUCHER_APPLICABLE_PAYMENT_TYPES,
  VOUCHER_ERROR_CODES,
  VOUCHER_ERROR_HTTP_STATUS,
  type VoucherRuleInput,
} from '../src/services/voucher.service';
import { DomainException } from '../src/utils/domain.exception';
import { VoucherDiscountType, VoucherStatus } from '../src/utils/enums';

const NOW = new Date('2026-12-25T12:00:00.000Z');

function makeVoucher(overrides: Partial<VoucherRuleInput> = {}): VoucherRuleInput {
  return {
    discountType: VoucherDiscountType.FIXED,
    discountValue: '10000',
    maxDiscountAmount: null,
    minOrderAmount: '0',
    applicableTypes: [],
    startAt: new Date('2026-12-01T00:00:00.000Z'),
    endAt: new Date('2026-12-31T23:59:59.000Z'),
    status: VoucherStatus.ACTIVE,
    ...overrides,
  };
}

test('FIXED voucher: normal discount and discount capped at originalAmount (never negative)', () => {
  const voucher = makeVoucher({
    discountType: VoucherDiscountType.FIXED,
    discountValue: '15000',
  });

  const normal = calculateVoucherDiscount(voucher, '50000');
  assert.deepEqual(normal, {
    originalAmount: '50000',
    discountAmount: '15000',
    finalAmount: '35000',
  });

  // FIXED larger than order amount -> discountAmount = originalAmount, finalAmount = '0'
  const capped = calculateVoucherDiscount(voucher, '10000.00');
  assert.deepEqual(capped, {
    originalAmount: '10000',
    discountAmount: '10000',
    finalAmount: '0',
  });
});

test('PERCENT voucher: without cap, with maxDiscountAmount cap, and floor rounding for fractional VND', () => {
  // Without cap
  const noCapVoucher = makeVoucher({
    discountType: VoucherDiscountType.PERCENT,
    discountValue: '20',
    maxDiscountAmount: null,
  });
  assert.deepEqual(calculateVoucherDiscount(noCapVoucher, '100000'), {
    originalAmount: '100000',
    discountAmount: '20000',
    finalAmount: '80000',
  });

  // With maxDiscountAmount cap
  const cappedVoucher = makeVoucher({
    discountType: VoucherDiscountType.PERCENT,
    discountValue: '20',
    maxDiscountAmount: '15000',
  });
  assert.deepEqual(calculateVoucherDiscount(cappedVoucher, '100000'), {
    originalAmount: '100000',
    discountAmount: '15000',
    finalAmount: '85000',
  });

  // Fractional VND rounding down: 15% of 33,333 = 4,999.95 -> floor to 4,999, final = 28,334
  const floorVoucher = makeVoucher({
    discountType: VoucherDiscountType.PERCENT,
    discountValue: '15',
    maxDiscountAmount: null,
  });
  assert.deepEqual(calculateVoucherDiscount(floorVoucher, '33333'), {
    originalAmount: '33333',
    discountAmount: '4999',
    finalAmount: '28334',
  });
});

test('Rejects WALLET_TRANSFER (P2P) with 400 VOUCHER_NOT_APPLICABLE even when applicableTypes is empty', () => {
  const voucher = makeVoucher({ applicableTypes: [] });

  const evaluated = evaluateVoucherEligibility(voucher, {
    amount: '100000',
    paymentType: 'WALLET_TRANSFER',
    now: NOW,
  });
  assert.equal(evaluated.eligible, false);
  assert.equal(evaluated.errorCode, VOUCHER_ERROR_CODES.VOUCHER_NOT_APPLICABLE);
  assert.equal(evaluated.discountAmount, '0');
  assert.equal(evaluated.finalAmount, '100000');

  assert.throws(
    () =>
      assertVoucherApplicable(voucher, {
        amount: '100000',
        paymentType: 'WALLET_TRANSFER',
        now: NOW,
      }),
    (err: unknown) =>
      err instanceof DomainException &&
      err.status === 400 &&
      err.code === VOUCHER_ERROR_CODES.VOUCHER_NOT_APPLICABLE
  );
});

test('Allows MERCHANT_QR, PHONE_TOPUP, BILL_PAYMENT when in applicableTypes and rejects otherwise', () => {
  const scopedVoucher = makeVoucher({
    applicableTypes: ['MERCHANT_QR', 'PHONE_TOPUP', 'BILL_PAYMENT'],
    discountValue: '10000',
  });

  for (const allowedType of ['MERCHANT_QR', 'PHONE_TOPUP', 'BILL_PAYMENT']) {
    const res = evaluateVoucherEligibility(scopedVoucher, {
      amount: '50000',
      paymentType: allowedType,
      now: NOW,
    });
    assert.equal(res.eligible, true, `${allowedType} should be eligible`);
    assert.equal(res.discountAmount, '10000');
    assert.equal(res.finalAmount, '40000');
  }

  const disallowed = evaluateVoucherEligibility(scopedVoucher, {
    amount: '50000',
    paymentType: 'MOVIE_TICKET',
    now: NOW,
  });
  assert.equal(disallowed.eligible, false);
  assert.equal(disallowed.errorCode, VOUCHER_ERROR_CODES.VOUCHER_NOT_APPLICABLE);

  assert.throws(
    () =>
      assertVoucherApplicable(scopedVoucher, {
        amount: '50000',
        paymentType: 'MOVIE_TICKET',
        now: NOW,
      }),
    (err: unknown) =>
      err instanceof DomainException &&
      err.status === 400 &&
      err.code === VOUCHER_ERROR_CODES.VOUCHER_NOT_APPLICABLE
  );

  // Empty applicableTypes applies to all valid payment types except P2P
  const openVoucher = makeVoucher({ applicableTypes: [] });
  for (const validType of VOUCHER_APPLICABLE_PAYMENT_TYPES) {
    const res = evaluateVoucherEligibility(openVoucher, {
      amount: '50000',
      paymentType: validType,
      now: NOW,
    });
    assert.equal(res.eligible, true, `${validType} should be eligible when applicableTypes is empty`);
  }
});

test('Rejects voucher before startAt or after endAt with 400 VOUCHER_EXPIRED', () => {
  const voucher = makeVoucher({
    startAt: new Date('2026-12-26T00:00:00.000Z'),
    endAt: new Date('2026-12-31T00:00:00.000Z'),
  });

  // Before startAt
  const beforeStart = evaluateVoucherEligibility(voucher, {
    amount: '50000',
    paymentType: 'MERCHANT_QR',
    now: new Date('2026-12-25T23:59:59.000Z'),
  });
  assert.equal(beforeStart.eligible, false);
  assert.equal(beforeStart.errorCode, VOUCHER_ERROR_CODES.VOUCHER_EXPIRED);

  assert.throws(
    () =>
      assertVoucherApplicable(voucher, {
        amount: '50000',
        paymentType: 'MERCHANT_QR',
        now: new Date('2026-12-25T23:59:59.000Z'),
      }),
    (err: unknown) =>
      err instanceof DomainException &&
      err.status === 400 &&
      err.code === VOUCHER_ERROR_CODES.VOUCHER_EXPIRED
  );

  // After endAt
  const afterEnd = evaluateVoucherEligibility(voucher, {
    amount: '50000',
    paymentType: 'MERCHANT_QR',
    now: new Date('2026-12-31T00:00:01.000Z'),
  });
  assert.equal(afterEnd.eligible, false);
  assert.equal(afterEnd.errorCode, VOUCHER_ERROR_CODES.VOUCHER_EXPIRED);

  assert.throws(
    () =>
      assertVoucherApplicable(voucher, {
        amount: '50000',
        paymentType: 'MERCHANT_QR',
        now: new Date('2026-12-31T00:00:01.000Z'),
      }),
    (err: unknown) =>
      err instanceof DomainException &&
      err.status === 400 &&
      err.code === VOUCHER_ERROR_CODES.VOUCHER_EXPIRED
  );
});

test('Rejects order below minOrderAmount with 400 VOUCHER_MIN_ORDER_NOT_MET and exact missingAmount', () => {
  const voucher = makeVoucher({
    minOrderAmount: '100000',
    discountValue: '15000',
  });

  const res = evaluateVoucherEligibility(voucher, {
    amount: '65000',
    paymentType: 'BILL_PAYMENT',
    now: NOW,
  });
  assert.equal(res.eligible, false);
  assert.equal(res.errorCode, VOUCHER_ERROR_CODES.VOUCHER_MIN_ORDER_NOT_MET);
  assert.equal(res.missingAmount, '35000');
  assert.equal(res.discountAmount, '0');
  assert.equal(res.finalAmount, '65000');

  assert.throws(
    () =>
      assertVoucherApplicable(voucher, {
        amount: '65000',
        paymentType: 'BILL_PAYMENT',
        now: NOW,
      }),
    (err: unknown) =>
      err instanceof DomainException &&
      err.status === 400 &&
      err.code === VOUCHER_ERROR_CODES.VOUCHER_MIN_ORDER_NOT_MET &&
      (err.details as any)?.missingAmount === '35000'
  );
});

test('Rejects PAUSED voucher with 400 VOUCHER_NOT_APPLICABLE (no extra error code outside the 7 standard codes)', () => {
  const pausedVoucher = makeVoucher({ status: VoucherStatus.PAUSED });

  const res = evaluateVoucherEligibility(pausedVoucher, {
    amount: '50000',
    paymentType: 'MERCHANT_QR',
    now: NOW,
  });
  assert.equal(res.eligible, false);
  assert.equal(res.errorCode, VOUCHER_ERROR_CODES.VOUCHER_NOT_APPLICABLE);
  assert.ok(res.reason && res.reason.includes('tạm dừng'));

  assert.throws(
    () =>
      assertVoucherApplicable(pausedVoucher, {
        amount: '50000',
        paymentType: 'MERCHANT_QR',
        now: NOW,
      }),
    (err: unknown) =>
      err instanceof DomainException &&
      err.status === 400 &&
      err.code === VOUCHER_ERROR_CODES.VOUCHER_NOT_APPLICABLE
  );

  // Ensure exactly 7 standard error codes are defined
  assert.equal(Object.keys(VOUCHER_ERROR_CODES).length, 7);
  assert.equal(Object.keys(VOUCHER_ERROR_HTTP_STATUS).length, 7);
});

test('Rejects negative, zero, fractional, or invalid order amounts with 400 INVALID_AMOUNT', () => {
  const voucher = makeVoucher();

  for (const invalidAmount of ['-1000', '0', '0.00', '50000.50', '50000.01', 'abc', '']) {
    assert.throws(
      () =>
        evaluateVoucherEligibility(voucher, {
          amount: invalidAmount,
          paymentType: 'MERCHANT_QR',
          now: NOW,
        }),
      (err: unknown) =>
        err instanceof DomainException && err.status === 400 && err.code === 'INVALID_AMOUNT',
      `Amount "${invalidAmount}" must be rejected with 400 INVALID_AMOUNT`
    );
  }
});
