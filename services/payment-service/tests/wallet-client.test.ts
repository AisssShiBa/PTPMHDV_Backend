import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { p2pQuoteSchema } from '../src/validations/payment.validation';

test('Wallet errors preserve limit metadata and transport failures remain retryable', async () => {
  process.env.INTERNAL_KEY = 'synthetic-payment-wallet-client-test-key';
  delete process.env.INTERNAL_KEY_FILE;
  const { WalletClient } = await import('../src/clients/wallet.client');
  const original = global.fetch;
  const client = new WalletClient();
  try {
    global.fetch = async (url, options) => {
      if (String(url).includes('/balance')) {
        assert.match(String(url), /ownerType=MERCHANT/);
        return new Response(JSON.stringify({ data: { balance: '0', availableBalance: '0', status: 'ACTIVE' } }), { status: 200 });
      }
      const body = JSON.parse(String(options?.body));
      assert.equal(body.destinationUserId, 'receiver');
      assert.equal(body.destinationOwnerType, 'MERCHANT');
      return new Response(JSON.stringify({ error: { code: 'LIMIT_EXCEEDED', message: 'limit', limitType: 'PER_DAY', remaining: '0' } }), { status: 422 });
    };
    const balance = await client.getBalance('merchant-id', 'MERCHANT');
    assert.equal(balance.status, 'ACTIVE');
    await assert.rejects(client.createHold('sender', '1000', 'reference', 'expiry', 'receiver', 'MERCHANT'),
      (error: any) => error.status === 422 && error.code === 'LIMIT_EXCEEDED' && error.details.limitType === 'PER_DAY');
    global.fetch = async () => { throw new Error('lost response'); };
    await assert.rejects(client.captureHold('sender', 'reference'), { status: 503, code: 'WALLET_UNAVAILABLE' });
    await assert.rejects(client.releaseHold('sender', 'reference'), { status: 503, code: 'WALLET_UNAVAILABLE' });
  } finally { global.fetch = original; }
});

test('p2pQuoteSchema defaults destinationOwnerType to USER and accepts MERCHANT', () => {
  const destinationUserId = randomUUID();
  const userQuote = p2pQuoteSchema.parse({ body: { destinationUserId, amount: '50000' } });
  assert.equal(userQuote.body.destinationOwnerType, 'USER');
  const merchantQuote = p2pQuoteSchema.parse({ body: { destinationUserId, destinationOwnerType: 'MERCHANT', amount: '50000' } });
  assert.equal(merchantQuote.body.destinationOwnerType, 'MERCHANT');
});
