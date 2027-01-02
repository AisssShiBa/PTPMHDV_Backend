import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainException } from '../../utils/domain.exception';

const DEFAULT_PAYOS_API_URL = 'https://api-merchant.payos.vn';
const DEFAULT_TIMEOUT_MS = 15_000;

export interface PayosPaymentLinkResult {
  checkoutUrl: string;
  paymentLinkId: string;
  orderCode: number;
  qrCode?: string;
  status?: string;
}

export interface PayosPaymentInfo {
  id: string;
  orderCode: number;
  amount: number;
  amountPaid: number;
  amountRemaining: number;
  status: string;
  transactions?: Array<{
    reference?: string;
    amount?: number;
    transactionDateTime?: string;
    counterAccountBankId?: string | null;
  }>;
}

export interface PayosWebhookPayload {
  code: string;
  desc: string;
  success?: boolean;
  data: Record<string, unknown>;
  signature: string;
}

interface PayosEnvelope<T> {
  code?: string;
  desc?: string;
  data?: T;
}

export function payosTopupConfig() {
  const clientId = process.env.PAYOS_CLIENT_ID?.trim() || '';
  const apiKey = process.env.PAYOS_API_KEY?.trim() || '';
  const checksumKey = process.env.PAYOS_CHECKSUM_KEY?.trim() || '';
  const baseUrl = (process.env.PAYOS_API_URL?.trim() || DEFAULT_PAYOS_API_URL).replace(/\/+$/, '');
  const returnUrl = process.env.PAYOS_RETURN_URL?.trim() || '';
  const cancelUrl = process.env.PAYOS_CANCEL_URL?.trim() || returnUrl;
  return { clientId, apiKey, checksumKey, baseUrl, returnUrl, cancelUrl };
}

// Kiểm tra cấu hình PayOs
export function isPayosTopupConfigured(): boolean {
  const cfg = payosTopupConfig();
  return Boolean(cfg.clientId && cfg.apiKey && cfg.checksumKey && cfg.returnUrl);
}

// Tạo chữ ký kỳ vọng cho object
export function signPayosPaymentRequest(
  params: { amount: number; cancelUrl: string; description: string; orderCode: number; returnUrl: string },
  checksumKey: string,
): string {
  const data =
    `amount=${params.amount}` +
    `&cancelUrl=${params.cancelUrl}` +
    `&description=${params.description}` +
    `&orderCode=${params.orderCode}` +
    `&returnUrl=${params.returnUrl}`;
  return createHmac('sha256', checksumKey).update(data, 'utf8').digest('hex');
}

function sortObjDataByKey(object: Record<string, unknown>): Record<string, unknown> {
  const ordered: Record<string, unknown> = {};
  for (const key of Object.keys(object).sort()) {
    ordered[key] = object[key];
  }
  return ordered;
}

// Tạo chữ ký kỳ vọng cho object
export function signPayosWebhookData(data: Record<string, unknown>, checksumKey: string): string {
  const sorted = sortObjDataByKey(data);
  const dataQueryStr = Object.keys(sorted)
    .map((key) => {
      let value = sorted[key];
      if (Array.isArray(value)) {
        value = JSON.stringify(value.map((item) => (item && typeof item === 'object' ? sortObjDataByKey(item as Record<string, unknown>) : item)));
      } else if (value !== null && typeof value === 'object') {
        value = JSON.stringify(sortObjDataByKey(value as Record<string, unknown>));
      }
      if (value === null || value === undefined || value === 'undefined' || value === 'null') {
        value = '';
      }
      return `${key}=${String(value)}`;
    })
    .join('&');

  return createHmac('sha256', checksumKey).update(dataQueryStr, 'utf8').digest('hex');
}

