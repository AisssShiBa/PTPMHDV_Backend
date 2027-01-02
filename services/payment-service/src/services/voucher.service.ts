import { Prisma, PrismaClient } from '@prisma/client';
import { DomainException } from '../utils/domain.exception';
import { UserVoucherStatus, VoucherDiscountType, VoucherStatus } from '../utils/enums';
import { prisma } from '../utils/prisma';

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

export function formatVndDecimal(value: VndAmountInput | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const raw = String(value).trim();
  return raw.endsWith('.00') ? raw.slice(0, -3) : raw;
}

export interface ReserveVoucherInput {
  userId: string;
  voucherCode: string;
  paymentId: string;
  paymentType: string;
  amount: VndAmountInput;
  now?: Date;
}

export interface ReservedVoucherResult extends VoucherDiscountResult {
  userVoucherId: string;
  voucherCode: string;
}

export async function reserveUserVoucherInTx(
  tx: Prisma.TransactionClient,
  input: ReserveVoucherInput
): Promise<ReservedVoucherResult> {
  const code = input.voucherCode.trim().toUpperCase();
  const now = input.now ?? new Date();

  const candidates = await tx.userVoucher.findMany({
    where: {
      userId: input.userId,
      voucher: { code },
    },
    include: { voucher: true },
    orderBy: { claimedAt: 'asc' },
  });

  if (candidates.length === 0) {
    throw createVoucherException(
      VOUCHER_ERROR_CODES.VOUCHER_NOT_FOUND,
      'Không tìm thấy voucher trong ví của bạn.'
    );
  }

  const candidate = candidates.find((uv) => uv.status === UserVoucherStatus.CLAIMED);
  if (!candidate) {
    const hasInUse = candidates.some(
      (uv) => uv.status === UserVoucherStatus.RESERVED || uv.status === UserVoucherStatus.USED
    );
    if (hasInUse) {
      throw createVoucherException(
        VOUCHER_ERROR_CODES.VOUCHER_IN_USE,
        'Voucher đang được sử dụng bởi giao dịch khác hoặc đã sử dụng.'
      );
    }
    throw createVoucherException(
      VOUCHER_ERROR_CODES.VOUCHER_EXPIRED,
      'Voucher đã hết hạn sử dụng.'
    );
  }

  const discountResult = assertVoucherApplicable(candidate.voucher, {
    amount: input.amount,
    paymentType: input.paymentType,
    now,
  });

  const locked = await tx.userVoucher.updateMany({
    where: {
      id: candidate.id,
      userId: input.userId,
      status: UserVoucherStatus.CLAIMED,
    },
    data: {
      status: UserVoucherStatus.RESERVED,
      paymentId: input.paymentId,
    },
  });

  if (locked.count !== 1) {
    throw createVoucherException(
      VOUCHER_ERROR_CODES.VOUCHER_IN_USE,
      'Voucher đang được sử dụng bởi giao dịch khác.'
    );
  }

  return {
    userVoucherId: candidate.id,
    voucherCode: candidate.voucher.code,
    ...discountResult,
  };
}

export async function consumeReservedVoucherInTx(
  tx: Prisma.TransactionClient,
  input: { userVoucherId: string; paymentId: string; now?: Date }
): Promise<boolean> {
  const now = input.now ?? new Date();
  const updated = await tx.userVoucher.updateMany({
    where: {
      id: input.userVoucherId,
      status: UserVoucherStatus.RESERVED,
      paymentId: input.paymentId,
    },
    data: {
      status: UserVoucherStatus.USED,
      usedAt: now,
    },
  });

  if (updated.count === 1) {
    const uv = await tx.userVoucher.findUnique({
      where: { id: input.userVoucherId },
      select: { voucherId: true },
    });
    if (uv) {
      await tx.voucher.update({
        where: { id: uv.voucherId },
        data: { usedCount: { increment: 1 } },
      });
    }
    return true;
  }

  return false;
}

