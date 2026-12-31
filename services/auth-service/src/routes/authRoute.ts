import express from 'express'
import {
  signUp,
  verifySignUpEmail,
  signIn,
  refresh,
  signOut,
  forgotPassword,
  resetPassword,
  changePassword
} from '../controllers/authController'
import { authenticateServiceRequest } from '../middlewares/authenticateServiceRequest'
import { validateRequest } from '../middlewares/validateRequest'
import { rateLimiter } from '../middlewares/rateLimiter'
import {
  signUpSchema,
  verifySignUpEmailSchema,
  signInSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordByPinSchema
} from '../validations/authValidation'

const router = express.Router()

// 1. Đăng ký tài khoản: gửi email chứa nút xác nhận tài khoản
router.post(
  '/signup',
  rateLimiter(15 * 60 * 1000, 30),
  validateRequest(signUpSchema),
  signUp
)

// 1b. Xác nhận tài khoản từ nút trong email để tạo tài khoản
router.post(
  '/signup/verify',
  rateLimiter(15 * 60 * 1000, 30),
  validateRequest(verifySignUpEmailSchema),
  verifySignUpEmail
)

// 2. Đăng nhập hệ thống (Có giới hạn tần suất và validate dữ liệu)
router.post(
  '/signin',
  rateLimiter(15 * 60 * 1000, 30),
  validateRequest(signInSchema),
  signIn
)

// 3. Làm mới Access Token
router.post('/refresh', refresh)

// 4. Đăng xuất tài khoản
router.post('/signout', signOut)

// 5. Quên mật khẩu - gửi mã 6 ký tự (chữ + số) về email
router.post(
  '/forgot-password',
  rateLimiter(15 * 60 * 1000, 10),
  validateRequest(forgotPasswordSchema),
  forgotPassword
)

// 6. Đặt lại mật khẩu bằng mã 6 ký tự từ email
router.post(
  '/reset-password',
  rateLimiter(15 * 60 * 1000, 15),
  validateRequest(resetPasswordSchema),
  resetPassword
)

// 7. Đổi mật khẩu ở trang Hồ sơ chỉ cần mã PIN 6 số
router.post(
  '/change-password',
  authenticateServiceRequest,
  rateLimiter(15 * 60 * 1000, 15),
  validateRequest(changePasswordByPinSchema),
  changePassword
)

export default router
