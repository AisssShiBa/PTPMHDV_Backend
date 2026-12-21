import { z } from 'zod'

export const PHONE_REGEX = /^0\d{9}$/
export const GMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@gmail\.com$/i

export const signUpSchema = z.object({
  phone: z
    .string()
    .trim()
    .regex(PHONE_REGEX, 'Số điện thoại phải gồm đúng 10 chữ số và bắt đầu bằng số 0'),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Email không hợp lệ')
    .regex(GMAIL_REGEX, 'Vui lòng sử dụng địa chỉ @gmail.com'),
  password: z.string().min(6, 'Mật khẩu phải có ít nhất 6 ký tự').max(128, 'Mật khẩu tối đa 128 ký tự'),
  username: z.string().trim().min(3, 'Tên đăng nhập phải có ít nhất 3 ký tự').max(50, 'Tên đăng nhập tối đa 50 ký tự'),
  firstName: z.string().trim().min(1, 'Tên là bắt buộc').max(50, 'Tên tối đa 50 ký tự'),
  lastName: z.string().trim().min(1, 'Họ là bắt buộc').max(50, 'Họ tối đa 50 ký tự')
})

export type SignUpInput = z.infer<typeof signUpSchema>

export const signInSchema = z.object({
  username: z
    .string()
    .trim()
    .min(1, 'Số điện thoại hoặc tên đăng nhập là bắt buộc')
    .max(50, 'Số điện thoại hoặc tên đăng nhập không được vượt quá 50 ký tự'),
  password: z.string().min(1, 'Mật khẩu là bắt buộc').max(128, 'Mật khẩu không được vượt quá 128 ký tự'),
  platform: z.enum(['web', 'mobile']).optional()
})

export type SignInInput = z.infer<typeof signInSchema>

export const refreshSchema = z.object({
  refreshToken: z.string().optional()
})

export type RefreshInput = z.infer<typeof refreshSchema>
