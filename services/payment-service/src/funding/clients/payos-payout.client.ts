import { createHmac } from 'node:crypto';
import { DomainException } from '../../utils/domain.exception';
import type { PayoutDestination, PayoutOutcome } from './payout.client';

const DEFAULT_PAYOS_API_URL = 'https://api-merchant.payos.vn';
const DEFAULT_TIMEOUT_MS = 15_000;

interface PayosPayoutTransaction {
  id?: string;
  referenceId?: string;
  reference?: string | null;
  state?: string;
  errorCode?: string | null;
  errorMessage?: string | null;
}

interface PayosPayoutRecord {
  id?: string;
  referenceId?: string;
  approvalState?: string;
  transactions?: PayosPayoutTransaction[];
}

interface PayosEnvelope<T> {
  code?: string;
  desc?: string;
  data?: T;
}

// Kiểm tra thông số bắt buộc
export function payosPayoutConfig() {
  const clientId = process.env.PAYOS_PAYOUT_CLIENT_ID?.trim() || '';
  const apiKey = process.env.PAYOS_PAYOUT_API_KEY?.trim() || '';
  const checksumKey = process.env.PAYOS_PAYOUT_CHECKSUM_KEY?.trim() || '';
  const baseUrl = (process.env.PAYOS_API_URL?.trim() || DEFAULT_PAYOS_API_URL).replace(/\/+$/, '');
  return { clientId, apiKey, checksumKey, baseUrl };
}

export function isPayosPayoutConfigured(): boolean {
  const cfg = payosPayoutConfig();
  return Boolean(cfg.clientId && cfg.apiKey && cfg.checksumKey);
}

