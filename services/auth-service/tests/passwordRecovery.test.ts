import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  signUpSchema,
  verifySignUpEmailSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordByPinSchema
} from '../src/validations/authValidation'

import { generateAlphanumericResetCode } from '../src/utils/resetCode'

test('generateAlphanumericResetCode always produces 6 uppercase alphanumeric chars containing both letters and digits', () => {
  for (let i = 0; i < 50; i++) {
    const code = generateAlphanumericResetCode()
    assert.equal(code.length, 6)
    assert.match(code, /^[A-Z0-9]{6}$/)
    assert.match(code, /[A-Z]/, 'Code must contain at least one letter')
    assert.match(code, /[0-9]/, 'Code must contain at least one digit')
  }
})

test('forgotPasswordSchema validates and normalizes email', () => {
  const ok = forgotPasswordSchema.safeParse({ email: '  User@Gmail.com  ' })
  assert.equal(ok.success, true)
  if (ok.success) assert.equal(ok.data.email, 'user@gmail.com')

  const bad = forgotPasswordSchema.safeParse({ email: 'not-an-email' })
  assert.equal(bad.success, false)
})

test('resetPasswordSchema accepts 6-char alphanumeric code (uppercased) and requires matching newPassword', () => {
  const ok = resetPasswordSchema.safeParse({
    email: 'user@gmail.com',
    code: 'a1b2c3',
    newPassword: 'NewPassword123',
    confirmNewPassword: 'NewPassword123'
  })
  assert.equal(ok.success, true)
  if (ok.success) assert.equal(ok.data.code, 'A1B2C3')

  const badCode = resetPasswordSchema.safeParse({
    email: 'user@gmail.com',
    code: '12345',
    newPassword: 'NewPassword123',
    confirmNewPassword: 'NewPassword123'
  })
  assert.equal(badCode.success, false)

  const mismatch = resetPasswordSchema.safeParse({
    email: 'user@gmail.com',
    code: 'A1B2C3',
    newPassword: 'NewPassword123',
    confirmNewPassword: 'DifferentPassword'
  })
  assert.equal(mismatch.success, false)
})

test('changePasswordByPinSchema requires 6-digit PIN and matching newPassword', () => {
  const ok = changePasswordByPinSchema.safeParse({
    pin: '123456',
    newPassword: 'NewPassword123',
    confirmNewPassword: 'NewPassword123'
  })
  assert.equal(ok.success, true)

  const badPin = changePasswordByPinSchema.safeParse({
    pin: '12a456',
    newPassword: 'NewPassword123',
    confirmNewPassword: 'NewPassword123'
  })
  assert.equal(badPin.success, false)

  const mismatch = changePasswordByPinSchema.safeParse({
    pin: '123456',
    newPassword: 'NewPassword123',
    confirmNewPassword: 'OtherPassword'
  })
  assert.equal(mismatch.success, false)
})

test('signUpSchema validates registration fields and verifySignUpEmailSchema validates token', () => {
  const okSignUp = signUpSchema.safeParse({
    phone: '0912345678',
    email: '  Test.User@GMAIL.com ',
    password: 'Password123',
    username: 'testuser',
    firstName: 'An',
    lastName: 'Nguyen'
  })
  assert.equal(okSignUp.success, true)
  if (okSignUp.success) assert.equal(okSignUp.data.email, 'test.user@gmail.com')

  const badEmail = signUpSchema.safeParse({
    phone: '0912345678',
    email: 'test@yahoo.com',
    password: 'Password123',
    username: 'testuser',
    firstName: 'An',
    lastName: 'Nguyen'
  })
  assert.equal(badEmail.success, false)

  const okVerify = verifySignUpEmailSchema.safeParse({
    email: '  Test.User@GMAIL.com ',
    code: 'a7k9m2'
  })
  assert.equal(okVerify.success, true)
  if (okVerify.success) {
    assert.equal(okVerify.data.email, 'test.user@gmail.com')
    assert.equal(okVerify.data.code, 'A7K9M2')
  }

  const badCode = verifySignUpEmailSchema.safeParse({
    email: 'test.user@gmail.com',
    code: '123'
  })
  assert.equal(badCode.success, false)
})