// Xác thực webhook PayOS gửi về
export function verifyPayosWebhookSignature(payload: unknown, checksumKey: string): { ok: true; payload: PayosWebhookPayload } | { ok: false; reason: string } {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, reason: 'missing body' };
  }
  const body = payload as Record<string, unknown>;
  if (typeof body.signature !== 'string' || !/^[0-9a-fA-F]{64}$/.test(body.signature)) {
    return { ok: false, reason: 'invalid signature format' };
  }
  if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)) {
    return { ok: false, reason: 'missing data object' };
  }

  const expected = signPayosWebhookData(body.data as Record<string, unknown>, checksumKey);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(body.signature.toLowerCase(), 'utf8');
  if (expectedBuf.length !== providedBuf.length || !timingSafeEqual(expectedBuf, providedBuf)) {
    return { ok: false, reason: 'signature mismatch' };
  }

  return { ok: true, payload: body as unknown as PayosWebhookPayload };
}

export function appendQueryParam(baseUrl: string, key: string, value: string): string {
  const url = new URL(baseUrl);
  url.searchParams.set(key, value);
  return url.toString();
}

export class PayosTopupClient {
  // Kiểm tra cấu hình
  assertConfigured(): void {
    if (!isPayosTopupConfigured()) {
      throw new DomainException(503, 'TOPUP_PROVIDER_NOT_CONFIGURED', 'payOS top-up provider is not configured');
    }
  }

  // Tạo link thanh toán VietQR trên PayOS (nạp tiền)
  async createPaymentLink(input: {
    orderCode: number;
    amount: number;
    description: string;
    topupId: string;
    expiredAtSeconds: number;
  }): Promise<PayosPaymentLinkResult> {
    // 1. Gọi lấy config 
    this.assertConfigured();
    const cfg = payosTopupConfig();

    // 2. Thêm topupId vào 
    const returnUrl = appendQueryParam(cfg.returnUrl, 'topupId', input.topupId);
    const cancelUrl = appendQueryParam(appendQueryParam(cfg.cancelUrl, 'topupId', input.topupId), 'cancelled', '1');
    const description = input.description.slice(0, 25);

    // 3. Ký payload 
    const signature = signPayosPaymentRequest(
      {
        amount: input.amount,
        cancelUrl,
        description,
        orderCode: input.orderCode,
        returnUrl,
      },
      cfg.checksumKey,
    );

    // 4. Gửi API cho PayOS
    const envelope = await this.request<PayosPaymentLinkResult>('POST', '/v2/payment-requests', {
      orderCode: input.orderCode,
      amount: input.amount,
      description,
      returnUrl,
      cancelUrl,
      expiredAt: input.expiredAtSeconds,
      signature,
    });

    // 5. Lỗi thì ném mã
    if (envelope.code !== '00' || !envelope.data?.checkoutUrl) {
      throw new DomainException(
        502,
        'PAYOS_TOPUP_CREATE_FAILED',
        envelope.desc || 'Failed to create payOS payment link',
      );
    }

    return envelope.data;
  }

  // Truy vấn trạng thái giao dịch
  async getPaymentLinkInfo(orderCode: number): Promise<PayosPaymentInfo | null> {
    const cfg = payosTopupConfig();
    if (!cfg.clientId || !cfg.apiKey) return null;

    try {
      const envelope = await this.request<PayosPaymentInfo>('GET', `/v2/payment-requests/${orderCode}`);
      if (envelope.code !== '00' || !envelope.data) return null;
      return envelope.data;
    } catch {
      return null;
    }
  }

  // Hàm gọi HTTP 
  private async request<T>(method: 'GET' | 'POST', path: string, body?: Record<string, unknown>): Promise<PayosEnvelope<T>> {
    const cfg = payosTopupConfig();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

    try {
      const res = await fetch(`${cfg.baseUrl}${path}`, {
        method,
        headers: {
          'x-client-id': cfg.clientId,
          'x-api-key': cfg.apiKey,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const text = await res.text();
      if (res.status >= 500) {
        throw new Error(`payOS topup HTTP ${res.status}`);
      }
      return JSON.parse(text) as PayosEnvelope<T>;
    } finally {
      clearTimeout(timer);
    }
  }
}
