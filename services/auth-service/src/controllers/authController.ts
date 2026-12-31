import { Request, Response } from 'express'
import { AuthService } from '../services/authService'
import { success } from '../utils/response'
import { asyncHandler, AppError } from '../utils/errors'
import type { RequestWithContext } from '../middlewares/authenticateServiceRequest'
import { env } from '../config/env'

const REFRESH_TOKEN_MAX_AGE = 14 * 24 * 60 * 60 * 1000 // 14 ngày

/**
 * Cấu hình Cookie đồng nhất cho Refresh Token trên Web Client.
 * Hỗ trợ cả trường hợp Gateway chạy sau HTTPS tunnel (x-forwarded-proto=https).
 */
const getCookieOptions = (req: Request) => {
  const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase()
  const isHttps = env.isProduction || req.secure || forwardedProto === 'https'
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: (isHttps ? 'none' : 'lax') as 'none' | 'lax',
    path: '/api/auth',
    maxAge: REFRESH_TOKEN_MAX_AGE
  }
}

/**
 * Nhận diện nền tảng Client gửi request (Web vs Mobile App)
 * Ưu tiên: Header 'x-client-platform' -> Request Body 'platform'
 */
const isMobileClient = (req: Request): boolean => {
  const headerPlatform = req.headers['x-client-platform']
  if (typeof headerPlatform === 'string' && headerPlatform.toLowerCase() === 'mobile') {
    return true
  }
  if (typeof req.body?.platform === 'string' && req.body.platform.toLowerCase() === 'mobile') {
    return true
  }
  return false
}

/**
 * Trích xuất Refresh Token linh hoạt hỗ trợ đa nền tảng:
 * - Web: Đọc từ HTTP-Only Cookie
 * - Mobile: Đọc từ JSON Request Body hoặc Custom Header
 */
const extractRefreshToken = (req: Request): string | undefined => {
  const fromCookie = req.cookies?.refreshToken
  if (typeof fromCookie === 'string' && fromCookie.trim().length > 0) {
    return fromCookie.trim()
  }

  const fromBody = req.body?.refreshToken
  if (typeof fromBody === 'string' && fromBody.trim().length > 0) {
    return fromBody.trim()
  }

  const fromHeader = req.headers['x-refresh-token']
  if (typeof fromHeader === 'string' && fromHeader.trim().length > 0) {
    return fromHeader.trim()
  }

  return undefined
}

/**
 * 1. Đăng ký tài khoản: gửi email chứa nút "Xác nhận tài khoản"
 */
export const signUp = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
  const originHeader = req.get('origin') || req.get('referer')
  const result = await AuthService.signUp(req.body, originHeader)
  return success(res, 200, result, result.message)
})

/**
 * 1b. Xác nhận nút trong email để hoàn tất tạo tài khoản
 */
export const verifySignUpEmail = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
  const result = await AuthService.verifySignUpEmail(req.body)
  return success(res, 201, result, result.message)
})

/**
 * 2. Đăng nhập tài khoản (Hỗ trợ phân luồng Web vs Mobile)
 * - Web: Lưu Refresh Token vào HTTP-Only Cookie an toàn chống XSS
 * - Mobile: Trả Refresh Token trực tiếp trong JSON Response Body để lưu vào SecureStore / KeyChain
 */
export const signIn = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
  const result = await AuthService.signIn(req.body)
  const isMobile = isMobileClient(req)

  if (!isMobile) {
    // Web: Set HTTP-Only Cookie
    res.cookie('refreshToken', result.refreshToken, getCookieOptions(req))
  }

  return success(
    res,
    200,
    {
      accessToken: result.accessToken,
      // Mobile: Bổ sung refreshToken vào body
      ...(isMobile ? { refreshToken: result.refreshToken } : {}),
      user: result.user
    },
    'Đăng nhập thành công'
  )
})

/**
 * 3. Làm mới Access Token (Kèm xoay vòng Refresh Token - RTR)
 * - Hỗ trợ nhận refreshToken từ Cookie (Web) hoặc Body/Header (Mobile)
 * - Nếu là Mobile: Trả refreshToken mới được xoay vòng trong JSON Body
 */
export const refresh = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
  const rawRefreshToken = extractRefreshToken(req)
  const result = await AuthService.refresh(rawRefreshToken)
  const isMobile = isMobileClient(req)

  if (!isMobile) {
    // Web: Cập nhật lại Cookie với Refresh Token mới được xoay vòng
    res.cookie('refreshToken', result.refreshToken, getCookieOptions(req))
  }

  return success(
    res,
    200,
    {
      accessToken: result.accessToken,
      // Mobile: Cung cấp refreshToken xoay vòng mới qua Body
      ...(isMobile ? { refreshToken: result.refreshToken } : {}),
      user: result.user
    },
    'Làm mới token thành công'
  )
})

/**
 * 4. Đăng xuất tài khoản và thu hồi session
 */
export const signOut = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
  const rawRefreshToken = extractRefreshToken(req)
  await AuthService.signOut(rawRefreshToken)

  const isMobile = isMobileClient(req)
  if (!isMobile) {
    // Web: Xóa cookie với chính xác các tùy chọn như lúc tạo
    const cookieOpts = getCookieOptions(req)
    res.clearCookie('refreshToken', {
      httpOnly: cookieOpts.httpOnly,
      secure: cookieOpts.secure,
      sameSite: cookieOpts.sameSite,
      path: cookieOpts.path
    })
  }

  return success(res, 200, null, 'Đăng xuất thành công')
})

/**
 * 5. Quên mật khẩu: gửi mã xác nhận 6 ký tự (chữ + số) về email
 */
export const forgotPassword = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
  const result = await AuthService.forgotPassword(req.body)
  return success(res, 200, result, result.message)
})

/**
 * 6. Đặt lại mật khẩu bằng mã xác nhận 6 ký tự từ email
 */
export const resetPassword = asyncHandler(async (req: Request, res: Response): Promise<Response> => {
  const result = await AuthService.resetPassword(req.body)
  return success(res, 200, result, result.message)
})

/**
 * 7. Đổi mật khẩu ở trang Hồ sơ bằng mã PIN 6 số
 */
export const changePassword = asyncHandler(async (req: RequestWithContext, res: Response): Promise<Response> => {
  const userId = req.auth?.userId || (req.isInternalCall ? req.internalUserId : undefined)
  if (!userId) {
    throw new AppError(401, 'UNAUTHORIZED', 'Chưa đăng nhập hoặc không thể xác thực danh tính người dùng')
  }
  const result = await AuthService.changePasswordByPin(userId, req.body)
  return success(res, 200, result, result.message)
})
