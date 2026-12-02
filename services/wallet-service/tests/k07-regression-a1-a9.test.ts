import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { PrismaClient, OwnerType, SystemWalletCode, TransferType, LedgerDirection, HoldStatus } from '@prisma/client';
import { LedgerService } from '../src/services/ledger.service';
import { WalletHoldService } from '../src/services/wallet-hold.service';
import { LimitService } from '../src/services/limit.service';
import { ReconciliationService } from '../src/services/reconciliation.service';
import { seedLimitPolicies } from '../prisma/seed';
import { getVnDay } from '../src/utils/timezone.helper';
import { DomainException } from '../src/utils/domain.exception';

const prisma = new PrismaClient();
const ledgerService = new LedgerService();
const limitService = new LimitService();
const holdService = new WalletHoldService(ledgerService, limitService);
const reconService = new ReconciliationService();

async function assertIsolatedK07Database() {
  const rows = await prisma.$queryRaw<Array<{ db: string }>>`SELECT current_database() AS db`;
  const dbName = rows[0]?.db ?? '';
  if (!dbName.endsWith('_k07_test')) {
    throw new Error(`SAFETY ABORT: Refusing to run K07 test on non-test database "${dbName}"`);
  }
}

async function ensureClearingTopupWallet() {
  return prisma.wallet.upsert({
    where: { systemCode: SystemWalletCode.CLEARING_TOPUP },
    create: {
      ownerType: OwnerType.SYSTEM,
      systemCode: SystemWalletCode.CLEARING_TOPUP,
      balance: 0,
      heldBalance: 0,
      currency: 'VND',
    },
    update: {},
  });
}

async function createFundedUserWallet(initialBalance: string, kycTier: number) {
  const userId = randomUUID();
  const wallet = await prisma.wallet.create({
    data: {
      userId,
      ownerType: OwnerType.USER,
      balance: 0,
      heldBalance: 0,
      currency: 'VND',
      kycTier,
    },
  });

  if (BigInt(initialBalance) > 0n) {
    await ledgerService.credit(userId, {
      amount: initialBalance,
      referenceId: `k07_fund_${randomUUID()}`,
      transferType: TransferType.TOPUP,
      systemCode: SystemWalletCode.CLEARING_TOPUP,
      note: 'K07 initial funding from CLEARING_TOPUP',
    });
  }

  return { userId, walletId: wallet.id };
}

before(async () => {
  await assertIsolatedK07Database();
  await seedLimitPolicies();
  await ensureClearingTopupWallet();
});

after(async () => {
  await prisma.$disconnect();
});

test('K07 A1-Wallet (10/10 rounds): 20 parallel 60k holds on 100k wallet -> strictly 1/20 succeeds, balance 40k, ledger balanced', async () => {
  for (let round = 1; round <= 10; round += 1) {
    const userA = await createFundedUserWallet('100000', 1);
    const userB = await createFundedUserWallet('0', 1);
    const expiresAtIso = new Date(Date.now() + 5 * 60 * 1000).toISOString();

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, async (_, i) => {
        const ref = `k07_a1_r${round}_${i}_${randomUUID()}`;
        await holdService.createHold(
          userA.userId,
          '60000',
          ref,
          expiresAtIso,
          OwnerType.USER,
          userB.userId,
          OwnerType.USER
        );
        return ref;
      })
    );

    const succeeded = results.filter((r): r is PromiseFulfilledResult<string> => r.status === 'fulfilled');
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');

    assert.equal(succeeded.length, 1, `Round ${round}: expected strictly 1/20 hold to succeed, got ${succeeded.length}`);
    assert.equal(failed.length, 19, `Round ${round}: expected 19/20 holds to fail`);

    const winnerRef = succeeded[0].value;
    await holdService.captureHold(userA.userId, winnerRef);

    const [freshA, freshB] = await Promise.all([
      prisma.wallet.findUniqueOrThrow({ where: { id: userA.walletId } }),
      prisma.wallet.findUniqueOrThrow({ where: { id: userB.walletId } }),
    ]);

    assert.equal(freshA.balance.toFixed(2), '40000.00', `Round ${round}: wallet A must be 40000.00`);
    assert.equal(freshA.heldBalance.toFixed(2), '0.00', `Round ${round}: wallet A heldBalance must be 0.00`);
    assert.equal(freshB.balance.toFixed(2), '60000.00', `Round ${round}: wallet B must be 60000.00`);
  }
});

