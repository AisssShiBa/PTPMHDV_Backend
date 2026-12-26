import { z } from 'zod';
import { VOUCHER_APPLICABLE_PAYMENT_TYPES } from '../services/voucher.service';

const APPLICABLE_TYPE_SET = new Set<string>(VOUCHER_APPLICABLE_PAYMENT_TYPES);

const positiveVndSchema = z
  .union([z.string(), z.number().int().positive()])
  .transform((v) => String(v).trim())
  .refine((val) => /^[1-9]\d{0,17}(?:\.00)?$/.test(val), {
    message: 'Số tiền VND phải là số nguyên dương hợp lệ',
  });

const nonNegativeVndSchema = z
  .union([z.string(), z.number().int().nonnegative()])
  .transform((v) => String(v).trim())
  .refine((val) => /^(?:0|[1-9]\d{0,17})(?:\.00)?$/.test(val), {
    message: 'Số tiền tối thiểu VND phải là số nguyên không âm hợp lệ',
  });

const discountValueInputSchema = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim());

const isoDateStringSchema = z
  .string({ message: 'Thời gian phải là chuỗi ISO datetime hợp lệ' })
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), {
    message: 'Định dạng thời gian ISO không hợp lệ',
  });

export const createAdminVoucherSchema = z.object({
  body: z
    .object({
      code: z
        .string({ message: 'code là bắt buộc' })
        .trim()
        .min(2, 'Mã voucher phải có ít nhất 2 ký tự')
        .max(50, 'Mã voucher tối đa 50 ký tự')
        .regex(/^[A-Za-z0-9_-]+$/, 'Mã voucher chỉ được chứa chữ cái, chữ số, dấu gạch dưới hoặc gạch ngang')
        .transform((v) => v.toUpperCase()),
      title: z
        .string({ message: 'title là bắt buộc' })
        .trim()
        .min(1, 'Tiêu đề voucher không được để trống')
        .max(255, 'Tiêu đề voucher tối đa 255 ký tự'),
      discountType: z.enum(['FIXED', 'PERCENT']),
      discountValue: discountValueInputSchema,
      maxDiscountAmount: positiveVndSchema.nullable().optional(),
      minOrderAmount: nonNegativeVndSchema.optional().default('0'),
      applicableTypes: z
        .array(z.string().trim().min(1))
        .optional()
        .default([])
        .transform((arr) => Array.from(new Set(arr.map((t) => t.toUpperCase()))))
        .refine(
          (arr) => arr.every((t) => t !== 'WALLET_TRANSFER' && APPLICABLE_TYPE_SET.has(t)),
          {
            message:
              'applicableTypes không được chứa WALLET_TRANSFER và chỉ chấp nhận các loại giao dịch hợp lệ',
          }
        ),
      totalQuota: z.number().int('totalQuota phải là số nguyên').min(1, 'totalQuota phải >= 1'),
      perUserLimit: z
        .number()
        .int('perUserLimit phải là số nguyên')
        .min(1, 'perUserLimit phải >= 1')
        .optional()
        .default(1),
      startAt: isoDateStringSchema,
      endAt: isoDateStringSchema,
    })
    .strict()
    .superRefine((data, ctx) => {
      if (data.discountType === 'FIXED') {
        if (!/^[1-9]\d{0,17}(?:\.00)?$/.test(data.discountValue)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['discountValue'],
            message: 'Với loại FIXED, discountValue phải là số nguyên dương VND',
          });
        }
      } else {
        const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(data.discountValue);
        if (!match) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['discountValue'],
            message: 'Với loại PERCENT, discountValue phải là số phần trăm hợp lệ (tối đa 2 chữ số thập phân)',
          });
        } else {
          const basisPoints = BigInt(match[1]) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'));
          if (basisPoints <= 0n || basisPoints > 10000n) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['discountValue'],
              message: 'Phần trăm giảm giá phải lớn hơn 0 và không vượt quá 100',
            });
          }
        }
      }

      if (Date.parse(data.endAt) <= Date.parse(data.startAt)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['endAt'],
          message: 'endAt phải lớn hơn startAt',
        });
      }
    }),
});

export const listAdminVouchersSchema = z.object({
  query: z.object({
    status: z.enum(['ACTIVE', 'PAUSED']).optional(),
    search: z.string().trim().max(100).optional(),
  }),
});

export const updateAdminVoucherStatusSchema = z.object({
  params: z.object({
    id: z.string().uuid('id voucher phải là UUID hợp lệ'),
  }),
  body: z
    .object({
      status: z.enum(['ACTIVE', 'PAUSED']),
    })
    .strict(),
});
