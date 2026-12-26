import { z } from 'zod';

const optionalAmountString = z
  .string()
  .trim()
  .refine(
    (val) => {
      if (!/^[1-9]\d{0,17}(?:\.00)?$/.test(val)) return false;
      const intPart = val.endsWith('.00') ? val.slice(0, -3) : val;
      return BigInt(intPart) > 0n;
    },
    {
      message: 'amount phải là chuỗi số nguyên dương VND (tối đa 18 chữ số nguyên, tùy chọn .00)',
    }
  );

export const listAvailableVouchersSchema = z.object({
  query: z.object({
    paymentType: z.string().trim().min(1).max(50).optional(),
  }),
});

export const claimVoucherSchema = z.object({
  params: z.object({
    code: z
      .string({ message: 'Mã voucher là bắt buộc' })
      .trim()
      .min(1, 'Mã voucher không được để trống')
      .max(50, 'Mã voucher tối đa 50 ký tự'),
  }),
});

export const listMyVouchersSchema = z.object({
  query: z.object({
    status: z.enum(['CLAIMED', 'RESERVED', 'USED', 'EXPIRED']).optional(),
    paymentType: z.string().trim().min(1).max(50).optional(),
    amount: optionalAmountString.optional(),
  }),
});

export const previewVoucherSchema = z.object({
  body: z
    .object({
      voucherCode: z
        .string({ message: 'voucherCode là bắt buộc' })
        .trim()
        .min(1, 'voucherCode không được để trống')
        .max(50, 'voucherCode tối đa 50 ký tự'),
      paymentType: z
        .string({ message: 'paymentType là bắt buộc' })
        .trim()
        .min(1, 'paymentType không được để trống')
        .max(50, 'paymentType tối đa 50 ký tự'),
      amount: optionalAmountString,
    })
    .strict(),
});