test('K07 A9 & S6 (10/10 rounds + explicit K + GMT+7): enforces PER_TXN, PER_DAY, S6 concurrency with zero rejected side-effects and accurate reserve release', async () => {
  const policy0 = await prisma.limitPolicy.findUniqueOrThrow({ where: { kycTier: 0 } });
  const perTxnInt = BigInt(policy0.perTxn.toFixed(0));
  const perDayInt = BigInt(policy0.perDay.toFixed(0));
  const today = getVnDay(new Date());

  // 1. Seed wallet with 2,000,000 VND (> perDay) from CLEARING_TOPUP so limits trigger before balance
  const user = await createFundedUserWallet('2000000', 0);
  const receiver = await createFundedUserWallet('0', 1);
  const expiresAtIso = new Date(Date.now() + 5 * 60 * 1000).toISOString();

  // 1A. Over perTxn -> 422 LIMIT_EXCEEDED (PER_TXN) with zero side effects
  const overPerTxn = (perTxnInt + 1n).toString();
  await assert.rejects(
    () => holdService.createHold(user.userId, overPerTxn, `k07_a9_pertxn_${randomUUID()}`, expiresAtIso, OwnerType.USER, receiver.userId, OwnerType.USER),
    (err: unknown) => err instanceof DomainException && err.status === 422 && err.code === 'LIMIT_EXCEEDED'
  );
  const walletAfterPerTxn = await prisma.wallet.findUniqueOrThrow({ where: { id: user.walletId } });
  assert.equal(walletAfterPerTxn.balance.toFixed(2), '2000000.00');
  assert.equal(walletAfterPerTxn.heldBalance.toFixed(2), '0.00');

  // 1B. Sequential orders under perTxn up to explicit K = floor(perDay / 200000)
  const stepAmount = perTxnInt >= 200000n ? 200000n : perTxnInt;
  const K = Number(perDayInt / stepAmount);
  assert.ok(K >= 1, 'Expected K >= 1 from seeded Tier 0 policy');

  const createdRefs: string[] = [];
  for (let i = 0; i < K; i += 1) {
    const ref = `k07_a9_seq_${i}_${randomUUID()}`;
    await holdService.createHold(user.userId, stepAmount.toString(), ref, expiresAtIso, OwnerType.USER, receiver.userId, OwnerType.USER);
    createdRefs.push(ref);
  }

  // (K + 1)th order must fail with 422 LIMIT_EXCEEDED (PER_DAY) and zero side effects
  const usageBeforeReject = await prisma.userDailyUsage.findUniqueOrThrow({
    where: { userId_day: { userId: user.userId, day: today } },
  });
  await assert.rejects(
    () => holdService.createHold(user.userId, stepAmount.toString(), `k07_a9_overday_${randomUUID()}`, expiresAtIso, OwnerType.USER, receiver.userId, OwnerType.USER),
    (err: unknown) => err instanceof DomainException && err.status === 422 && err.code === 'LIMIT_EXCEEDED'
  );
  const usageAfterReject = await prisma.userDailyUsage.findUniqueOrThrow({
    where: { userId_day: { userId: user.userId, day: today } },
  });
  assert.equal(usageAfterReject.spentDay.toFixed(2), usageBeforeReject.spentDay.toFixed(2));

  // Capture first hold, release second hold (if K >= 2) -> spentDay retains captured amount, refunds released reserve
  await holdService.captureHold(user.userId, createdRefs[0]);
  if (createdRefs.length >= 2) {
    await holdService.releaseHold(user.userId, createdRefs[1]);
    const usageAfterRelease = await prisma.userDailyUsage.findUniqueOrThrow({
      where: { userId_day: { userId: user.userId, day: today } },
    });
    const expectedSpent = (stepAmount * BigInt(K - 1)).toString() + '.00';
    assert.equal(usageAfterRelease.spentDay.toFixed(2), expectedSpent);
  }

  // 2. S6 Concurrency (10 consecutive rounds): 10 parallel 100k holds on Tier 0 -> strictly K_s6 = floor(perDay / 100000) succeed
  const s6Unit = 100000n;
  const K_s6 = Number(perDayInt / s6Unit);
  for (let round = 1; round <= 10; round += 1) {
    const s6User = await createFundedUserWallet('2000000', 0);
    const s6Receiver = await createFundedUserWallet('0', 1);
    const s6Results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        holdService.createHold(
          s6User.userId,
          s6Unit.toString(),
          `k07_s6_r${round}_${i}_${randomUUID()}`,
          expiresAtIso,
          OwnerType.USER,
          s6Receiver.userId,
          OwnerType.USER
        )
      )
    );
    const okCount = s6Results.filter((r) => r.status === 'fulfilled').length;
    const failCount = s6Results.filter((r) => r.status === 'rejected').length;
    assert.equal(okCount, K_s6, `S6 Round ${round}: expected ${K_s6} successes, got ${okCount}`);
    assert.equal(failCount, 10 - K_s6, `S6 Round ${round}: expected ${10 - K_s6} rejections`);

    const [freshW, freshUsage] = await Promise.all([
      prisma.wallet.findUniqueOrThrow({ where: { id: s6User.walletId } }),
      prisma.userDailyUsage.findUniqueOrThrow({ where: { userId_day: { userId: s6User.userId, day: today } } }),
    ]);
    const expectedTotal = `${(s6Unit * BigInt(K_s6)).toString()}.00`;
    assert.equal(freshW.heldBalance.toFixed(2), expectedTotal);
    assert.equal(freshUsage.spentDay.toFixed(2), expectedTotal);
  }

  // 3. GMT+7 day boundary verification with injected Date
  assert.equal(getVnDay(new Date('2026-12-01T16:59:59.000Z')), '2026-12-01');
  assert.equal(getVnDay(new Date('2026-12-01T17:00:00.000Z')), '2026-12-02');
});

