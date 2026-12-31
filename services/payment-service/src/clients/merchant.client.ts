import { internalKey } from '../config/secrets';
import { DomainException } from '../utils/domain.exception';

export interface ResolvedMerchantQrDto {
  merchantId: string;
  outletId: string;
  outletCode: string;
  businessName: string;
  outletName: string;
  active: boolean;
  ownerId?: string;
}

export interface MerchantActiveStatusDto {
  active: boolean;
  status: string;
  ownerId?: string;
  businessName?: string;
}

export class MerchantClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(
    baseUrl: string = process.env.MERCHANT_SERVICE_URL || 'http://merchant-service:3003',
    timeoutMs: number = 5000
  ) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.timeoutMs = timeoutMs;
  }

  // Gọi sang merchant-service khi người dùng tạo đơn thanh toán QR.
  async resolveQr(qrToken: string): Promise<ResolvedMerchantQrDto> {
    // 1. Gửi HTTP.
    // Gọi lúc tạo đơn (Checkout).
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/api/merchants/qr/resolve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-key': internalKey,
        },
        body: JSON.stringify({ token: qrToken }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new DomainException(
        503,
        'MERCHANT_UNAVAILABLE',
        'Không thể kết nối tới dịch vụ cửa hàng. Vui lòng thử lại với cùng mã giao dịch.'
      );
    }

    // 2. Xư lý lỗi để gửi lại.
    if (response.status >= 500) {
      throw new DomainException(
        503,
        'MERCHANT_UNAVAILABLE',
        'Dịch vụ cửa hàng tạm thời gián đoạn. Vui lòng thử lại với cùng mã giao dịch.'
      );
    }

    // 3. Đọc JSON phản hồi.
    let body: any = null;
    try {
      body = await response.json();
    } catch {
      throw new DomainException(
        503,
        'MERCHANT_UNAVAILABLE',
        'Phản hồi từ dịch vụ cửa hàng không hợp lệ.'
      );
    }

    // 4. Xư lý lỗi 4xx.
    if (!response.ok) {
      const code = body?.error?.code || body?.code;
      if (response.status === 400 || code === 'INVALID_QR') {
        throw new DomainException(400, 'INVALID_QR', 'Mã QR thanh toán không hợp lệ hoặc đã bị thay đổi.');
      }
      if (response.status === 404 || code === 'OUTLET_NOT_FOUND') {
        throw new DomainException(404, 'OUTLET_NOT_FOUND', 'Không tìm thấy điểm bán tương ứng với mã QR.');
      }
      if (response.status === 409 || code === 'MERCHANT_NOT_ACTIVE') {
        throw new DomainException(409, 'MERCHANT_NOT_ACTIVE', 'Cửa hàng hiện không hoạt động hoặc chưa được phê duyệt.');
      }
      throw new DomainException(
        response.status,
        code || 'MERCHANT_REJECTED',
        body?.error?.message || 'Không thể xác minh mã QR cửa hàng.'
      );
    }

    // 5. Kiểm tra dữ liệu bắt buộc merchantId và outletId.
    const data = body?.data;
    if (!data || typeof data.merchantId !== 'string' || typeof data.outletId !== 'string') {
      throw new DomainException(
        503,
        'MERCHANT_UNAVAILABLE',
        'Dữ liệu cửa hàng trả về không đầy đủ.'
      );
    }

    //6. Chuẩn hóa return.
    return {
      merchantId: data.merchantId,
      outletId: data.outletId,
      outletCode: String(data.outletCode || ''),
      businessName: String(data.businessName || ''),
      outletName: String(data.outletName || ''),
      active: Boolean(data.active),
      ownerId: typeof data.ownerId === 'string' ? data.ownerId : undefined,
    };
  }

  // - Dùng để kiểm tra trạng thái hoạt động hiện tại của cửa hàng.
  // - Mục đích để chắc chắn cửa hàng vẫn active: true, tráng trường
  // hợp từ lúc quét QR đến lúc nhập PIN của hàng bị Admin khóa.
  async checkMerchantActive(merchantId: string): Promise<MerchantActiveStatusDto> {
    let response: Response;
    // Gọi HTTP sang service merchant.
    // API nà gọi khi xác nhận trả tiền.
    try {
      response = await fetch(
        `${this.baseUrl}/api/merchants/${encodeURIComponent(merchantId)}/active`,
        {
          method: 'GET',
          headers: {
            'x-internal-key': internalKey,
          },
          signal: AbortSignal.timeout(this.timeoutMs),
        }
      );
    } catch {
      throw new DomainException(
        503,
        'MERCHANT_UNAVAILABLE',
        'Không thể kiểm tra trạng thái cửa hàng lúc này. Vui lòng thử lại.'
      );
    }

    // Xử lý như này để cho phép thử lại.
    if (response.status >= 500) {
      throw new DomainException(
        503,
        'MERCHANT_UNAVAILABLE',
        'Dịch vụ cửa hàng tạm thời gián đoạn. Vui lòng thử lại.'
      );
    }

    // Được xử lý riêng, vì merchant này không tồn tại.
    if (response.status === 404) {
      return { active: false, status: 'NOT_FOUND' };
    }

    let body: any = null;
    try {
      body = await response.json();
    } catch {
      throw new DomainException(
        503,
        'MERCHANT_UNAVAILABLE',
        'Phản hồi trạng thái cửa hàng không hợp lệ.'
      );
    }

    // Các mã lỗi còn lại được chuyển thành 503 tránh nhả iền nhầm.
    if (!response.ok) {
      throw new DomainException(
        503,
        'MERCHANT_UNAVAILABLE',
        'Không thể xác minh trạng thái cửa hàng.'
      );
    }

    const data = body?.data;
    return {
      active: Boolean(data?.active),
      status: String(data?.status || 'UNKNOWN'),
      ownerId: typeof data?.ownerId === 'string' && data.ownerId.trim() ? data.ownerId.trim() : undefined,
      businessName: typeof data?.businessName === 'string' && data.businessName.trim() ? data.businessName.trim() : undefined,
    };
  }
}
