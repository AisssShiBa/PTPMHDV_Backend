# Hợp đồng API Hệ thống Voucher FinVault (FE ↔ BE)

> **Ngày chốt thống nhất:** 2026-12-25 (thống nhất giữa Backend và Frontend — Đạt)  
> **Trạng thái hiện tại:** Đợt 1 (`BE-01`, `BE-02`, `BE-03`, `BE-09`) và Đợt 2 (`BE-04`, `BE-06`, `BE-07`) đã hoàn tất phần Model DB, Migration, Service, API User `/api/vouchers/*`, tích hợp checkout/hold `finalAmount` và vòng đời `RESERVED -> USED / CLAIMED / EXPIRED`. Các phần còn lại (`BE-05` Admin API, `BE-08` Utilities, `BE-10` Seed/Race, `BE-11` Notification) sẽ triển khai ở Đợt 3–5.

---

## 1. Quy ước định tuyến qua API Gateway

Tất cả request từ FE đều đi qua API Gateway và được xác thực JWT Bearer:

| Prefix Route | Quyền truy cập | Upstream Service | Ghi chú |
| --- | --- | --- | --- |
| `/api/vouchers/*` | Đã đăng nhập (`USER`, `MERCHANT`, `ADMIN`) | `payment-service` | Thiếu/sai token -> `401` |
| `/api/admin/vouchers/*` | Chỉ `ADMIN` (`requireRole('ADMIN')`) | `payment-service` | Thiếu token -> `401`; role `USER` -> `403`. Đặt **trước** `/api/admin` để không bị đẩy nhầm sang `admin-service`. |

---

## 2. Quy ước nghiệp vụ & tính toán tiền tệ (đã chốt 2026-12-25)

### 2.1. Loại giao dịch áp dụng (`paymentType`)
Danh sách `VOUCHER_APPLICABLE_PAYMENT_TYPES` hợp lệ:
- `MERCHANT_QR` (thanh toán QR tại cửa hàng)
- `PHONE_TOPUP` (nạp tiền điện thoại)
- `BILL_PAYMENT` (thanh toán hóa đơn)
- `CARD_TOPUP` (mua thẻ cào)
- `BUS_TICKET` (vé xe khách)
- `MOVIE_TICKET` (vé xem phim)
- `TRAIN_TICKET` (vé tàu hỏa)

Quy ước đặc biệt:
- **Cấm tuyệt đối P2P (`WALLET_TRANSFER`):** Mọi lời gọi đánh giá, xem trước hoặc áp voucher có `paymentType = "WALLET_TRANSFER"` đều bị từ chối với HTTP `400` và mã lỗi `VOUCHER_NOT_APPLICABLE` (kể cả khi `applicableTypes` của voucher là mảng rỗng `[]`).
- **Phân biệt `MERCHANT_QR` với `WALLET_TRANSFER`:** Trong bảng `Payment`, giao dịch Merchant QR vẫn lưu `type = WALLET_TRANSFER` cùng `destinationOwnerType = 'MERCHANT'`. Ở hợp đồng Voucher FE ↔ BE, FE và các hàm dịch vụ voucher luôn truyền `paymentType = "MERCHANT_QR"` để phân biệt rõ với chuyển tiền P2P.
- **`applicableTypes = []` (mảng rỗng):** Áp dụng cho toàn bộ 7 loại trong `VOUCHER_APPLICABLE_PAYMENT_TYPES` (không bao gồm `WALLET_TRANSFER`).

### 2.2. Công thức tính giảm giá VND (số nguyên `BigInt`, không sai số dấu phẩy động)
- Tất cả số tiền trao đổi trên API là **chuỗi số nguyên VND** (ví dụ `"50000"`). Backend từ chối số âm, `0`, hoặc số lẻ thập phân khác `.00` với HTTP `400 INVALID_AMOUNT`.
- **`FIXED`:**
  - `discountAmount = min(discountValue, originalAmount)`
- **`PERCENT`:**
  - `rawDiscount = floor(originalAmount * discountValue / 100)` (làm tròn xuống số nguyên VND bằng phép chia nguyên `BigInt`, ví dụ `15%` của `33333` = `4999.95` -> `4999`).
  - Nếu có `maxDiscountAmount`: `discountAmount = min(rawDiscount, maxDiscountAmount)`.
  - Cuối cùng cắt trần theo đơn hàng: `discountAmount = min(discountAmount, originalAmount)`.
