import './setup'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import { beforeEach, test } from 'node:test'
import request from 'supertest'
import { HttpError } from '../src/utils/errors'
import { parseBillPayBody, parseTopupBody } from '../src/validations/utility.validation'
import { payloadHashFor } from '../src/services/orderService'
import { HttpPaymentClient, PaymentClientError } from '../src/services/paymentClient'
import { clearDatabase, testApp, tokenFor } from './helpers'
import type { CheckoutRequest, PaymentClient } from '../src/types/utility'

const runDbTests = Boolean(process.env.UTILITIES_TEST_DATABASE_URL)

test('BE-08 validation: parseTopupBody and parseBillPayBody normalize optional voucherCode and reject > 50 chars', () => {
  const topupNoVoucher = parseTopupBody({ phone: '0912345600', amount: '50000' })
  assert.equal(topupNoVoucher.voucherCode, undefined)

  const topupWithVoucher = parseTopupBody({
    phone: '0912345600',
    amount: '50000',
    voucherCode: '  napthe5k  '
  })
  assert.equal(topupWithVoucher.voucherCode, 'NAPTHE5K')

  assert.throws(
    () =>
      parseTopupBody({
        phone: '0912345600',
        amount: '50000',
        voucherCode: 'A'.repeat(51)
      }),
    (err: unknown) => err instanceof HttpError && err.status === 400 && err.code === 'VALIDATION_ERROR'
  )

  const billWithVoucher = parseBillPayBody({
    provider: 'EVN',
    customerCode: 'PE0100001',
    amount: '150000',
    voucherCode: ' hoadon15k '
  })
  assert.equal(billWithVoucher.voucherCode, 'HOADON15K')

  assert.throws(
    () =>
      parseBillPayBody({
        provider: 'EVN',
        customerCode: 'PE0100001',
        amount: '150000',
        voucherCode: 'B'.repeat(51)
      }),
    (err: unknown) => err instanceof HttpError && err.status === 400 && err.code === 'VALIDATION_ERROR'
  )
})

test('BE-08 idempotency hash: payloadHashFor changes when voucherCode is added/changed and stays backward-compatible when omitted', () => {
  const base = payloadHashFor({ type: 'TELCO_TOPUP', target: '0912345600', amount: '50000' })
  const withUndefined = payloadHashFor({
    type: 'TELCO_TOPUP',
    target: '0912345600',
    amount: '50000',
    voucherCode: undefined
  })
  const withVoucherA = payloadHashFor({
    type: 'TELCO_TOPUP',
    target: '0912345600',
    amount: '50000',
    voucherCode: 'NAPTHE5K'
  })
  const withVoucherB = payloadHashFor({
    type: 'TELCO_TOPUP',
    target: '0912345600',
    amount: '50000',
    voucherCode: 'CHAOBAN'
  })

  assert.equal(base, withUndefined)
  assert.notEqual(base, withVoucherA)
  assert.notEqual(withVoucherA, withVoucherB)
})

