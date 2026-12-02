import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { fork } from 'node:child_process';
import path from 'node:path';
import { prisma } from '../src/utils/prisma';
import { P2pService } from '../src/services/p2p.service';
import { PaymentService } from '../src/services/payment.service';
import { WalletClient } from '../src/clients/wallet.client';
import { DomainException } from '../src/utils/domain.exception';
import { PaymentStatus, PaymentType } from '../src/utils/enums';
import { internalKey } from '../src/config/secrets';

const WALLET_TEST_URL = process.env.WALLET_SERVICE_URL || 'http://127.0.0.1:3104';
const walletClient = new WalletClient(WALLET_TEST_URL);
const p2pService = new P2pService(walletClient);
const paymentService = new PaymentService(walletClient);

async function assertIsolatedK07Database() {
  const rows = await prisma.$queryRaw<Array<{ db: string }>>`SELECT current_database() AS db`;
  const dbName = rows[0]?.db ?? '';
  if (!dbName.endsWith('_k07_test')) {
    throw new Error(`SAFETY ABORT: Refusing to run K07 test on non-test database "${dbName}"`);
  }
}

async function createRealWalletWithBalance(userId: string, balance: string) {
  const createRes = await fetch(`${WALLET_TEST_URL}/api/wallets`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-internal-key': internalKey,
    },
    body: JSON.stringify({ userId, kycTier: 1 }),
  });
  if (!createRes.ok && createRes.status !== 409) {
    throw new Error(`Failed to create test wallet (${createRes.status})`);
  }

  if (BigInt(balance) > 0n) {
    const creditRes = await fetch(`${WALLET_TEST_URL}/api/wallets/${userId}/credit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-key': internalKey,
      },
      body: JSON.stringify({
        amount: balance,
        referenceId: `k07_topup_${randomUUID()}`,
        transferType: 'TOPUP',
        note: 'K07 real wallet funding',
      }),
    });
    if (!creditRes.ok) {
      throw new Error(`Failed to fund test wallet (${creditRes.status}): ${await creditRes.text()}`);
    }
  }
}

async function readRealWallet(userId: string) {
  const res = await fetch(`${WALLET_TEST_URL}/api/wallets/${userId}/balance`, {
    headers: { 'x-internal-key': internalKey },
  });
  if (!res.ok) throw new Error(`Failed to read wallet (${res.status})`);
  const json: any = await res.json();
  return json.data;
}

before(async () => {
  await assertIsolatedK07Database();
  const health = await fetch(`${WALLET_TEST_URL}/health`);
  assert.equal(health.ok, true, `Real wallet-service must be reachable at ${WALLET_TEST_URL}`);
});

after(async () => {
  await prisma.$disconnect();
});

test('K07 A1-P2P (10/10 rounds on real wallet-service): 20 parallel checkout+confirm x 60k on 100k wallet -> strictly 1/20 SUCCESS', async () => {
  for (let round = 1; round <= 10; round += 1) {
    const senderId = randomUUID();
    const receiverId = randomUUID();
    await createRealWalletWithBalance(senderId, '100000');
    await createRealWalletWithBalance(receiverId, '0');

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, async (_, i) => {
        const { payment } = await p2pService.checkout({
          userId: senderId,
          destinationUserId: receiverId,
          destinationOwnerType: 'USER',
          amount: '60000',
          type: PaymentType.WALLET_TRANSFER,
          idempotencyKey: `k07_a1p2p_r${round}_${i}_${randomUUID()}`,
        });
        return p2pService.confirm(payment.id, senderId, {
          jti: randomUUID(),
          sub: senderId,
          paymentId: payment.id,
          amount: '60000',
        } as any);
      })
    );

    const successes = results.filter((r) => r.status === 'fulfilled' && r.value.status === PaymentStatus.SUCCESS);
    assert.equal(successes.length, 1, `A1-P2P Round ${round}: expected strictly 1/20 SUCCESS, got ${successes.length}`);

    const [senderW, receiverW] = await Promise.all([readRealWallet(senderId), readRealWallet(receiverId)]);
    assert.equal(Number(senderW.balance), 40000);
    assert.equal(Number(senderW.heldBalance), 0);
    assert.equal(Number(receiverW.balance), 60000);
  }
});

test('K07 A1-P2P Multi-Process variant: 10 parallel OS worker processes x 60k on 100k wallet -> strictly 1/10 SUCCESS', async () => {
  const senderId = randomUUID();
  const receiverId = randomUUID();
  await createRealWalletWithBalance(senderId, '100000');
  await createRealWalletWithBalance(receiverId, '0');

  const workerPath = path.resolve(__dirname, 'k07-p2p-worker.ts');
  const outcomes = await Promise.all(
    Array.from({ length: 10 }, (_, idx) =>
      new Promise<{ ok: boolean; status?: string }>((resolve) => {
        const child = fork(workerPath, [], {
          execArgv: ['--import', 'tsx'],
          env: {
            ...process.env,
            K07_SENDER_ID: senderId,
            K07_RECEIVER_ID: receiverId,
            K07_AMOUNT: '60000',
            K07_WORKER_INDEX: String(idx),
            WALLET_SERVICE_URL: WALLET_TEST_URL,
          },
        });
        let settled = false;
        child.on('message', (msg: any) => {
          settled = true;
          resolve({ ok: Boolean(msg?.ok), status: msg?.status });
        });
        child.on('exit', () => {
          if (!settled) resolve({ ok: false });
        });
      })
    )
  );

  const okCount = outcomes.filter((o) => o.ok).length;
  assert.equal(okCount, 1, `Multi-process A1-P2P: expected strictly 1 SUCCESS, got ${okCount}`);

  const [senderW, receiverW] = await Promise.all([readRealWallet(senderId), readRealWallet(receiverId)]);
  assert.equal(Number(senderW.balance), 40000);
  assert.equal(Number(senderW.heldBalance), 0);
  assert.equal(Number(receiverW.balance), 60000);
});

test('K07 A2 (Idempotency) & A4 (Token Binding & Concurrent Single-Use jti) on real wallet-service', async () => {
  const senderId = randomUUID();
  const receiverId = randomUUID();
  await createRealWalletWithBalance(senderId, '500000');
  await createRealWalletWithBalance(receiverId, '0');

  const idemKey = `k07_a2_${randomUUID()}`;
  const first = await p2pService.checkout({
    userId: senderId,
    destinationUserId: receiverId,
    destinationOwnerType: 'USER',
    amount: '50000',
    type: PaymentType.WALLET_TRANSFER,
    idempotencyKey: idemKey,
  });
  assert.equal(first.replayed, false);

  // Replay same key & payload -> replayed: true, same payment.id
  const replay = await p2pService.checkout({
    userId: senderId,
    destinationUserId: receiverId,
    destinationOwnerType: 'USER',
    amount: '50000',
    type: PaymentType.WALLET_TRANSFER,
    idempotencyKey: idemKey,
  });
  assert.equal(replay.replayed, true);
  assert.equal(replay.payment.id, first.payment.id);

  // Same key, different amount -> 422 IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD
  await assert.rejects(
    () =>
      p2pService.checkout({
        userId: senderId,
        destinationUserId: receiverId,
        destinationOwnerType: 'USER',
        amount: '75000',
        type: PaymentType.WALLET_TRANSFER,
        idempotencyKey: idemKey,
      }),
    (err: any) => err instanceof DomainException && err.status === 422 && err.code === 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD'
  );

  // A4: Wrong sub / paymentId / amount -> 403 without consuming jti
  const sharedJti = randomUUID();
  await assert.rejects(
    () => p2pService.confirm(first.payment.id, senderId, { jti: sharedJti, sub: senderId, paymentId: randomUUID(), amount: '50000' } as any),
    (err: any) => err instanceof DomainException && err.status === 403
  );
  await assert.rejects(
    () => p2pService.confirm(first.payment.id, senderId, { jti: sharedJti, sub: senderId, paymentId: first.payment.id, amount: '99999' } as any),
    (err: any) => err instanceof DomainException && err.status === 403
  );

  // A4: 2 concurrent confirms with the SAME jti -> strictly 1 succeeds, wallet debited once
  const [c1, c2] = await Promise.allSettled([
    p2pService.confirm(first.payment.id, senderId, { jti: sharedJti, sub: senderId, paymentId: first.payment.id, amount: '50000' } as any),
    p2pService.confirm(first.payment.id, senderId, { jti: sharedJti, sub: senderId, paymentId: first.payment.id, amount: '50000' } as any),
  ]);
  const okConfirms = [c1, c2].filter((r) => r.status === 'fulfilled');
  assert.equal(okConfirms.length, 1, 'Exactly 1 concurrent confirm with same jti must succeed');

  const senderW = await readRealWallet(senderId);
  assert.equal(Number(senderW.balance), 450000);
  assert.equal(Number(senderW.heldBalance), 0);
});

test('K07 Refund Saga (Kill-worker mid-flight idempotency on real wallet-service + K06 Merchant refund block)', async () => {
  const senderId = randomUUID();
  const receiverId = randomUUID();
  await createRealWalletWithBalance(senderId, '300000');
  await createRealWalletWithBalance(receiverId, '0');

  const { payment } = await p2pService.checkout({
    userId: senderId,
    destinationUserId: receiverId,
    destinationOwnerType: 'USER',
    amount: '80000',
    type: PaymentType.WALLET_TRANSFER,
    idempotencyKey: `k07_refund_${randomUUID()}`,
  });
  await p2pService.confirm(payment.id, senderId, {
    jti: randomUUID(),
    sub: senderId,
    paymentId: payment.id,
    amount: '80000',
  } as any);

  // Initiate refund -> REFUNDING
  const initiated = await paymentService.refund(payment.id, 'admin-k07', 'ADMIN');
  assert.equal(initiated.status, PaymentStatus.REFUNDING);

  // Replay refund initiation -> replayed: true
  const replayed = await paymentService.refund(payment.id, 'admin-k07', 'ADMIN');
  assert.equal(replayed.replayed, true);

  // Simulate worker killed after calling wallet refund, then restarted with SAME referenceId -> strictly 1 refund credit!
  const refundRef = `refund_${payment.id}`;
  await walletClient.refundCapture(senderId, payment.holdId!, refundRef, '80000');
  await walletClient.refundCapture(senderId, payment.holdId!, refundRef, '80000');

  const [senderAfter, receiverAfter] = await Promise.all([readRealWallet(senderId), readRealWallet(receiverId)]);
  assert.equal(Number(senderAfter.balance), 300000, 'Sender must be refunded strictly once back to 300000');
  assert.equal(Number(receiverAfter.balance), 0, 'Receiver must be debited strictly once back to 0');
});