function deepSortObject(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => deepSortObject(item));
  }
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = deepSortObject((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

// Tạo chữ ký qua header
export function signPayosPayoutBody(body: Record<string, unknown>, checksumKey: string): string {
  const sorted = deepSortObject(body) as Record<string, unknown>;
  const queryString = Object.keys(sorted)
    .sort()
    .map((key) => {
      const raw = sorted[key];
      let strValue: string;
      if (raw === null || raw === undefined) {
        strValue = '';
      } else if (typeof raw === 'object') {
        strValue = JSON.stringify(raw);
      } else {
        strValue = String(raw);
      }
      return `${encodeURIComponent(key)}=${encodeURIComponent(strValue)}`;
    })
    .join('&');

  return createHmac('sha256', checksumKey).update(queryString, 'utf8').digest('hex');
}

// Đọc trạng thái từ transaction[0].state của PayOS và quy đổi về PayOutcome nội bộ.
export function mapPayosPayoutRecordToOutcome(record: PayosPayoutRecord): PayoutOutcome {
  const tx = record.transactions?.[0];
  const state = (tx?.state || record.approvalState || '').toUpperCase();

  // SUCCEEDED / COMPLETE -> SUCCESS
  if (state === 'SUCCEEDED' || state === 'COMPLETED') {
    return {
      outcome: 'SUCCESS',
      bankTransactionId: tx?.reference || tx?.id || record.id || null,
      failureCode: null,
    };
  }

  // FAILED / REJECTED / CANCELLED -> FAILED
  if (state === 'FAILED' || state === 'REJECTED' || state === 'CANCELLED') {
    return {
      outcome: 'FAILED',
      bankTransactionId: tx?.reference || tx?.id || record.id || null,
      failureCode: tx?.errorCode || state,
    };
  }

  // Các trạng thái khác sẽ là PENDING
  return { outcome: 'PENDING' };
}

export class PayosPayoutClient {
  // Kiểm tra cấu hình
  assertConfigured(): void {
    if (!isPayosPayoutConfigured()) {
      throw new DomainException(503, 'PAYOUT_PROVIDER_NOT_CONFIGURED', 'payOS payout provider is not configured');
    }
  }

  // Thao tác rút tiền.
  async payout(providerRef: string, amount: string, destination?: PayoutDestination | null): Promise<PayoutOutcome> {
    this.assertConfigured();
    // 1. Kiểm tra cấu hình.
    if (!destination?.bankBin || !destination?.accountNumber) {
      throw new DomainException(
        400,
        'PAYOUT_DESTINATION_REQUIRED',
        'Bank BIN and recipient account number are required for payOS payout',
      );
    }

    const numericAmount = Number(amount);
    if (!Number.isSafeInteger(numericAmount) || numericAmount <= 0) {
      throw new DomainException(400, 'INVALID_AMOUNT', 'Amount must be a positive integer VND value');
    }

    const cfg = payosPayoutConfig();
    //2. Tạo payload
    const body = {
      referenceId: providerRef,
      amount: numericAmount,
      description: 'Rut tien FinVault',
      toBin: destination.bankBin,
      toAccountNumber: destination.accountNumber,
    };
    //3. Ký payload
    const signature = signPayosPayoutBody(body, cfg.checksumKey);

    //4. Nhận kết quả và sử lý
    const response = await this.request<PayosPayoutRecord>('POST', '/v1/payouts', {
      body,
      extraHeaders: {
        'x-idempotency-key': providerRef,
        'x-signature': signature,
      },
    });

    if (response.code === '00' && response.data) {
      return mapPayosPayoutRecordToOutcome(response.data);
    }

    // Các lỗi từ chối nghiệp vụ khác mã 00 trươc khi tiền được chuyển đi
    // chỉ được xem là FAILED khi payOS từ chối rõ ràng về dữ liệu đầu vào 
    // số dư; còn các lỗi đường truyền không rõ ràng /HTTP 5xx sẽ nếm ra \
    // ngoại lệ (throw) để CashOutService chuyển giao dịch sang PAYOUT_PENDING
    // và đối soát lại thông qua hàm query().
    if (response.code && response.code !== '00') {
      return {
        outcome: 'FAILED',
        bankTransactionId: null,
        failureCode: `PAYOS_${response.code}`,
      };
    }

    return { outcome: 'PENDING' };
  }

  // Dùng để truy vấn/ đối soát trạng thái thực tês của một lệnh rút tiền đã gửi sang PayOS theo mã
  async query(providerRef: string): Promise<PayoutOutcome | null> {
    this.assertConfigured();
    const qs = new URLSearchParams({ referenceId: providerRef, limit: '5' }).toString();
    const response = await this.request<{ payouts?: PayosPayoutRecord[] }>('GET', `/v1/payouts?${qs}`);

    if (response.code !== '00' || !response.data?.payouts) {
      return null;
    }

    const match = response.data.payouts.find((item) => item.referenceId === providerRef);
    return match ? mapPayosPayoutRecordToOutcome(match) : null;
  }

  private async request<T>(
    method: 'GET' | 'POST',
    path: string,
    options: { body?: Record<string, unknown>; extraHeaders?: Record<string, string> } = {},
  ): Promise<PayosEnvelope<T>> {
    const cfg = payosPayoutConfig();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

    try {
      const res = await fetch(`${cfg.baseUrl}${path}`, {
        method,
        headers: {
          'x-client-id': cfg.clientId,
          'x-api-key': cfg.apiKey,
          ...(options.body ? { 'Content-Type': 'application/json' } : {}),
          ...(options.extraHeaders || {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });

      const text = await res.text();
      if (res.status >= 500) {
        throw new Error(`payOS payout HTTP ${res.status}`);
      }

      let parsed: PayosEnvelope<T>;
      try {
        parsed = JSON.parse(text) as PayosEnvelope<T>;
      } catch {
        throw new Error(`payOS payout non-JSON response (HTTP ${res.status})`);
      }

      if (!res.ok && !parsed.code) {
        throw new Error(`payOS payout HTTP ${res.status}`);
      }
      return parsed;
    } finally {
      clearTimeout(timer);
    }
  }
}