test('K07 K17 Full Reconciliation & Ledger Invariants: SUM(balance)=0, SUM(DEBIT)=SUM(CREDIT), isBalanced=true', async () => {
  const sumBalanceRows = await prisma.$queryRaw<Array<{ total: string }>>`
    SELECT COALESCE(SUM("balance"), 0)::text AS total FROM "Wallet"
  `;
  assert.equal(sumBalanceRows[0].total, '0.00', 'System conservation: SUM(Wallet.balance) must be 0.00');

  const debitCreditRows = await prisma.$queryRaw<Array<{ direction: string; total: string }>>`
    SELECT "direction"::text, COALESCE(SUM("amount"), 0)::text AS total
    FROM "LedgerEntry"
    GROUP BY "direction"
  `;
  const debit = debitCreditRows.find((r) => r.direction === LedgerDirection.DEBIT)?.total ?? '0.00';
  const credit = debitCreditRows.find((r) => r.direction === LedgerDirection.CREDIT)?.total ?? '0.00';
  assert.equal(debit, credit, `Ledger double-entry invariant: DEBIT (${debit}) must equal CREDIT (${credit})`);

  const holdDriftRows = await prisma.$queryRaw<Array<{ count: string }>>`
    SELECT COUNT(*)::text AS count
    FROM "Wallet" w
    LEFT JOIN (
      SELECT "sourceWalletId", COALESCE(SUM("amount"), 0) AS pending_sum
      FROM "WalletHold"
      WHERE "status" = ${HoldStatus.PENDING}::"HoldStatus"
      GROUP BY "sourceWalletId"
    ) h ON h."sourceWalletId" = w."id"
    WHERE w."heldBalance" <> COALESCE(h.pending_sum, 0)
  `;
  assert.equal(holdDriftRows[0].count, '0', 'Every wallet.heldBalance must match SUM(PENDING WalletHold.amount)');

  const report = await reconService.runReconciliation('FULL');
  assert.equal(report.isBalanced, true, 'K17 FULL reconciliation must report isBalanced=true');
  assert.equal(report.anomaliesFound, 0, 'K17 FULL reconciliation must report 0 anomalies');
});
