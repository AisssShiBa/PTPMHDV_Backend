import crypto from 'crypto'

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const DIGITS = '23456789'
const ALPHANUMERIC = LETTERS + DIGITS

/**
 * Sinh mã xác nhận ngẫu nhiên gồm đúng 6 ký tự in hoa,
 * luôn đảm bảo có ít nhất 1 chữ cái và 1 chữ số (bỏ các ký tự dễ nhầm I/O/0/1).
 */
export function generateAlphanumericResetCode(): string {
  const chars = [
    LETTERS[crypto.randomInt(0, LETTERS.length)],
    DIGITS[crypto.randomInt(0, DIGITS.length)],
    ALPHANUMERIC[crypto.randomInt(0, ALPHANUMERIC.length)],
    ALPHANUMERIC[crypto.randomInt(0, ALPHANUMERIC.length)],
    ALPHANUMERIC[crypto.randomInt(0, ALPHANUMERIC.length)],
    ALPHANUMERIC[crypto.randomInt(0, ALPHANUMERIC.length)]
  ]
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}
