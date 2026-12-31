import { z } from 'zod';

export const amountSchema = z.string()
  .refine((val) => !isNaN(Number(val)) && isFinite(Number(val)), {
    message: "amount phải là một số hợp lệ"
  })
  .refine((val) => Number(val) > 0, {
    message: "amount phải lớn hơn 0"
  })
  .refine((val) => {
    const parts = val.split('.');
    return !parts[1] || parts[1].length <= 2;
  }, {
    message: "amount chỉ được tối đa 2 chữ số thập phân"
  });

export const ownerIdParamSchema = z.object({
  params: z.object({
    userId: z.string().uuid({ message: "userId phải là định dạng UUID hợp lệ" }),
  }),
});

export const ownerTypeQuerySchema = z.object({
  query: z.object({
    ownerType: z.enum(['USER', 'MERCHANT', 'SYSTEM'], {
      message: "ownerType không hợp lệ (chỉ nhận USER, MERCHANT, SYSTEM)"
    }).optional(),
  }),
});

export const createWalletSchema = z.object({
  body: z.object({
    userId: z.string()
      .uuid({ message: "userId phải là định dạng UUID hợp lệ" }),
    ownerType: z.enum(['USER', 'MERCHANT', 'SYSTEM'], {
      message: "ownerType không hợp lệ (chỉ nhận USER, MERCHANT, SYSTEM)"
    }).optional(),
    currency: z.enum(['VND'], {
      message: "Hệ thống chỉ hỗ trợ loại tiền tệ là VND"
    }).optional(),
  }),
});

export const holdSchema = ownerIdParamSchema.merge(ownerTypeQuerySchema).merge(z.object({
  body: z.object({
    amount: amountSchema,
    referenceId: z.string(),
    expiresAt: z.string(),
    destinationUserId: z.string().uuid().optional(),
    destinationOwnerType: z.enum(['USER', 'MERCHANT', 'SYSTEM']).optional(),
  }),
}));

export const nonNegativeAmountSchema = z.string()
  .refine((val) => /^\d+(?:\.\d{1,2})?$/.test(val), {
    message: "subsidyAmount phải là số không âm và tối đa 2 chữ số thập phân"
  });

export const referenceSchema = ownerIdParamSchema.merge(ownerTypeQuerySchema).merge(z.object({
  body: z.object({
    referenceId: z.string(),
  }),
}));

export const captureSchema = ownerIdParamSchema.merge(ownerTypeQuerySchema).merge(z.object({
  body: z.object({
    referenceId: z.string().min(1, 'referenceId is required'),
    subsidyAmount: nonNegativeAmountSchema.optional(),
  }),
}));

export const promoSettleSchema = z.object({
  body: z.object({
    referenceId: z.string().min(1, 'referenceId is required'),
    amount: amountSchema,
    destinationUserId: z.string().uuid().optional(),
    destinationOwnerType: z.enum(['MERCHANT', 'SYSTEM']).optional(),
    note: z.string().max(500).optional(),
  }),
});

export const promoRefundSchema = z.object({
  body: z.object({
    referenceId: z.string().min(1, 'referenceId is required'),
    originalReferenceId: z.string().min(1, 'originalReferenceId is required'),
    amount: amountSchema,
    destinationUserId: z.string().uuid().optional(),
    destinationOwnerType: z.enum(['MERCHANT', 'SYSTEM']).optional(),
    note: z.string().max(500).optional(),
  }),
});

export const extendSchema = ownerIdParamSchema.merge(ownerTypeQuerySchema).merge(z.object({
  body: z.object({
    referenceId: z.string(),
    expiresAt: z.string().refine((value) => !Number.isNaN(new Date(value).getTime()), {
      message: "expiresAt phải là một thời điểm hợp lệ"
    }),
  }),
}));

export const transferSchema = ownerIdParamSchema.merge(z.object({
  body: z.object({
    toUserId: z.string(),
    fromOwnerType: z.enum(['USER', 'MERCHANT', 'SYSTEM']).optional(),
    toOwnerType: z.enum(['USER', 'MERCHANT', 'SYSTEM']).optional(),
    amount: amountSchema,
    referenceId: z.string(),
    note: z.string().max(500).optional(),
  }),
}));

export const creditDebitSchema = ownerIdParamSchema.merge(ownerTypeQuerySchema).merge(z.object({
  body: z.object({
    amount: amountSchema,
    referenceId: z.string(),
    transferType: z.enum(['TOPUP', 'PAYMENT', 'REFUND', 'P2P_TRANSFER', 'ADJUSTMENT'], {
      message: "transferType không hợp lệ"
    }).optional(),
    systemCode: z.enum(['MAIN', 'FEE', 'CLEARING_TOPUP', 'SETTLEMENT', 'PROMO']).optional(),
    note: z.string().max(500).optional(),
  }),
}));

export const historyQuerySchema = ownerIdParamSchema.merge(z.object({
  query: z.object({
    from: z.string().optional(),
    to: z.string().optional(),
    page: z.string().transform(Number).optional(),
    limit: z.string().transform(Number).optional(),
    ownerType: z.string().optional(),
  }),
}));

export const refundSchema = ownerIdParamSchema.merge(ownerTypeQuerySchema).merge(z.object({
  body: z.object({
    referenceId: z.string().min(1, 'referenceId is required'),
    originalReferenceId: z.string().min(1, 'originalReferenceId is required'),
    amount: amountSchema,
  }),
}));
