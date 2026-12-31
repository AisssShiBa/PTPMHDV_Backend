import bcrypt from 'bcrypt'
import crypto from 'crypto'
import jwt from 'jsonwebtoken'
import { prisma } from '../config/prisma'
import { env } from '../config/env'
import { redisClient } from '../config/redis'
import { AppError } from '../utils/errors'
import { sendPasswordResetEmail, sendSignUpVerificationEmail } from '../utils/mailer'
import { generateAlphanumericResetCode } from '../utils/resetCode'
import {
  SendSignUpCodeInput,
  SignUpInput,
  SignInInput,
  ForgotPasswordInput,
  ResetPasswordInput,
  ChangePasswordByPinInput
} from '../validations/authValidation'

const ACCESS_TOKEN_EXPIRATION = '15m'
const REFRESH_TOKEN_EXPIRATION_MS = 14 * 24 * 60 * 60 * 1000 // 14 ngày
const RESET_CODE_TTL_SECONDS = 10 * 60 // 10 phút
const RESET_CODE_MAX_ATTEMPTS = 5
const PIN_MAX_FAILED_ATTEMPTS = 5
const PIN_LOCKOUT_DURATION_MS = 30 * 60 * 1000

export { generateAlphanumericResetCode }

const resetKeyForEmail = (email: string): string =>
  `pwdreset:${hashToken(email.trim().toLowerCase())}`

const signUpVerifyKeyForEmail = (email: string): string =>
  `signupverify:${hashToken(email.trim().toLowerCase())}`

// Chuỗi bcrypt hash giả lập để bảo vệ Constant-Time chống Timing Attack khi user không tồn tại
const DUMMY_BCRYPT_HASH = '$2b$10$e8wz7902EwB6u5kCj81HDeP78F1G7N8tqgVn5vV.5N4Cq3wE2bH2S'

/**
 * Hàm băm SHA-256 dùng để lưu trữ Refresh Token an toàn trong Database
 */
const hashToken = (token: string): string => {
  return crypto.createHash('sha256').update(token).digest('hex')
}

