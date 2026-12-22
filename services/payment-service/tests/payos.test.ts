import assert from 'node:assert/strict';
import test from 'node:test';
import {
  mapPayosPayoutRecordToOutcome,
  signPayosPayoutBody,
} from '../src/funding/clients/payos-payout.client';
import {
  formatPayoutDestination,
  parsePayoutDestination,
} from '../src/funding/clients/payout.client';
import {
  appendQueryParam,
  signPayosPaymentRequest,
  signPayosWebhookData,
  verifyPayosWebhookSignature,
} from '../src/funding/clients/payos-topup.client';

test('parsePayoutDestination parses BIN|STK and rejects malformed values', () => {
  const formatted = formatPayoutDestination('970428', '0912657445');
  assert.equal(formatted, '970428|0912657445');
  assert.deepEqual(parsePayoutDestination(formatted), {
    bankBin: '970428',
    accountNumber: '0912657445',
  });
  assert.equal(parsePayoutDestination('SYNTHETIC'), null);
  assert.equal(parsePayoutDestination('12345|0912657445'), null);
  assert.equal(parsePayoutDestination(null), null);
});

test('signPayosPayoutBody is deterministic regardless of key insertion order', () => {
  const a = signPayosPayoutBody(
    {
      toAccountNumber: '0912657445',
      amount: 10000,
      referenceId: 'cashoutpay_1',
      description: 'Rut tien FinVault',
      toBin: '970428',
    },
    'test-checksum-key',
  );
  const b = signPayosPayoutBody(
    {
      amount: 10000,
      description: 'Rut tien FinVault',
      referenceId: 'cashoutpay_1',
      toAccountNumber: '0912657445',
      toBin: '970428',
    },
    'test-checksum-key',
  );
  assert.equal(a, b);
  assert.match(a, /^[0-9a-f]{64}$/);
});

test('mapPayosPayoutRecordToOutcome maps SUCCEEDED, FAILED and PROCESSING states', () => {
  assert.deepEqual(
    mapPayosPayoutRecordToOutcome({
      id: 'po_1',
      approvalState: 'COMPLETED',
      transactions: [{ id: 'tx_1', reference: 'REF123', state: 'SUCCEEDED' }],
    }),
    { outcome: 'SUCCESS', bankTransactionId: 'REF123', failureCode: null },
  );

  assert.deepEqual(
    mapPayosPayoutRecordToOutcome({
      id: 'po_2',
      transactions: [{ id: 'tx_2', state: 'FAILED', errorCode: 'INVALID_ACCOUNT' }],
    }),
    { outcome: 'FAILED', bankTransactionId: 'tx_2', failureCode: 'INVALID_ACCOUNT' },
  );

  assert.deepEqual(
    mapPayosPayoutRecordToOutcome({
      id: 'po_3',
      approvalState: 'PROCESSING',
      transactions: [{ id: 'tx_3', state: 'PROCESSING' }],
    }),
    { outcome: 'PENDING' },
  );
});

test('payOS top-up signature and webhook verification succeed on valid payload and reject tampering', () => {
  const secret = 'my-payos-checksum-key';
  const reqSig = signPayosPaymentRequest(
    {
      amount: 10000,
      cancelUrl: 'https://example.com/result?topupId=1&cancelled=1',
      description: 'Nap vi FinVault',
      orderCode: 17350000001234,
      returnUrl: 'https://example.com/result?topupId=1',
    },
    secret,
  );
  assert.match(reqSig, /^[0-9a-f]{64}$/);

  const data = {
    orderCode: 17350000001234,
    amount: 10000,
    description: 'Nap vi FinVault',
    accountNumber: '0912657445',
    reference: 'FT123456',
    transactionDateTime: '2026-12-21 14:35:00',
    currency: 'VND',
    paymentLinkId: 'plink_123',
    code: '00',
    desc: 'success',
    counterAccountBankId: '',
    counterAccountBankName: null,
  };
  const signature = signPayosWebhookData(data, secret);
  const ok = verifyPayosWebhookSignature({ code: '00', desc: 'success', data, signature }, secret);
  assert.equal(ok.ok, true);

  const tampered = verifyPayosWebhookSignature(
    { code: '00', desc: 'success', data: { ...data, amount: 999999 }, signature },
    secret,
  );
  assert.equal(tampered.ok, false);

  assert.equal(
    appendQueryParam('https://example.com/app/topup/result', 'topupId', 'abc'),
    'https://example.com/app/topup/result?topupId=abc',
  );
});
