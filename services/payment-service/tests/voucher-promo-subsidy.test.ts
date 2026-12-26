import test from 'node:test';
import assert from 'node:assert/strict';
import { WalletClient } from '../src/clients/wallet.client';

test('P1 WalletClient: captureHold forwards subsidyAmount only when > 0 and routes promo-settle / promo-refund', async () => {
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; body: any }> = [];

  globalThis.fetch = (async (url: any, init: any) => {
    calls.push({ url: String(url), body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify({ success: true, data: { transactionId: 'tx-1', replayed: false } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as any;

  try {
    const client = new WalletClient();

    await client.captureHold('u-1', 'hold-1', '20000.00');
    assert.equal(calls[0].url.endsWith('/api/wallets/u-1/capture'), true);
    assert.deepEqual(calls[0].body, { referenceId: 'hold-1', subsidyAmount: '20000.00' });

    await client.captureHold('u-1', 'hold-2', '0.00');
    assert.deepEqual(calls[1].body, { referenceId: 'hold-2' });

    await client.settlePromoOnly({
      referenceId: 'pay-1',
      amount: '100000.00',
      destinationOwnerType: 'SYSTEM',
    });
    assert.equal(calls[2].url.endsWith('/api/wallets/system/promo-settle'), true);
    assert.equal(calls[2].body.amount, '100000.00');

    await client.refundPromoOnly({
      referenceId: 'ref-1',
      originalReferenceId: 'pay-1',
      amount: '100000.00',
      destinationOwnerType: 'SYSTEM',
    });
    assert.equal(calls[3].url.endsWith('/api/wallets/system/promo-refund'), true);
    assert.equal(calls[3].body.originalReferenceId, 'pay-1');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
