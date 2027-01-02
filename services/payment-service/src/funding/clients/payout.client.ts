import { DomainException } from '../../utils/domain.exception';
import { mockPayoutEnabled, MockPayoutService, type MockPayoutRow } from '../services/mock-payout.service';
import { PayosPayoutClient } from './payos-payout.client';

export type PayoutDestination = {
  bankBin: string;
  accountNumber: string;
};

export type PayoutOutcome =
  | { outcome: 'SUCCESS' | 'FAILED'; bankTransactionId: string | null; failureCode: string | null }
  // PENDING is a first-class result: the bank may or may not have moved money,
  // so the caller must reconcile before it can conclude anything.
  | { outcome: 'PENDING' };

export function formatPayoutDestination(bankBin: string, accountNumber: string): string {
  return `${bankBin.trim()}|${accountNumber.trim()}`;
}

export function parsePayoutDestination(raw?: string | null): PayoutDestination | null {
  if (!raw) return null;
  const parts = raw.split('|');
  if (parts.length !== 2) return null;
  const [bankBin, accountNumber] = parts.map((p) => p.trim());
  if (!/^\d{6}$/.test(bankBin) || !/^[A-Za-z0-9]{4,30}$/.test(accountNumber)) {
    return null;
  }
  return { bankBin, accountNumber };
}

export function resolvePayoutProvider(): 'payos' | 'mock' {
  const configured = process.env.PAYOUT_PROVIDER?.trim().toLowerCase();
  return configured === 'payos' ? 'payos' : 'mock';
}

/* 
Điểm kết nối trung gian (seam) giữ luồng xử lý tiền (cash-out) và thành phần thực sự
giao tiếp với ngân hàng. Hỗ trơ mock có lưu bền vững vào DB (mặc định cho test/dev)
và payOS Payout API khi PAYOUT_PROVIDER=payos. Một provider chưa được cấu hình phải 
báo lỗi chặn ngay (fail closed) trước khi thực hiện giữ tiền (hold) trong ví, thay
vì âm thầm trả về SUCCESS.
*/
 export class PayoutClient {
  constructor(
    private readonly mock: MockPayoutService = new MockPayoutService(),
    private readonly payos: PayosPayoutClient = new PayosPayoutClient(),
  ) {}

  assertConfigured(destination?: PayoutDestination | null): void {
    if (resolvePayoutProvider() === 'payos') {
      this.payos.assertConfigured();
      if (destination === null) {
        throw new DomainException(
          400,
          'PAYOUT_DESTINATION_REQUIRED',
          'Bank BIN and recipient account number are required for payOS payout',
        );
      }
      return;
    }
    if (!mockPayoutEnabled()) {
      throw new DomainException(503, 'PAYOUT_PROVIDER_NOT_CONFIGURED', 'No payout provider is configured');
    }
  }

  //Thực hiện điều phối rút/ chi tiền sang đúng nhà cung cấp.
  async payout(
    providerRef: string,
    amount: string,
    destination?: PayoutDestination | null,
  ): Promise<PayoutOutcome> {
    if (resolvePayoutProvider() === 'payos') {
      this.assertConfigured(destination ?? null);
      return this.payos.payout(providerRef, amount, destination);
    }
    this.assertConfigured();
    return toOutcome(await this.mock.payout(providerRef, amount));
  }

  // Reads the provider's verdict without creating one. Recovery uses this so a
  // row that was already sent is never re-sent under a different reference.
  async query(providerRef: string): Promise<PayoutOutcome | null> {
    if (resolvePayoutProvider() === 'payos') {
      this.payos.assertConfigured();
      return this.payos.query(providerRef);
    }
    this.assertConfigured();
    const row = await this.mock.query(providerRef);
    return row ? toOutcome(row) : null;
  }
}

function toOutcome(row: MockPayoutRow): PayoutOutcome {
  return row.result === 'PENDING'
    ? { outcome: 'PENDING' }
    : { outcome: row.result, bankTransactionId: row.bankTransactionId, failureCode: row.failureCode };
}
