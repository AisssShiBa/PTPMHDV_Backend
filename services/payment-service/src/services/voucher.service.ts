import { DomainException } from '../utils/domain.exception';
import { VoucherDiscountType, VoucherStatus } from '../utils/enums';

export const VOUCHER_ERROR_CODES = {
  VOUCHER_NOT_FOUND: 'VOUCHER_NOT_FOUND',
  VOUCHER_EXPIRED: 'VOUCHER_EXPIRED',
  VOUCHER_OUT_OF_QUOTA: 'VOUCHER_OUT_OF_QUOTA',
  VOUCHER_ALREADY_CLAIMED: 'VOUCHER_ALREADY_CLAIMED',
  VOUCHER_MIN_ORDER_NOT_MET: 'VOUCHER_MIN_ORDER_NOT_MET',
  VOUCHER_NOT_APPLICABLE: 'VOUCHER_NOT_APPLICABLE',
  VOUCHER_IN_USE: 'VOUCHER_IN_USE',
} as const;

export type VoucherErrorCode = (typeof VOUCHER_ERROR_CODES)[keyof typeof VOUCHER_ERROR_CODES];

export const VOUCHER_ERROR_HTTP_STATUS: Record<VoucherErrorCode, number> = {
  VOUCHER_NOT_FOUND: 404,
  VOUCHER_EXPIRED: 400,
  VOUCHER_OUT_OF_QUOTA: 409,
  VOUCHER_ALREADY_CLAIMED: 409,
  VOUCHER_MIN_ORDER_NOT_MET: 400,
  VOUCHER_NOT_APPLICABLE: 400,
  VOUCHER_IN_USE: 409,
};

export const VOUCHER_APPLICABLE_PAYMENT_TYPES = [
  'MERCHANT_QR',
  'PHONE_TOPUP',
  'BILL_PAYMENT',
  'CARD_TOPUP',
  'BUS_TICKET',
  'MOVIE_TICKET',
  'TRAIN_TICKET',
] as const;

export type VoucherApplicablePaymentType = (typeof VOUCHER_APPLICABLE_PAYMENT_TYPES)[number];

const APPLICABLE_PAYMENT_TYPE_SET = new Set<string>(VOUCHER_APPLICABLE_PAYMENT_TYPES);

export type VndAmountInput = string | bigint | { toString(): string };

export interface VoucherRuleInput {
  discountType: VoucherDiscountType | 'FIXED' | 'PERCENT';
  discountValue: VndAmountInput;
  maxDiscountAmount?: VndAmountInput | null;
  minOrderAmount: VndAmountInput;
  applicableTypes: string[];
  startAt: Date | string;
  endAt: Date | string;
  status: VoucherStatus | 'ACTIVE' | 'PAUSED';
}

export interface VoucherEvaluationContext {
  amount: VndAmountInput;
  paymentType: string;
  now?: Date;
}

export interface VoucherDiscountResult {
  originalAmount: string;
  discountAmount: string;
  finalAmount: string;
}

export interface VoucherEligibilityResult extends VoucherDiscountResult {
  eligible: boolean;
  reason?: string;
  errorCode?: VoucherErrorCode;
  missingAmount?: string;
}

export function createVoucherException(
  code: VoucherErrorCode,
  message: string,
  details?: unknown
): DomainException {
  return new DomainException(VOUCHER_ERROR_HTTP_STATUS[code], code, message, details);
}

/**
 * Chuẩn hóa số tiền VND nguyên dương sang BigInt.
 * Chấp nhận chuỗi số nguyên dương ('50000', '50000.00'), BigInt dương hoặc Prisma Decimal.
 * Từ chối số âm, 0, hoặc số thập phân khác '.00'.
 */
export function normalizePositiveVndBigInt(input: VndAmountInput, fieldName = 'amount'): bigint {
  if (typeof input === 'bigint') {
    if (input <= 0n) {
      throw new DomainException(
        400,
        'INVALID_AMOUNT',
        `Giá trị ${fieldName} phải là số nguyên dương VND.`
      );
    }
    return input;
  }

  if (input === null || input === undefined) {
    throw new DomainException(
      400,
      'INVALID_AMOUNT',
      `Giá trị ${fieldName} phải là số nguyên dương VND.`
    );
  }

  const raw = String(input).trim();
  const intPart = raw.endsWith('.00') ? raw.slice(0, -3) : raw;
  if (!/^[1-9]\d{0,17}$/.test(intPart)) {
    throw new DomainException(
      400,
      'INVALID_AMOUNT',
      `Giá trị ${fieldName} phải là chuỗi số nguyên dương VND.`
    );
  }

  const parsed = BigInt(intPart);
  if (parsed <= 0n) {
    throw new DomainException(
      400,
      'INVALID_AMOUNT',
      `Giá trị ${fieldName} phải là số nguyên dương VND.`
    );
  }
  return parsed;
}

