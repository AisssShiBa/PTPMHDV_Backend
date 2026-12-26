import { z } from 'zod';

export const checkoutSchema = z.object({
  body: z.object({
    amount: z.string({
      message: "amount là bắt buộc và phải là một chuỗi"
    })
      .refine((val) => !isNaN(Number(val)) && isFinite(Number(val)), {
        message: "amount phải là một số hợp lệ"
      })
      .refine((val) => Number(val) > 0, {
        message: "amount phải lớn hơn 0"
      })
      .refine((val) => {
        const parts = val.toString().split('.');
        return !parts[1] || parts[1].length <= 2;
      }, {
        message: "amount chỉ được tối đa 2 chữ số thập phân"
      }),
    type: z.enum(['CARD_TOPUP', 'BUS_TICKET', 'MOVIE_TICKET', 'TRAIN_TICKET', 'WALLET_TRANSFER', 'PHONE_TOPUP', 'BILL_PAYMENT']),
    referenceId: z.string().optional(),
    destinationUserId: z.string().uuid({ message: "destinationUserId phải là UUID hợp lệ" }).optional(),
    destinationOwnerType: z.enum(['USER', 'MERCHANT', 'SYSTEM']).optional().default('USER'),
    callbackTopic: z.string().max(100).optional().default('finvault.events'),
    idempotencyKey: z.string().min(1).max(255).optional(),
    voucherCode: z.string().trim().min(1).max(50).optional(),
  }),
});

export const paramIdSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid UUID format'),
  }),
});

export const paginationSchema = z.object({
  query: z.object({
    userId: z.string().optional(),
    type: z.string().optional(),
    status: z.string().optional(),
  }),
});

export const p2pQuoteSchema = z.object({
  body: z.object({
    destinationUserId: z.string({ message: "destinationUserId là bắt buộc" }).uuid({ message: "destinationUserId phải là UUID hợp lệ" }),
    destinationOwnerType: z.enum(['USER', 'MERCHANT', 'SYSTEM']).optional().default('USER'),
    amount: z.union([
      z.string({ message: "amount là bắt buộc" })
        .refine((val) => !isNaN(Number(val)) && isFinite(Number(val)) && Number(val) > 0, {
          message: "amount phải là một số hợp lệ lớn hơn 0"
        })
        .refine((val) => {
          const parts = val.toString().split('.');
          return !parts[1] || parts[1].length <= 2;
        }, {
          message: "amount chỉ được tối đa 2 chữ số thập phân"
        }),
      z.number({ message: "amount là bắt buộc" })
        .positive({ message: "amount phải lớn hơn 0" })
        .refine((val) => {
          const parts = val.toString().split('.');
          return !parts[1] || parts[1].length <= 2;
        }, {
          message: "amount chỉ được tối đa 2 chữ số thập phân"
        })
        .transform(String)
    ])
  })
});

export const p2pCheckoutSchema = z.object({
  headers: z.object({
    'idempotency-key': z.string({
      message: "Header 'Idempotency-Key' là bắt buộc"
    }).min(1, "Header 'Idempotency-Key' không được để trống")
  }).passthrough(),
  body: z.object({
    destinationUserId: z.string({
      message: "destinationUserId là bắt buộc"
    }).uuid({ message: "destinationUserId phải là UUID hợp lệ" }),
    destinationOwnerType: z.enum(['USER', 'MERCHANT', 'SYSTEM']).optional().default('USER'),
    amount: z.string({
      message: "amount là bắt buộc và phải là một chuỗi số"
    })
      .refine((val) => !isNaN(Number(val)) && isFinite(Number(val)) && Number(val) > 0, {
        message: "amount phải là số hợp lệ lớn hơn 0"
      })
      .refine((val) => {
        const parts = val.split('.');
        return !parts[1] || parts[1].length <= 2;
      }, {
        message: "amount chỉ được tối đa 2 chữ số thập phân"
      }),
    note: z.string().max(255).optional(),
  })
});

export const merchantCheckoutSchema = z.object({
  headers: z.object({
    'idempotency-key': z.string({
      message: "Header 'Idempotency-Key' là bắt buộc"
    }).trim().min(1, "Header 'Idempotency-Key' không được để trống").max(255)
  }).passthrough(),
  body: z.object({
    qrToken: z.string({
      message: "qrToken là bắt buộc"
    }).trim().min(1, "qrToken không được để trống").max(2048),
    amount: z.string({
      message: "amount là bắt buộc và phải là chuỗi số nguyên dương VND"
    })
      .trim()
      .refine((val) => {
        if (!/^[1-9]\d{0,17}(?:\.00)?$/.test(val)) return false;
        const intPart = val.endsWith('.00') ? val.slice(0, -3) : val;
        return BigInt(intPart) > 0n;
      }, {
        message: "amount phải là chuỗi số nguyên dương VND (tối đa 18 chữ số nguyên, tùy chọn .00)"
      }),
    note: z.string().max(255).optional(),
    voucherCode: z.string().trim().min(1).max(50).optional(),
  }).strict(),
});