// Trả lại voucher đang bị giữ tạm (RESERVED) cho một giao dịch thanh toán
export async function releaseReservedVoucherInTx(
  tx: Prisma.TransactionClient,
  input: { userVoucherId: string; paymentId: string; now?: Date }
): Promise<boolean> {
  const now = input.now ?? new Date();
  const existing = await tx.userVoucher.findUnique({
    where: { id: input.userVoucherId },
    include: { voucher: { select: { endAt: true } } },
  });

  if (
    !existing ||
    existing.status !== UserVoucherStatus.RESERVED ||
    existing.paymentId !== input.paymentId
  ) {
    return false;
  }

  const nextStatus =
    now.getTime() > existing.voucher.endAt.getTime()
      ? UserVoucherStatus.EXPIRED
      : UserVoucherStatus.CLAIMED;

  const updated = await tx.userVoucher.updateMany({
    where: {
      id: input.userVoucherId,
      status: UserVoucherStatus.RESERVED,
      paymentId: input.paymentId,
    },
    data: {
      status: nextStatus,
      paymentId: null,
    },
  });

  return updated.count === 1;
}

function serializeVoucher(v: {
  id: string;
  code: string;
  title: string;
  discountType: string;
  discountValue: VndAmountInput;
  maxDiscountAmount: VndAmountInput | null;
  minOrderAmount: VndAmountInput;
  applicableTypes: string[];
  totalQuota: number;
  usedCount: number;
  perUserLimit: number;
  startAt: Date;
  endAt: Date;
  status: string;
  createdAt?: Date;
  updatedAt?: Date;
}) {
  return {
    id: v.id,
    code: v.code,
    title: v.title,
    discountType: v.discountType,
    discountValue: formatVndDecimal(v.discountValue) ?? '0',
    maxDiscountAmount: formatVndDecimal(v.maxDiscountAmount),
    minOrderAmount: formatVndDecimal(v.minOrderAmount) ?? '0',
    applicableTypes: v.applicableTypes,
    totalQuota: v.totalQuota,
    usedCount: v.usedCount,
    remainingQuota: Math.max(0, v.totalQuota - v.usedCount),
    perUserLimit: v.perUserLimit,
    startAt: v.startAt,
    endAt: v.endAt,
    status: v.status,
  };
}

export class VoucherService {
  constructor(private readonly db: PrismaClient = prisma) {}

  async listAvailableVouchers(userId: string, paymentType?: string, now: Date = new Date()) {
    const normalizedType = paymentType?.trim().toUpperCase();
    if (normalizedType) {
      if (normalizedType === 'WALLET_TRANSFER' || !APPLICABLE_PAYMENT_TYPE_SET.has(normalizedType)) {
        return [];
      }
    }

    const vouchers = await this.db.voucher.findMany({
      where: {
        status: VoucherStatus.ACTIVE,
        startAt: { lte: now },
        endAt: { gte: now },
      },
      include: {
        userVouchers: {
          where: { userId },
          select: { id: true, status: true },
        },
      },
      orderBy: [{ endAt: 'asc' }, { createdAt: 'desc' }],
    });

    const filtered = normalizedType
      ? vouchers.filter(
          (v) =>
            v.applicableTypes.length === 0 ||
            v.applicableTypes.map((t) => t.trim().toUpperCase()).includes(normalizedType)
        )
      : vouchers;

    return filtered.map((v) => ({
      ...serializeVoucher(v),
      isClaimedByMe: v.userVouchers.length > 0,
      claimedCountByMe: v.userVouchers.length,
    }));
  }

