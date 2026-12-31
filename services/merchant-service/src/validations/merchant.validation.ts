import { z } from 'zod'
import { idParams, pageQuery } from './common'
const status = z.enum(['PENDING', 'APPROVED', 'REJECTED'])
const fields = {
  businessName: z.string().trim().min(1).max(200),
  taxId: z.string().trim().min(1).max(50).nullable().optional(),
  bankAccount: z.string().trim().min(1).max(100).nullable().optional()
}
export const registerMerchantSchema = z.object({ body: z.object({ ...fields, ownerId: z.string().uuid().optional() }).strict() })
export const updateMerchantSchema = z.object({ params: idParams, body: z.object({
  ...fields, businessName: fields.businessName.optional()
}).strict().refine(value => Object.keys(value).length > 0, 'At least one field is required') })
export const updateMerchantStatusSchema = z.object({ params: idParams, body: z.object({ status }).strict() })
export const listMerchantsSchema = z.object({ query: pageQuery.extend({ status: status.optional() }) })

const outletParams = z.object({ id: z.string().uuid(), outletId: z.string().uuid() })
// The QR canonical form is pipe-delimited, so a code may never contain the separator.
const outletCode = z.string().trim().min(3).max(64).regex(/^[A-Za-z0-9_-]+$/, 'Code may only contain letters, digits, hyphen and underscore')
export const createOutletSchema = z.object({ params: idParams, body: z.object({
  name: z.string().trim().min(1).max(200),
  code: outletCode
}).strict() })
export const listOutletsSchema = z.object({ params: idParams, query: pageQuery })
export const getOutletQrSchema = z.object({ params: outletParams })
export const verifyOutletQrSchema = z.object({
  body: z.object({
    token: z.string().trim().min(1).max(2048).regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/, 'Invalid QR token format')
  }).strict()
})
export const resolveOutletQrSchema = z.object({
  body: z.object({
    token: z.string().trim().min(1, 'QR token is required').max(2048)
  }).strict()
})

const apiKeyParams = z.object({ id: z.string().uuid(), keyId: z.string().uuid() })
export const createApiKeySchema = z.object({ params: idParams })
export const revokeApiKeySchema = z.object({ params: apiKeyParams })

export const updateSettlementConfigSchema = z.object({
  params: idParams,
  body: z.object({
    autoSettleEnabled: z.boolean().optional(),
    autoSettleHour: z.number().int().min(0).max(23).optional(),
    bankAccount: z.string().trim().min(6, 'Số tài khoản ngân hàng tối thiểu 6 ký tự').max(100).nullable().optional()
  }).strict().refine((value) => Object.keys(value).length > 0, 'Cần ít nhất một trường để cập nhật')
})

export const withdrawMerchantSchema = z.object({
  params: idParams,
  body: z.object({
    amount: z.string().trim().regex(/^[1-9]\d{0,11}$/, 'Số tiền rút phải là số nguyên dương VND'),
    destinationType: z.enum(['PERSONAL_WALLET', 'BANK_ACCOUNT']),
    bankName: z.string().trim().min(2).max(100).optional(),
    bankBin: z.string().trim().regex(/^\d{6}$/, 'Mã BIN ngân hàng phải gồm đúng 6 chữ số').optional(),
    bankAccount: z.string().trim().min(6, 'Số tài khoản ngân hàng tối thiểu 6 ký tự').max(50).optional(),
    pin: z.string().trim().regex(/^\d{6}$/, 'Mã PIN giao dịch phải gồm đúng 6 chữ số')
  }).strict()
})