- **Bất biến bắt buộc:**
  - `0 <= discountAmount <= originalAmount`
  - `finalAmount = originalAmount - discountAmount >= 0`
  - Số tiền trừ ví (`Payment.amount`) luôn là `finalAmount`.

### 2.3. Quy ước trạng thái `PAUSED`
- Hệ thống giữ đúng **7 mã lỗi chuẩn** (không tạo thêm mã lỗi mới cho trạng thái tạm dừng).
- Khi voucher có `status = "PAUSED"`, backend trả về HTTP `400` với mã lỗi `VOUCHER_NOT_APPLICABLE` và `reason` rõ ràng (ví dụ: `"Voucher hiện đang tạm dừng."`).

### 2.4. Quy ước `Idempotency-Key` phía Frontend khi áp/đổi/bỏ voucher
- Khi người dùng **chọn voucher mới, đổi sang voucher khác, hoặc bỏ chọn `voucherCode`** trước khi bấm thanh toán, FE **BẮT BUỘC phải sinh `Idempotency-Key` (UUID v4) mới**.
- Lý do: Backend tính `requestHash` bao gồm cả `voucherCode`. Nếu gửi lại `Idempotency-Key` cũ kèm `voucherCode` khác, backend sẽ chặn theo đúng chuẩn idempotency với HTTP `422 IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD`.

---

## 3. Danh sách 7 mã lỗi chuẩn

| Mã lỗi (`error.code`) | HTTP Status | Ý nghĩa | Trường bổ sung |
| --- | --- | --- | --- |
| `VOUCHER_NOT_FOUND` | `404` | Không tìm thấy mã voucher hoặc bản ghi `UserVoucher` của người dùng | — |
| `VOUCHER_EXPIRED` | `400` | Voucher chưa đến `startAt` hoặc đã quá `endAt` | — |
| `VOUCHER_OUT_OF_QUOTA` | `409` | Voucher đã hết tổng lượt (`usedCount >= totalQuota`) | — |
| `VOUCHER_ALREADY_CLAIMED` | `409` | Người dùng đã nhận đủ giới hạn `perUserLimit` cho voucher này | — |
| `VOUCHER_MIN_ORDER_NOT_MET` | `400` | Giá trị đơn hàng nhỏ hơn `minOrderAmount` | `missingAmount` (chuỗi VND còn thiếu để FE hiển thị) |
| `VOUCHER_NOT_APPLICABLE` | `400` | Không áp dụng cho loại giao dịch (bao gồm P2P `WALLET_TRANSFER`), hoặc voucher đang `PAUSED` | `reason` |
| `VOUCHER_IN_USE` | `409` | Voucher đang ở trạng thái `RESERVED` bởi một giao dịch khác chưa hoàn tất hoặc đã `USED` | — |

---

## 4. Đặc tả Endpoint

### 4.1. Nhóm User (`/api/vouchers`) — Đã triển khai ở Đợt 2 (`BE-04`)

#### 1) `GET /api/vouchers` — Danh sách voucher đang mở để thu thập
- **Query tùy chọn:** `paymentType` (lọc theo loại giao dịch; truyền `WALLET_TRANSFER` trả mảng rỗng `[]`).
- **Response `200`:**
```json
{
  "success": true,
  "data": [
    {
      "id": "uuid",
      "code": "FINVAULT20K",
      "title": "Giảm 20.000đ thanh toán QR",
      "discountType": "FIXED",
      "discountValue": "20000",
      "maxDiscountAmount": null,
      "minOrderAmount": "100000",
      "applicableTypes": ["MERCHANT_QR"],
      "totalQuota": 500,
      "usedCount": 120,
      "remainingQuota": 380,
      "perUserLimit": 1,
      "startAt": "2026-12-01T00:00:00.000Z",
      "endAt": "2026-12-31T23:59:59.000Z",
      "status": "ACTIVE",
      "isClaimedByMe": false,
      "claimedCountByMe": 0
    }
  ]
}
```