  // Xử lý nghiệp vụ thu thập voucher vài ví của user khi nhiều người cùng ấn
  async claimVoucher(userId: string, rawCode: string, now: Date = new Date()) {
    const code = rawCode.trim().toUpperCase();

    // 1. Mở transaction & khóa dữ liệu
    return await this.db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{
          id: string;
          code: string;
          status: VoucherStatus;
          startAt: Date;
          endAt: Date;
          totalQuota: number;
          usedCount: number;
          perUserLimit: number;
        }>
      >`
        SELECT "id", "code", "status", "startAt", "endAt", "totalQuota", "usedCount", "perUserLimit"
        FROM "Voucher"
        WHERE "code" = ${code}
        FOR UPDATE
      `;

      // 2. Kiểm tra tồn tại, trạng thái & thời hạn
      if (!rows || rows.length === 0) {
        throw createVoucherException(
          VOUCHER_ERROR_CODES.VOUCHER_NOT_FOUND,
          'Không tìm thấy mã voucher.'
        );
      }

      const voucher = rows[0];

      if (voucher.status !== VoucherStatus.ACTIVE) {
        throw createVoucherException(
          VOUCHER_ERROR_CODES.VOUCHER_NOT_APPLICABLE,
          'Voucher hiện đang tạm dừng.'
        );
      }

      if (now.getTime() < new Date(voucher.startAt).getTime()) {
        throw createVoucherException(
          VOUCHER_ERROR_CODES.VOUCHER_EXPIRED,
          'Voucher chưa đến thời gian thu thập.'
        );
      }
      if (now.getTime() > new Date(voucher.endAt).getTime()) {
        throw createVoucherException(
          VOUCHER_ERROR_CODES.VOUCHER_EXPIRED,
          'Voucher đã hết hạn sử dụng.'
        );
      }

      // 3. Kiểm tra tổng hạn mức phát hành (đã dùng / tối đa)
      const activeClaimCount = await tx.userVoucher.count({
        where: {
          voucherId: voucher.id,
          status: {
            in: [UserVoucherStatus.CLAIMED, UserVoucherStatus.RESERVED, UserVoucherStatus.USED],
          },
        },
      });

      // 4. Kiểm giới hạn nhận của riêng user
      if (activeClaimCount >= voucher.totalQuota || voucher.usedCount >= voucher.totalQuota) {
        throw createVoucherException(
          VOUCHER_ERROR_CODES.VOUCHER_OUT_OF_QUOTA,
          'Voucher đã hết lượt phát hành.'
        );
      }

      // Đếm mọi bản ghi UserVoucher của (userId, voucherId) kể cả USED/EXPIRED theo quy ước đã chốt
      const userClaimCount = await tx.userVoucher.count({
        where: {
          voucherId: voucher.id,
          userId,
        },
      });

      if (userClaimCount >= voucher.perUserLimit) {
        throw createVoucherException(
          VOUCHER_ERROR_CODES.VOUCHER_ALREADY_CLAIMED,
          'Bạn đã nhận đủ giới hạn cho voucher này.'
        );
      }

      // 6. Tạo bản ghi và trả kết quả
      const created = await tx.userVoucher.create({
        data: {
          userId,
          voucherId: voucher.id,
          status: UserVoucherStatus.CLAIMED,
        },
        include: { voucher: true },
      });

      return {
        id: created.id,
        userId: created.userId,
        voucherId: created.voucherId,
        status: created.status,
        paymentId: created.paymentId,
        claimedAt: created.claimedAt,
        usedAt: created.usedAt,
        voucher: serializeVoucher(created.voucher),
      };
    });
  }

  async listMyVouchers(
    userId: string,
    query: { status?: UserVoucherStatus; paymentType?: string; amount?: string } = {},
    now: Date = new Date()
  ) {
    // Cập nhật các voucher CLAIMED đã quá hạn thành EXPIRED ngay khi đọc
    await this.db.userVoucher.updateMany({
      where: {
        userId,
        status: UserVoucherStatus.CLAIMED,
        voucher: { endAt: { lt: now } },
      },
      data: { status: UserVoucherStatus.EXPIRED },
    });

    const userVouchers = await this.db.userVoucher.findMany({
      where: {
        userId,
        ...(query.status ? { status: query.status } : {}),
      },
      include: { voucher: true },
      orderBy: { claimedAt: 'desc' },
    });

    const shouldEvaluate = Boolean(query.paymentType && query.amount);
    const originalStr = shouldEvaluate
      ? normalizePositiveVndBigInt(query.amount!, 'amount').toString()
      : null;

    return userVouchers.map((uv) => {
      const effectiveStatus =
        uv.status === UserVoucherStatus.CLAIMED && uv.voucher.endAt.getTime() < now.getTime()
          ? UserVoucherStatus.EXPIRED
          : uv.status;

      const base = {
        id: uv.id,
        userId: uv.userId,
        voucherId: uv.voucherId,
        status: effectiveStatus,
        paymentId: uv.paymentId,
        claimedAt: uv.claimedAt,
        usedAt: uv.usedAt,
        voucher: serializeVoucher(uv.voucher),
      };

      if (!shouldEvaluate || !originalStr) {
        return base;
      }

      let evaluation: VoucherEligibilityResult;
      if (effectiveStatus === UserVoucherStatus.EXPIRED) {
        evaluation = {
          eligible: false,
          errorCode: VOUCHER_ERROR_CODES.VOUCHER_EXPIRED,
          reason: 'Voucher đã hết hạn sử dụng.',
          originalAmount: originalStr,
          discountAmount: '0',
          finalAmount: originalStr,
        };
      } else if (
        effectiveStatus === UserVoucherStatus.RESERVED ||
        effectiveStatus === UserVoucherStatus.USED
      ) {
        evaluation = {
          eligible: false,
          errorCode: VOUCHER_ERROR_CODES.VOUCHER_IN_USE,
          reason:
            effectiveStatus === UserVoucherStatus.USED
              ? 'Voucher đã được sử dụng.'
              : 'Voucher đang được sử dụng bởi giao dịch khác.',
          originalAmount: originalStr,
          discountAmount: '0',
          finalAmount: originalStr,
        };
      } else {
        evaluation = evaluateVoucherEligibility(uv.voucher, {
          amount: originalStr,
          paymentType: query.paymentType!,
          now,
        });
      }

      return {
        ...base,
        ...evaluation,
        evaluation,
      };
    });
  }

  // Kiểm tra voucher có đùng được cho đơn hàng hiên tjia không và tính số tiền được giảm, không làm thay đổi trạng thái trong database
  async previewVoucher(
    userId: string,
    input: { voucherCode: string; paymentType: string; amount: string },
    now: Date = new Date()
  ): Promise<VoucherEligibilityResult> {
    // Kiểm tra và chuyển hóa số tiền đầu vào
    const originalStr = normalizePositiveVndBigInt(input.amount, 'amount').toString();
    const code = input.voucherCode.trim().toUpperCase();

    const owned = await this.db.userVoucher.findMany({
      where: {
        userId,
        voucher: { code },
      },
      include: { voucher: true },
      orderBy: { claimedAt: 'desc' },
    });

    // Cô lập user tuyệt đối: không lộ sự tồn tại của UserVoucher thuộc user khác
    if (owned.length === 0) {
      throw createVoucherException(
        VOUCHER_ERROR_CODES.VOUCHER_NOT_FOUND,
        'Không tìm thấy voucher trong ví của bạn.'
      );
    }

    const selected = owned.find((uv) => uv.status === UserVoucherStatus.CLAIMED) ?? owned[0];

    if (
      selected.status === UserVoucherStatus.RESERVED ||
      selected.status === UserVoucherStatus.USED
    ) {
      return {
        eligible: false,
        errorCode: VOUCHER_ERROR_CODES.VOUCHER_IN_USE,
        reason:
          selected.status === UserVoucherStatus.USED
            ? 'Voucher đã được sử dụng.'
            : 'Voucher đang được sử dụng bởi giao dịch khác.',
        originalAmount: originalStr,
        discountAmount: '0',
        finalAmount: originalStr,
      };
    }

    if (selected.status === UserVoucherStatus.EXPIRED) {
      return {
        eligible: false,
        errorCode: VOUCHER_ERROR_CODES.VOUCHER_EXPIRED,
        reason: 'Voucher đã hết hạn sử dụng.',
        originalAmount: originalStr,
        discountAmount: '0',
        finalAmount: originalStr,
      };
    }

    return evaluateVoucherEligibility(selected.voucher, {
      amount: originalStr,
      paymentType: input.paymentType,
      now,
    });
  }

  // dùng để admin tạo một chương trình voucher mới
  async createAdminVoucher(input: {
    code: string;
    title: string;
    discountType: VoucherDiscountType | 'FIXED' | 'PERCENT';
    discountValue: string;
    maxDiscountAmount?: string | null;
    minOrderAmount?: string;
    applicableTypes?: string[];
    totalQuota: number;
    perUserLimit?: number;
    startAt: string | Date;
    endAt: string | Date;
  }) {
    // 1. Chuẩn hóa mã & kiểm tra thời gian hiệu lực
    const code = input.code.trim().toUpperCase();
    const startAt = toDate(input.startAt);
    const endAt = toDate(input.endAt);
    if (endAt.getTime() <= startAt.getTime()) {
      throw new DomainException(400, 'VALIDATION_ERROR', 'endAt phải lớn hơn startAt.');
    }

    // 2. Chuẩn hóa & và kiểm tra loại giao dịch áp dụng
    // Không cho chuyển tiền P2P dùng được dùng voucher
    const applicableTypes = Array.from(
      new Set((input.applicableTypes ?? []).map((t) => t.trim().toUpperCase()).filter(Boolean))
    );
    if (applicableTypes.some((t) => t === 'WALLET_TRANSFER' || !APPLICABLE_PAYMENT_TYPE_SET.has(t))) {
      throw new DomainException(
        400,
        'VALIDATION_ERROR',
        'applicableTypes không được chứa WALLET_TRANSFER và chỉ chấp nhận loại giao dịch hợp lệ.'
      );
    }

    // 3. Tạo bản ghi voucher trong Database
    try {
      const created = await this.db.voucher.create({
        data: {
          code,
          title: input.title.trim(),
          discountType: input.discountType,
          discountValue: input.discountValue,
          maxDiscountAmount: input.maxDiscountAmount ?? null,
          minOrderAmount: input.minOrderAmount ?? '0',
          applicableTypes,
          totalQuota: input.totalQuota,
          perUserLimit: input.perUserLimit ?? 1,
          startAt,
          endAt,
          status: VoucherStatus.ACTIVE,
        },
      });

      return {
        ...serializeVoucher(created),
        stats: {
          claimedCount: 0,
          reservedCount: 0,
          usedCount: 0,
          expiredCount: 0,
        },
      };
    } catch (err: any) {
      if (err?.code === 'P2002') {
        throw new DomainException(
          409,
          'VOUCHER_CODE_ALREADY_EXISTS',
          `Mã voucher ${code} đã tồn tại.`
        );
      }
      throw err;
    }
  }

  // Lấy danh sách tất cả voucher cho trang quản trị kèm sô liệu thống kê tình trạng sử dụng của từng voucher
  async listAdminVouchers(filter: { status?: VoucherStatus; search?: string } = {}) {
    // 1. Lọc & tìm kiếm voucher
    const search = filter.search?.trim();
    const vouchers = await this.db.voucher.findMany({
      where: {
        ...(filter.status ? { status: filter.status } : {}),
        ...(search
          ? {
              OR: [
                { code: { contains: search, mode: 'insensitive' } },
                { title: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        userVouchers: {
          select: { status: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    // 2. Đếm thống kê theo từng trạng thái.
    return vouchers.map((v) => {
      let claimedCount = 0;
      let reservedCount = 0;
      let usedCount = 0;
      let expiredCount = 0;
      for (const uv of v.userVouchers) {
        if (uv.status === UserVoucherStatus.CLAIMED) claimedCount++;
        else if (uv.status === UserVoucherStatus.RESERVED) reservedCount++;
        else if (uv.status === UserVoucherStatus.USED) usedCount++;
        else if (uv.status === UserVoucherStatus.EXPIRED) expiredCount++;
      }

      // 3. Trả danh sách chuẩn hóa
      return {
        ...serializeVoucher(v),
        claimedCount,
        reservedCount,
        expiredCount,
        stats: {
          claimedCount,
          reservedCount,
          usedCount,
          expiredCount,
        },
      };
    });
  }

  // Dùng để cập nhật trạng thái voucher
  async updateAdminVoucherStatus(id: string, status: VoucherStatus) {
    const existing = await this.db.voucher.findUnique({ where: { id } });
    if (!existing) {
      throw createVoucherException(
        VOUCHER_ERROR_CODES.VOUCHER_NOT_FOUND,
        'Không tìm thấy voucher.'
      );
    }

    const updated = await this.db.voucher.update({
      where: { id },
      data: { status },
    });

    return serializeVoucher(updated);
  }
}