test('BE-08 HttpPaymentClient: forwards voucherCode, reads discount/finalAmount, and propagates 4xx VOUCHER_* error', async (t) => {
  const receivedBodies: any[] = []
  let mode: 'success' | 'voucher_error' = 'success'

  const mockPaymentServer = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      receivedBodies.push(parsed)
      res.setHeader('content-type', 'application/json')
      if (mode === 'voucher_error') {
        res.statusCode = 400
        res.end(
          JSON.stringify({
            success: false,
            error: {
              code: 'VOUCHER_MIN_ORDER_NOT_MET',
              message: 'Đơn hàng chưa đạt giá trị tối thiểu.'
            }
          })
        )
        return
      }
      res.statusCode = 201
      res.end(
        JSON.stringify({
          success: true,
          data: {
            id: 'pay-voucher-1',
            status: 'PENDING',
            replayed: false,
            amount: '45000.00',
            originalAmount: '50000.00',
            discountAmount: '5000.00',
            voucherCode: parsed.voucherCode ?? null
          }
        })
      )
    })
  })

  mockPaymentServer.listen(0, '127.0.0.1')
  t.after(
    () =>
      new Promise<void>((resolve, reject) => {
        mockPaymentServer.close((err) => (err ? reject(err) : resolve()))
      })
  )
  await once(mockPaymentServer, 'listening')
  const addr = mockPaymentServer.address()
  assert.ok(addr && typeof addr !== 'string')

  const client = new HttpPaymentClient(`http://127.0.0.1:${addr.port}`, 'synthetic-key', 5000)

  const okRes = await client.checkout(
    {
      amount: '50000',
      type: 'PHONE_TOPUP',
      referenceId: 'order-1',
      idempotencyKey: 'util-order-1',
      voucherCode: 'NAPTHE5K'
    },
    'synthetic-gw-token'
  )
  assert.equal(receivedBodies[0].voucherCode, 'NAPTHE5K')
  assert.equal(okRes.paymentId, 'pay-voucher-1')
  assert.equal(okRes.originalAmount, '50000')
  assert.equal(okRes.discountAmount, '5000')
  assert.equal(okRes.finalAmount, '45000')
  assert.equal(okRes.voucherCode, 'NAPTHE5K')

  mode = 'voucher_error'
  await assert.rejects(
    () =>
      client.checkout(
        {
          amount: '20000',
          type: 'PHONE_TOPUP',
          referenceId: 'order-2',
          idempotencyKey: 'util-order-2',
          voucherCode: 'NAPTHE5K'
        },
        'synthetic-gw-token'
      ),
    (err: unknown) =>
      err instanceof PaymentClientError &&
      err.status === 400 &&
      err.upstreamCode === 'VOUCHER_MIN_ORDER_NOT_MET' &&
      err.definite === true
  )
})

test(
  'BE-08 integration: createUtilityOrder forwards voucherCode, saves discountAmount, detects idempotency payload change, and propagates VOUCHER_* 4xx',
  { skip: !runDbTests && 'Set UTILITIES_TEST_DATABASE_URL to run utilities-service DB integration test' },
  async () => {
    await clearDatabase()
    let rejectWithVoucherError = false
    const { app, paymentClient } = testApp()
    paymentClient.checkoutHandler = async (req: CheckoutRequest) => {
      if (rejectWithVoucherError) {
        throw new PaymentClientError(
          'Payment request rejected',
          400,
          'VOUCHER_MIN_ORDER_NOT_MET',
          true,
          'Đơn hàng chưa đạt giá trị tối thiểu.'
        )
      }
      return {
        paymentId: 'pay-util-voucher-1',
        status: 'PENDING',
        replayed: false,
        originalAmount: req.amount,
        discountAmount: '5000',
        finalAmount: '45000',
        voucherCode: req.voucherCode ?? null
      }
    }

    // 1. Topup with voucherCode -> forwards NAPTHE5K, persists discountAmount=5000
    const created = await request(app)
      .post('/api/utilities/topup')
      .set('x-gateway-token', tokenFor())
      .set('Idempotency-Key', 'voucher-idem-1')
      .send({ phone: '0912345600', amount: '50000', voucherCode: ' napthe5k ' })

    assert.equal(created.status, 201)
    assert.equal(paymentClient.checkouts.length, 1)
    assert.equal(paymentClient.checkouts[0].request.voucherCode, 'NAPTHE5K')
    assert.equal(created.body.data.amount, '50000')
    assert.equal(created.body.data.discountAmount, '5000')
    assert.equal(created.body.data.finalAmount, '45000')
    assert.equal(created.body.data.voucherCode, 'NAPTHE5K')

    // 2. Reusing same Idempotency-Key with different voucherCode -> 422
    const mismatch = await request(app)
      .post('/api/utilities/topup')
      .set('x-gateway-token', tokenFor())
      .set('Idempotency-Key', 'voucher-idem-1')
      .send({ phone: '0912345600', amount: '50000', voucherCode: 'CHAOBAN' })

    assert.equal(mismatch.status, 422)
    assert.equal(mismatch.body.error.code, 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD')

    // 3. Upstream payment-service rejects voucher -> 400 VOUCHER_MIN_ORDER_NOT_MET propagated
    rejectWithVoucherError = true
    const rejected = await request(app)
      .post('/api/utilities/topup')
      .set('x-gateway-token', tokenFor())
      .set('Idempotency-Key', 'voucher-idem-2')
      .send({ phone: '0912345600', amount: '20000', voucherCode: 'NAPTHE5K' })

    assert.equal(rejected.status, 400)
    assert.equal(rejected.body.error.code, 'VOUCHER_MIN_ORDER_NOT_MET')
  }
)