/**
 * Chuẩn hóa số tiền VND không âm (>= 0) sang BigInt (dùng cho minOrderAmount).
 */
export function normalizeNonNegativeVndBigInt(input: VndAmountInput, fieldName = 'minOrderAmount'): bigint {
  if (typeof input === 'bigint') {
    if (input < 0n) {
      throw new DomainException(
        400,
        'INVALID_AMOUNT',
        `Giá trị ${fieldName} không được âm.`
      );
    }
    return input;
  }

  if (input === null || input === undefined) {
    throw new DomainException(
      400,
      'INVALID_AMOUNT',
      `Giá trị ${fieldName} phải là số nguyên không âm VND.`
    );
  }

  const raw = String(input).trim();
  const intPart = raw.endsWith('.00') ? raw.slice(0, -3) : raw;
  if (intPart === '0') {
    return 0n;
  }
  if (!/^[1-9]\d{0,17}$/.test(intPart)) {
    throw new DomainException(
      400,
      'INVALID_AMOUNT',
      `Giá trị ${fieldName} phải là chuỗi số nguyên không âm VND.`
    );
  }
  return BigInt(intPart);
}

/**
 * Parse phần trăm giảm giá thành basis points (phần trăm * 100) dùng BigInt,
 * hỗ trợ tối đa 2 chữ số thập phân (vd: '15' -> 1500n, '15.00' -> 1500n, '12.5' -> 1250n),
 * đảm bảo 0 < percent <= 100.
 */
function parsePercentBasisPoints(input: VndAmountInput): bigint {
  const raw = String(input).trim();
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(raw);
  if (!match) {
    throw new DomainException(
      400,
      'INVALID_AMOUNT',
      'Phần trăm giảm giá của voucher không hợp lệ.'
    );
  }

  const whole = BigInt(match[1]);
  const fracStr = (match[2] ?? '').padEnd(2, '0');
  const frac = BigInt(fracStr);
  const basisPoints = whole * 100n + frac;

  if (basisPoints <= 0n || basisPoints > 10000n) {
    throw new DomainException(
      400,
      'INVALID_AMOUNT',
      'Phần trăm giảm giá của voucher phải lớn hơn 0 và không vượt quá 100.'
    );
  }
  return basisPoints;
}

function toDate(value: Date | string): Date {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw new DomainException(400, 'INVALID_VOUCHER_TIME', 'Thời gian hiệu lực của voucher không hợp lệ.');
  }
  return d;
}

/**
 * Hàm thuần tính số tiền giảm giá voucher bằng BigInt (làm tròn xuống số nguyên VND).
 * Bất biến: 0 <= discountAmount <= originalAmount và finalAmount = originalAmount - discountAmount >= 0.
 */
export function calculateVoucherDiscount(
  voucher: Pick<VoucherRuleInput, 'discountType' | 'discountValue' | 'maxDiscountAmount'>,
  orderAmount: VndAmountInput
): VoucherDiscountResult {
  const original = normalizePositiveVndBigInt(orderAmount, 'amount');
  let discount = 0n;

  if (voucher.discountType === VoucherDiscountType.FIXED) {
    const fixedValue = normalizePositiveVndBigInt(voucher.discountValue, 'discountValue');
    discount = fixedValue < original ? fixedValue : original;
  } else if (voucher.discountType === VoucherDiscountType.PERCENT) {
    const basisPoints = parsePercentBasisPoints(voucher.discountValue);
    // Làm tròn xuống số nguyên VND bằng phép chia nguyên BigInt
    let rawDiscount = (original * basisPoints) / 10000n;

    if (voucher.maxDiscountAmount !== null && voucher.maxDiscountAmount !== undefined) {
      const maxCap = normalizePositiveVndBigInt(voucher.maxDiscountAmount, 'maxDiscountAmount');
      if (rawDiscount > maxCap) {
        rawDiscount = maxCap;
      }
    }
    discount = rawDiscount < original ? rawDiscount : original;
  } else {
    throw new DomainException(
      400,
      VOUCHER_ERROR_CODES.VOUCHER_NOT_APPLICABLE,
      'Loại giảm giá của voucher không được hỗ trợ.'
    );
  }

  if (discount < 0n) {
    discount = 0n;
  }
  if (discount > original) {
    discount = original;
  }

  const finalAmount = original - discount;

  return {
    originalAmount: original.toString(),
    discountAmount: discount.toString(),
    finalAmount: finalAmount.toString(),
  };
}

/**
 * Đánh giá điều kiện áp dụng voucher cho giao dịch (không ném lỗi nghiệp vụ voucher,
 * chỉ ném 400 INVALID_AMOUNT khi số tiền đầu vào không hợp lệ).
 * Phục vụ GET /api/vouchers/me và POST /api/vouchers/preview.
 */