#### 2) `POST /api/vouchers/:code/claim` — Thu thập voucher vào ví voucher cá nhân
- **Param:** `code` (chuẩn hóa `trim().toUpperCase()`).
- **Quy tắc đếm quota & `perUserLimit` (trong `$transaction` khóa `FOR UPDATE`):**
  - Tổng số `UserVoucher` có trạng thái `CLAIMED | RESERVED | USED` `>= totalQuota` (hoặc `usedCount >= totalQuota`) -> `409 VOUCHER_OUT_OF_QUOTA`.
  - Tổng **mọi** bản ghi `UserVoucher` của `(userId, voucherId)` (kể cả `USED`/`EXPIRED`) `>= perUserLimit` -> `409 VOUCHER_ALREADY_CLAIMED`.
- **Response `201`:** Trả về bản ghi `UserVoucher` (`status: "CLAIMED"`) kèm thông tin `voucher`.
- **Lỗi có thể gặp:** `404 VOUCHER_NOT_FOUND`, `400 VOUCHER_EXPIRED`, `400 VOUCHER_NOT_APPLICABLE` (nếu `PAUSED`), `409 VOUCHER_OUT_OF_QUOTA`, `409 VOUCHER_ALREADY_CLAIMED`.

#### 3) `GET /api/vouchers/me` — Danh sách voucher trong ví của người dùng
- **Query tùy chọn:** `amount` (chuỗi VND), `paymentType` (vd `MERCHANT_QR`, `PHONE_TOPUP`, `BILL_PAYMENT`), `status` (`CLAIMED | RESERVED | USED | EXPIRED`).
- Khi có `amount` và `paymentType`, mỗi item đi kèm kết quả đánh giá từ `evaluateVoucherEligibility`:
```json
{
  "id": "user-voucher-uuid",
  "status": "CLAIMED",
  "voucher": { "code": "FINVAULT20K", "title": "..." },
  "evaluation": {
    "eligible": false,
    "errorCode": "VOUCHER_MIN_ORDER_NOT_MET",
    "reason": "Đơn hàng chưa đạt giá trị tối thiểu 100000đ để áp dụng voucher.",
    "missingAmount": "35000",
    "originalAmount": "65000",
    "discountAmount": "0",
    "finalAmount": "65000"
  }
}
```

#### 4) `POST /api/vouchers/preview` — Xem trước số tiền giảm cho một mã voucher
- **Request:**
```json
{
  "voucherCode": "FINVAULT20K",
  "amount": "150000",
  "paymentType": "MERCHANT_QR"
}
```
- **Response `200`:**
```json
{
  "success": true,
  "data": {
    "eligible": true,
    "originalAmount": "150000",
    "discountAmount": "20000",
    "finalAmount": "130000"
  }
}
```

### 4.2. Nhóm Admin (`/api/admin/vouchers`)

#### 1) `GET /api/admin/vouchers` — Quản lý danh sách voucher (phân trang, lọc theo `status`, `code`)
#### 2) `POST /api/admin/vouchers` — Tạo chiến dịch voucher mới
- **Request:**
```json
{
  "code": "TET2027",
  "title": "Giảm 15% tối đa 30.000đ",
  "discountType": "PERCENT",
  "discountValue": "15",
  "maxDiscountAmount": "30000",
  "minOrderAmount": "50000",
  "applicableTypes": ["MERCHANT_QR", "PHONE_TOPUP", "BILL_PAYMENT"],
  "totalQuota": 1000,
  "perUserLimit": 1,
  "startAt": "2026-12-25T00:00:00.000Z",
  "endAt": "2027-01-31T23:59:59.000Z"
}
```
#### 3) `PATCH /api/admin/vouchers/:id/status` — Tạm dừng hoặc kích hoạt lại voucher (`{ "status": "ACTIVE" | "PAUSED" }`)
#### 4) `PATCH /api/admin/vouchers/:id` — Cập nhật thông tin voucher (`title`, `totalQuota`, `endAt`, v.v.)
#### 5) `GET /api/admin/vouchers/:id` — Chi tiết voucher kèm thống kê lượt thu thập / giữ chỗ / đã sử dụng.

### 4.3. Mở rộng Checkout & Bản ghi `Payment` (Đợt 2)
- Các endpoint checkout hợp lệ (Merchant QR, Utilities...) nhận thêm trường tùy chọn `voucherCode?: string`.
- Bản ghi `Payment` trả về thêm 4 trường nullable (bản ghi cũ không dùng voucher giữ giá trị `null`):
  - `originalAmount: string | null`
  - `discountAmount: string | null`
  - `voucherCode: string | null`
  - `userVoucherId: string | null`
  - `amount: string` (luôn bằng `finalAmount` thực tế trừ ví).