export const AuthService = {
  /**
   * 0. Gửi mã xác thực email 6 ký tự (chữ & số) trước khi đăng ký
   */
  sendSignUpEmailCode: async (input: SendSignUpCodeInput) => {
    const email = input.email.trim().toLowerCase()

    const existingEmail = await prisma.user.findUnique({ where: { email } })
    if (existingEmail) {
      throw new AppError(409, 'DUPLICATE_RESOURCE', 'Gmail đã được sử dụng')
    }

    const code = generateAlphanumericResetCode()
    const payload = JSON.stringify({
      codeHash: hashToken(code),
      attempts: 0
    })

    await redisClient.set(signUpVerifyKeyForEmail(email), payload, 'EX', RESET_CODE_TTL_SECONDS)

    try {
      await sendSignUpVerificationEmail(email, code)
    } catch (err) {
      console.error('[Auth Service] Gửi email xác thực đăng ký thất bại:', err)
      await redisClient.del(signUpVerifyKeyForEmail(email))
      throw new AppError(503, 'EMAIL_DELIVERY_FAILED', 'Không thể gửi email xác thực lúc này. Vui lòng thử lại sau.')
    }

    return {
      sent: true,
      expiresInSeconds: RESET_CODE_TTL_SECONDS,
      message: 'Mã xác thực 6 ký tự đã được gửi tới Gmail của bạn.'
    }
  },

  /**
   * 1. Đăng ký tài khoản người dùng mới (bắt buộc xác thực mã email)
   */
  signUp: async (input: SignUpInput, requestId?: string) => {
    const { phone, email, emailCode, password, username, firstName, lastName } = input
    const normalizedEmail = email.trim().toLowerCase()
    const verifyKey = signUpVerifyKeyForEmail(normalizedEmail)

    // Xác thực mã email 6 ký tự trong Redis
    const raw = await redisClient.get(verifyKey)
    if (!raw) {
      throw new AppError(400, 'EMAIL_CODE_EXPIRED', 'Mã xác thực email đã hết hạn hoặc chưa được gửi. Vui lòng gửi mã mới.')
    }

    let record: { codeHash: string; attempts: number }
    try {
      record = JSON.parse(raw)
    } catch {
      await redisClient.del(verifyKey)
      throw new AppError(400, 'EMAIL_CODE_EXPIRED', 'Mã xác thực email không hợp lệ. Vui lòng gửi mã mới.')
    }

    if (record.attempts >= RESET_CODE_MAX_ATTEMPTS) {
      await redisClient.del(verifyKey)
      throw new AppError(429, 'EMAIL_CODE_TOO_MANY_ATTEMPTS', 'Bạn đã nhập sai mã xác thực quá nhiều lần. Vui lòng gửi lại mã mới.')
    }

    const candidateHash = hashToken(emailCode.trim().toUpperCase())
    const expectedBuf = Buffer.from(record.codeHash, 'hex')
    const candidateBuf = Buffer.from(candidateHash, 'hex')
    const isCodeMatch =
      expectedBuf.length === candidateBuf.length && crypto.timingSafeEqual(expectedBuf, candidateBuf)

    if (!isCodeMatch) {
      const nextAttempts = record.attempts + 1
      if (nextAttempts >= RESET_CODE_MAX_ATTEMPTS) {
        await redisClient.del(verifyKey)
        throw new AppError(429, 'EMAIL_CODE_TOO_MANY_ATTEMPTS', 'Bạn đã nhập sai mã xác thực quá nhiều lần. Vui lòng gửi lại mã mới.')
      }
      const ttl = await redisClient.ttl(verifyKey)
      await redisClient.set(
        verifyKey,
        JSON.stringify({ codeHash: record.codeHash, attempts: nextAttempts }),
        'EX',
        ttl > 0 ? ttl : RESET_CODE_TTL_SECONDS
      )
      throw new AppError(400, 'EMAIL_CODE_INVALID', 'Mã xác thực email không đúng. Vui lòng kiểm tra lại.')
    }

    // Kiểm tra trùng lặp SĐT, Gmail hoặc tên đăng nhập
    const existing = await prisma.user.findFirst({
      where: {
        OR: [{ phone }, { email: normalizedEmail }, { username }]
      }
    })

    if (existing) {
      const field =
        existing.phone === phone
          ? 'Số điện thoại'
          : existing.email === normalizedEmail
            ? 'Gmail'
            : 'Tên đăng nhập'
      throw new AppError(409, 'DUPLICATE_RESOURCE', `${field} đã được sử dụng`)
    }

    // Mã hóa mật khẩu
    const hashedPassword = await bcrypt.hash(password, 10)

    // Áp dụng Transactional Outbox Pattern:
    // Tạo User VÀ Ghi sự kiện Outbox trong cùng 1 Transaction nguyên tử duy nhất.
    // Nếu 1 trong 2 gặp sự cố, toàn bộ sẽ được Rollback tự động.
    const newUser = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          username,
          phone,
          firstName,
          lastName,
          email: normalizedEmail,
          password: hashedPassword
        }
      })

      await tx.authOutboxEvent.create({
        data: {
          aggregateId: user.id,
          eventType: 'user.registered',
          payload: {
            authUserId: user.id,
            email: user.email,
            phone: user.phone,
            username: user.username,
            firstName: user.firstName,
            lastName: user.lastName
          },
          status: 'PENDING'
        }
      })

      return user
    })

    await redisClient.del(verifyKey)

    return {
      userId: newUser.id,
      user: {
        id: newUser.id,
        username: newUser.username,
        phone: newUser.phone,
        email: newUser.email,
        firstName: newUser.firstName,
        lastName: newUser.lastName,
        role: newUser.role
      }
    }
  },

  /**
   * 2. Đăng nhập hệ thống (Bảo vệ Constant-time, Hash Token & Khởi tạo Token Family - Nhiệm vụ Đ15b)
   */
  signIn: async (input: SignInInput) => {
    const { username, password } = input

    // Tìm kiếm user theo số điện thoại hoặc tên đăng nhập
    const identifier = username.trim()
    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { username: identifier },
          { phone: identifier }
        ]
      }
    })

    // Constant-Time Comparison: Luôn chạy bcrypt.compare kể cả khi user không tồn tại
    const hashToCompare = user ? user.password : DUMMY_BCRYPT_HASH
    const isPasswordValid = await bcrypt.compare(password, hashToCompare)

    if (!user || !isPasswordValid) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Số điện thoại, tên đăng nhập hoặc mật khẩu không chính xác')
    }

    // Ký Access Token ngắn hạn (15 phút)
    const accessToken = jwt.sign(
      { userId: user.id, role: user.role },
      env.accessTokenSecret,
      { expiresIn: ACCESS_TOKEN_EXPIRATION }
    )

    // Sinh Refresh Token ngẫu nhiên (64 bytes)
    const rawRefreshToken = crypto.randomBytes(64).toString('hex')
    const tokenHash = hashToken(rawRefreshToken)

    // Khởi tạo một familyId mới cho chuỗi phiên làm việc này (Nhiệm vụ Đ15b)
    const familyId = crypto.randomUUID()

    // Lưu vào Session dưới dạng Hash SHA-256 kèm familyId và revokedAt = null
    await prisma.session.create({
      data: {
        refreshToken: tokenHash,
        familyId,
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_EXPIRATION_MS),
        userId: user.id,
        revokedAt: null
      }
    })

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      user: {
        id: user.id,
        username: user.username,
        phone: user.phone,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role
      }
    }
  },

  /**
   * 3. Làm mới token với cơ chế xoay vòng (RTR) & Phát hiện tái sử dụng Token (Token Reuse Detection - Đ15b)
   */
  refresh: async (rawRefreshToken: string | undefined) => {
    if (!rawRefreshToken) {
      throw new AppError(401, 'REFRESH_TOKEN_NOT_FOUND', 'Không tìm thấy refresh token trong cookie')
    }

    const tokenHash = hashToken(rawRefreshToken)

    // Tìm session theo chuỗi hash SHA-256
    const session = await prisma.session.findUnique({
      where: { refreshToken: tokenHash },
      include: { user: true }
    })

    // Trường hợp 1: Token hoàn toàn không tồn tại trong hệ thống
    if (!session) {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ')
    }

    // Trường hợp 2 (BÁO ĐỘNG ĐỎ - S1): Token ĐÃ BỊ THU HỒI / ĐÃ XOAY VÒNG mà lại được gửi lên!
    // Đây là dấu hiệu chắc chắn kẻ gian đang tái sử dụng token đã đánh cắp (Token Reuse Attack)
    if (session.revokedAt !== null) {
      // Thu hồi TOÀN BỘ các token thuộc cùng gia đình phiên này (familyId)
      await prisma.session.updateMany({
        where: { familyId: session.familyId },
        data: { revokedAt: new Date() }
      })

      throw new AppError(
        401,
        'TOKEN_REUSE_DETECTED',
        'Phát hiện refresh token đã qua sử dụng. Toàn bộ phiên liên quan đã bị thu hồi vì lý do an toàn'
      )
    }

    // Trường hợp 3: Token đã quá thời hạn hiệu lực (14 ngày)
    if (session.expiresAt < new Date()) {
      await prisma.session.update({
        where: { id: session.id },
        data: { revokedAt: new Date() }
      }).catch(() => {})

      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Phiên đăng nhập đã hết hạn')
    }

    // Trường hợp 4: Token hợp lệ -> Tiến hành Xoay vòng (Rotation) nguyên tử
    const newRawRefreshToken = crypto.randomBytes(64).toString('hex')
    const newTokenHash = hashToken(newRawRefreshToken)

    await prisma.$transaction(async (tx) => {
      // a) Đánh dấu token cũ là ĐÃ THU HỒI (revokedAt = now), KHÔNG XÓA DÒNG để giữ làm bẫy phát hiện reuse
      await tx.session.update({
        where: { id: session.id },
        data: { revokedAt: new Date() }
      })

      // b) Tạo session mới kế thừa CÙNG familyId để duy trì gia đình phiên
      await tx.session.create({
        data: {
          refreshToken: newTokenHash,
          familyId: session.familyId,
          expiresAt: new Date(Date.now() + REFRESH_TOKEN_EXPIRATION_MS),
          userId: session.userId,
          revokedAt: null
        }
      })
    })

    // Ký Access Token mới cho người dùng
    const accessToken = jwt.sign(
      { userId: session.user.id, role: session.user.role },
      env.accessTokenSecret,
      { expiresIn: ACCESS_TOKEN_EXPIRATION }
    )

    return {
      accessToken,
      refreshToken: newRawRefreshToken,
      user: {
        id: session.user.id,
        username: session.user.username,
        phone: session.user.phone,
        email: session.user.email,
        firstName: session.user.firstName,
        lastName: session.user.lastName,
        role: session.user.role
      }
    }
  },

  /**
   * 4. Đăng xuất và thu hồi toàn bộ gia đình phiên (Sign Out & Revoke Family)
   */
  signOut: async (rawRefreshToken: string | undefined) => {
    if (rawRefreshToken) {
      const tokenHash = hashToken(rawRefreshToken)
      const session = await prisma.session.findUnique({
        where: { refreshToken: tokenHash }
      })

      if (session) {
        // Thu hồi toàn bộ session cùng familyId để đăng xuất triệt để
        await prisma.session.updateMany({
          where: { familyId: session.familyId },
          data: { revokedAt: new Date() }
        }).catch(() => {})
      }
    }
    return true
  },

  /**
   * 5. Quên mật khẩu: sinh mã 6 ký tự chữ + số ngẫu nhiên, lưu hash vào Redis (10 phút) và gửi email
   */
  forgotPassword: async (input: ForgotPasswordInput) => {
    const email = input.email.trim().toLowerCase()
    const user = await prisma.user.findUnique({ where: { email } })

    if (user) {
      const code = generateAlphanumericResetCode()
      const payload = JSON.stringify({
        codeHash: hashToken(code),
        attempts: 0
      })

      if (redisClient.status === 'wait') {
        await redisClient.connect()
      }
      await redisClient.set(resetKeyForEmail(email), payload, 'EX', RESET_CODE_TTL_SECONDS)

      try {
        await sendPasswordResetEmail(user.email, code)
      } catch (err) {
        console.error('[Auth Mailer] Gửi email đặt lại mật khẩu thất bại:', err instanceof Error ? err.message : err)
        throw new AppError(503, 'EMAIL_DELIVERY_FAILED', 'Không thể gửi email xác nhận lúc này. Vui lòng thử lại sau.')
      }
    }

    return {
      message: 'Nếu email tồn tại trong hệ thống, mã xác nhận 6 ký tự đã được gửi tới email của bạn.',
      expiresInSeconds: RESET_CODE_TTL_SECONDS
    }
  },

  /**
   * 6. Đặt lại mật khẩu bằng mã 6 ký tự gửi về email
   */
  resetPassword: async (input: ResetPasswordInput) => {
    const email = input.email.trim().toLowerCase()
    const key = resetKeyForEmail(email)

    if (redisClient.status === 'wait') {
      await redisClient.connect()
    }

    const raw = await redisClient.get(key)
    if (!raw) {
      throw new AppError(400, 'RESET_CODE_EXPIRED', 'Mã xác nhận đã hết hạn hoặc không tồn tại. Vui lòng yêu cầu mã mới.')
    }

    let state: { codeHash: string; attempts: number }
    try {
      state = JSON.parse(raw) as { codeHash: string; attempts: number }
    } catch {
      await redisClient.del(key)
      throw new AppError(400, 'RESET_CODE_EXPIRED', 'Mã xác nhận không hợp lệ. Vui lòng yêu cầu mã mới.')
    }

    if (state.attempts >= RESET_CODE_MAX_ATTEMPTS) {
      await redisClient.del(key)
      throw new AppError(429, 'RESET_CODE_TOO_MANY_ATTEMPTS', 'Bạn đã nhập sai mã xác nhận quá số lần cho phép. Vui lòng yêu cầu mã mới.')
    }

    const incomingHash = Buffer.from(hashToken(input.code.trim().toUpperCase()), 'hex')
    const storedHash = Buffer.from(state.codeHash, 'hex')
    const isMatch =
      incomingHash.length === storedHash.length &&
      crypto.timingSafeEqual(incomingHash, storedHash)

    if (!isMatch) {
      const nextAttempts = state.attempts + 1
      if (nextAttempts >= RESET_CODE_MAX_ATTEMPTS) {
        await redisClient.del(key)
        throw new AppError(429, 'RESET_CODE_TOO_MANY_ATTEMPTS', 'Bạn đã nhập sai mã xác nhận quá số lần cho phép. Vui lòng yêu cầu mã mới.')
      }
      const ttl = await redisClient.ttl(key)
      await redisClient.set(
        key,
        JSON.stringify({ codeHash: state.codeHash, attempts: nextAttempts }),
        'EX',
        ttl > 0 ? ttl : RESET_CODE_TTL_SECONDS
      )
      throw new AppError(
        400,
        'RESET_CODE_INVALID',
        `Mã xác nhận không chính xác. Bạn còn ${RESET_CODE_MAX_ATTEMPTS - nextAttempts} lần thử.`
      )
    }

    const user = await prisma.user.findUnique({ where: { email } })
    if (!user) {
      await redisClient.del(key)
      throw new AppError(400, 'RESET_CODE_EXPIRED', 'Mã xác nhận đã hết hạn hoặc không tồn tại.')
    }

    const hashedPassword = await bcrypt.hash(input.newPassword, 10)
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { password: hashedPassword }
      })
      await tx.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() }
      })
    })

    await redisClient.del(key)
    return { message: 'Đặt lại mật khẩu thành công. Vui lòng đăng nhập lại.' }
  },

  /**
   * 7. Đổi mật khẩu ở trang Hồ sơ chỉ cần xác thực bằng mã PIN 6 số
   */
  changePasswordByPin: async (userId: string, input: ChangePasswordByPinInput) => {
    const result = await prisma.$transaction(async (tx) => {
      const userPins = await tx.$queryRaw<Array<{
        id: string
        userId: string
        pinHash: string
        failedAttempts: number
        lockedUntil: Date | null
      }>>`SELECT id, "userId", "pinHash", "failedAttempts", "lockedUntil" FROM "UserPin" WHERE "userId" = ${userId} FOR UPDATE`

      const userPin = userPins[0]
      if (!userPin) {
        throw new AppError(404, 'PIN_NOT_SETUP', 'Bạn chưa thiết lập mã PIN giao dịch. Vui lòng cài đặt mã PIN trước.')
      }

      const now = new Date()
      if (userPin.lockedUntil && userPin.lockedUntil > now) {
        const remainingSeconds = Math.ceil((userPin.lockedUntil.getTime() - now.getTime()) / 1000)
        throw new AppError(
          423,
          'PIN_LOCKED',
          `Mã PIN đã bị khóa do nhập sai quá ${PIN_MAX_FAILED_ATTEMPTS} lần liên tiếp. Vui lòng thử lại sau ${Math.ceil(remainingSeconds / 60)} phút.`,
          { lockedUntil: userPin.lockedUntil, remainingSeconds }
        )
      }

      const isPinMatch = await bcrypt.compare(input.pin, userPin.pinHash)
      if (!isPinMatch) {
        const isLockExpired = userPin.lockedUntil && userPin.lockedUntil <= now
        const currentAttempts = isLockExpired ? 0 : userPin.failedAttempts
        const nextAttempts = currentAttempts + 1

        if (nextAttempts >= PIN_MAX_FAILED_ATTEMPTS) {
          const lockedUntil = new Date(now.getTime() + PIN_LOCKOUT_DURATION_MS)
          await tx.userPin.update({
            where: { userId },
            data: { failedAttempts: nextAttempts, lockedUntil }
          })
          return {
            error: new AppError(
              423,
              'PIN_LOCKED',
              `Bạn đã nhập sai mã PIN ${PIN_MAX_FAILED_ATTEMPTS} lần liên tiếp. Tài khoản bị tạm khóa mã PIN 30 phút.`,
              { lockedUntil, remainingSeconds: 30 * 60 }
            )
          }
        }

        await tx.userPin.update({
          where: { userId },
          data: { failedAttempts: nextAttempts, lockedUntil: null }
        })
        return {
          error: new AppError(
            400,
            'INVALID_PIN',
            `Mã PIN không chính xác. Bạn còn ${PIN_MAX_FAILED_ATTEMPTS - nextAttempts} lần thử.`,
            { remainingAttempts: PIN_MAX_FAILED_ATTEMPTS - nextAttempts }
          )
        }
      }

      if (userPin.failedAttempts > 0 || userPin.lockedUntil !== null) {
        await tx.userPin.update({
          where: { userId },
          data: { failedAttempts: 0, lockedUntil: null }
        })
      }

      const hashedPassword = await bcrypt.hash(input.newPassword, 10)
      await tx.user.update({
        where: { id: userId },
        data: { password: hashedPassword }
      })

      return { message: 'Đổi mật khẩu thành công' }
    })

    if ('error' in result && result.error) throw result.error
    return result
  }
}