export function evaluateVoucherEligibility(
  voucher: VoucherRuleInput,
  context: VoucherEvaluationContext
): VoucherEligibilityResult {
  const original = normalizePositiveVndBigInt(context.amount, 'amount');
  const originalStr = original.toString();
  const normalizedPaymentType = context.paymentType.trim().toUpperCase();
  const now = context.now ?? new Date();

  const ineligible = (
    errorCode: VoucherErrorCode,
    reason: string,
    missingAmount?: string
  ): VoucherEligibilityResult => ({
    eligible: false,
    errorCode,
    reason,
    ...(missingAmount !== undefined ? { missingAmount } : {}),
    originalAmount: originalStr,
    discountAmount: '0',
    finalAmount: originalStr,
  });

  // 1. Chặn tuyệt đối chuyển tiền P2P (WALLET_TRANSFER) và các loại ngoài danh sách hợp lệ
  if (normalizedPaymentType === 'WALLET_TRANSFER') {
    return ineligible(
      VOUCHER_ERROR_CODES.VOUCHER_NOT_APPLICABLE,
      'Voucher không áp dụng cho giao dịch chuyển tiền P2P.'
    );
  }

  if (!APPLICABLE_PAYMENT_TYPE_SET.has(normalizedPaymentType)) {
    return ineligible(
      VOUCHER_ERROR_CODES.VOUCHER_NOT_APPLICABLE,
      `Voucher không áp dụng cho loại giao dịch ${normalizedPaymentType}.`
    );
  }

  // 2. Kiểm tra trạng thái voucher (PAUSED dùng đúng mã chuẩn VOUCHER_NOT_APPLICABLE)
  if (voucher.status !== VoucherStatus.ACTIVE) {
    return ineligible(
      VOUCHER_ERROR_CODES.VOUCHER_NOT_APPLICABLE,
      'Voucher hiện đang tạm dừng.'
    );
  }

  // 3. Kiểm tra thời hạn hiệu lực: startAt <= now <= endAt
  const startAt = toDate(voucher.startAt);
  const endAt = toDate(voucher.endAt);
  if (now.getTime() < startAt.getTime()) {
    return ineligible(
      VOUCHER_ERROR_CODES.VOUCHER_EXPIRED,
      'Voucher chưa đến thời gian sử dụng.'
    );
  }
  if (now.getTime() > endAt.getTime()) {
    return ineligible(
      VOUCHER_ERROR_CODES.VOUCHER_EXPIRED,
      'Voucher đã hết hạn sử dụng.'
    );
  }

  // 4. Kiểm tra danh sách loại giao dịch áp dụng (mảng rỗng = áp cho mọi loại hợp lệ trừ P2P)
  const applicableTypes = Array.isArray(voucher.applicableTypes)
    ? voucher.applicableTypes.map((t) => t.trim().toUpperCase()).filter(Boolean)
    : [];

  if (applicableTypes.length > 0 && !applicableTypes.includes(normalizedPaymentType)) {
    return ineligible(
      VOUCHER_ERROR_CODES.VOUCHER_NOT_APPLICABLE,
      `Voucher không áp dụng cho loại giao dịch ${normalizedPaymentType}.`
    );
  }

  // 5. Kiểm tra giá trị đơn tối thiểu
  const minOrder = normalizeNonNegativeVndBigInt(voucher.minOrderAmount, 'minOrderAmount');
  if (original < minOrder) {
    const missing = (minOrder - original).toString();
    return ineligible(
      VOUCHER_ERROR_CODES.VOUCHER_MIN_ORDER_NOT_MET,
      `Đơn hàng chưa đạt giá trị tối thiểu ${minOrder.toString()}đ để áp dụng voucher.`,
      missing
    );
  }

  // 6. Tính giảm giá
  const discountResult = calculateVoucherDiscount(voucher, original);

  return {
    eligible: true,
    ...discountResult,
  };
}

/**
 * Khẳng định voucher đủ điều kiện áp dụng; ném DomainException với HTTP status
 * và mã lỗi chuẩn nếu không hợp lệ. Phục vụ các luồng checkout ở Đợt 2.
 */
export function assertVoucherApplicable(
  voucher: VoucherRuleInput,
  context: VoucherEvaluationContext
): VoucherDiscountResult {
  const result = evaluateVoucherEligibility(voucher, context);
  if (!result.eligible) {
    const code = result.errorCode ?? VOUCHER_ERROR_CODES.VOUCHER_NOT_APPLICABLE;
    const message = result.reason ?? 'Voucher không đủ điều kiện áp dụng.';
    const details =
      result.missingAmount !== undefined ? { missingAmount: result.missingAmount } : undefined;
    throw createVoucherException(code, message, details);
  }

  return {
    originalAmount: result.originalAmount,
    discountAmount: result.discountAmount,
    finalAmount: result.finalAmount,
  };
}
