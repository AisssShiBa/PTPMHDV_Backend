import test from 'node:test';
import assert from 'node:assert/strict';
import { LedgerDirection, OwnerType, Prisma, SystemWalletCode, TransferType, WalletStatus } from '@prisma/client';
import { LedgerService } from '../src/services/ledger.service';
import { captureSchema, promoRefundSchema, promoSettleSchema } from '../src/validations/wallet.validation';

function makeWallet(overrides: Partial<any>) {
  return {
    id: 1,
    userId: null,
    ownerType: OwnerType.USER,
    systemCode: null,
    balance: new Prisma.Decimal('0.00'),
    heldBalance: new Prisma.Decimal('0.00'),
    currency: 'VND',
    status: WalletStatus.ACTIVE,
    kycTier: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

test('W2 validation: captureSchema accepts optional non-negative subsidyAmount and rejects negative/float noise', () => {
  const valid = captureSchema.safeParse({
    params: { userId: '11111111-1111-4111-8111-111111111111' },
    query: {},
    body: { referenceId: 'hold-1', subsidyAmount: '20000' },
  });
  assert.equal(valid.success, true);

  const invalid = captureSchema.safeParse({
    params: { userId: '11111111-1111-4111-8111-111111111111' },
    query: {},
    body: { referenceId: 'hold-1', subsidyAmount: '-500' },
  });
  assert.equal(invalid.success, false);

  const settleOk = promoSettleSchema.safeParse({
    body: { referenceId: 'pay-1', amount: '100000', destinationOwnerType: 'SYSTEM' },
  });
  assert.equal(settleOk.success, true);

  const refundOk = promoRefundSchema.safeParse({
    body: { referenceId: 'ref-1', originalReferenceId: 'pay-1', amount: '100000' },
  });
  assert.equal(refundOk.success, true);
});

test('W3 ledger: moveMoneyWithSubsidyTxInternal writes balanced 3-leg double-entry (USER + PROMO = DEST)', async () => {
  const ledger = new LedgerService();
  const userWallet = makeWallet({ id: 10, userId: 'u-1', ownerType: OwnerType.USER, balance: new Prisma.Decimal('100000.00'), heldBalance: new Prisma.Decimal('80000.00') });
  const promoWallet = makeWallet({ id: 4, ownerType: OwnerType.SYSTEM, systemCode: SystemWalletCode.PROMO, balance: new Prisma.Decimal('0.00') });
  const settlementWallet = makeWallet({ id: 1, ownerType: OwnerType.SYSTEM, systemCode: SystemWalletCode.SETTLEMENT, balance: new Prisma.Decimal('0.00') });

  const balances = new Map<number, { balance: Prisma.Decimal; heldBalance: Prisma.Decimal }>([
    [10, { balance: userWallet.balance, heldBalance: userWallet.heldBalance }],
    [4, { balance: promoWallet.balance, heldBalance: promoWallet.heldBalance }],
    [1, { balance: settlementWallet.balance, heldBalance: settlementWallet.heldBalance }],
  ]);
  const createdEntries: any[] = [];
  const outboxEvents: any[] = [];

  const tx: any = {
    ledgerEntry: {
      findUnique: async () => null,
      create: async ({ data }: any) => {
        createdEntries.push(data);
        return data;
      },
    },
    wallet: {
      update: async ({ where, data }: any) => {
        const cur = balances.get(where.id)!;
        if (data.heldBalance?.decrement) {
          cur.heldBalance = cur.heldBalance.sub(data.heldBalance.decrement);
        }
        if (data.balance?.decrement) {
          cur.balance = cur.balance.sub(data.balance.decrement);
        }
        if (data.balance?.increment) {
          cur.balance = cur.balance.add(data.balance.increment);
        }
        return makeWallet({ id: where.id, balance: cur.balance, heldBalance: cur.heldBalance });
      },
    },
    walletOutboxEvent: {
      create: async ({ data }: any) => {
        outboxEvents.push(data);
        return data;
      },
    },
  };

  const result = await ledger.moveMoneyWithSubsidyTxInternal(tx, {
    fromWallet: userWallet,
    promoWallet,
    toWallet: settlementWallet,
    userAmount: new Prisma.Decimal('80000.00'),
    subsidyAmount: new Prisma.Decimal('20000.00'),
    referenceId: 'hold-sub-1',
    transferType: TransferType.PAYMENT,
    consumeHeldFrom: true,
  });

  assert.equal(result.replayed, false);
  assert.equal(balances.get(10)!.balance.toFixed(2), '20000.00');
  assert.equal(balances.get(10)!.heldBalance.toFixed(2), '0.00');
  assert.equal(balances.get(4)!.balance.toFixed(2), '-20000.00');
  assert.equal(balances.get(1)!.balance.toFixed(2), '100000.00');

  assert.equal(createdEntries.length, 3);
  const txIds = new Set(createdEntries.map((e) => e.transactionId));
  assert.equal(txIds.size, 1);

  const net = createdEntries.reduce(
    (sum, e) => (e.direction === LedgerDirection.CREDIT ? sum.add(e.amount) : sum.sub(e.amount)),
    new Prisma.Decimal(0)
  );
  assert.equal(net.toFixed(2), '0.00');
  assert.equal(outboxEvents.length, 1);
  assert.equal(outboxEvents[0].payload.amount, '80000.00');
});

test('W3 ledger: reverseMoneyWithSubsidyTxInternal refunds userAmount to USER and subsidyAmount to PROMO', async () => {
  const ledger = new LedgerService();
  const settlementWallet = makeWallet({ id: 1, ownerType: OwnerType.SYSTEM, systemCode: SystemWalletCode.SETTLEMENT, balance: new Prisma.Decimal('100000.00') });
  const userWallet = makeWallet({ id: 10, userId: 'u-1', ownerType: OwnerType.USER, balance: new Prisma.Decimal('20000.00') });
  const promoWallet = makeWallet({ id: 4, ownerType: OwnerType.SYSTEM, systemCode: SystemWalletCode.PROMO, balance: new Prisma.Decimal('-20000.00') });

  const balances = new Map<number, Prisma.Decimal>([
    [1, settlementWallet.balance],
    [10, userWallet.balance],
    [4, promoWallet.balance],
  ]);
  const createdEntries: any[] = [];

  const tx: any = {
    ledgerEntry: {
      findUnique: async () => null,
      create: async ({ data }: any) => {
        createdEntries.push(data);
        return data;
      },
    },
    wallet: {
      update: async ({ where, data }: any) => {
        let cur = balances.get(where.id)!;
        if (data.balance?.decrement) cur = cur.sub(data.balance.decrement);
        if (data.balance?.increment) cur = cur.add(data.balance.increment);
        balances.set(where.id, cur);
        return makeWallet({ id: where.id, balance: cur });
      },
    },
    walletOutboxEvent: {
      create: async ({ data }: any) => data,
    },
  };

  const result = await ledger.reverseMoneyWithSubsidyTxInternal(tx, {
    fromWallet: settlementWallet,
    toWallet: userWallet,
    promoWallet,
    userAmount: new Prisma.Decimal('80000.00'),
    subsidyAmount: new Prisma.Decimal('20000.00'),
    referenceId: 'refund-sub-1',
  });

  assert.equal(result.replayed, false);
  assert.equal(balances.get(1)!.toFixed(2), '0.00');
  assert.equal(balances.get(10)!.toFixed(2), '100000.00');
  assert.equal(balances.get(4)!.toFixed(2), '0.00');
  assert.equal(createdEntries.length, 3);
  const net = createdEntries.reduce(
    (sum, e) => (e.direction === LedgerDirection.CREDIT ? sum.add(e.amount) : sum.sub(e.amount)),
    new Prisma.Decimal(0)
  );
  assert.equal(net.toFixed(2), '0.00');
});
