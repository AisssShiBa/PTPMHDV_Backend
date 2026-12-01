# K06 — Contract C08: Thanh toán Merchant qua QR (`merchant-service` & `payment-service`)

- **Owner:** Khoa (`payment-service`) | **Reviewer:** Hữu (`merchant-service` / `H03`)
- **Contracts liên quan:** `C08`, `C07` | **Test:** `T20`
- **Nguyên tắc bảo mật cốt lõi:** Server chỉ tin đích `MERCHANT` trích xuất từ **QR đã xác minh chữ ký HMAC-SHA256** (`timingSafeEqual`). Tuyệt đối **KHÔNG** tin `merchantId`, `destinationUserId` hay `destinationOwnerType` do UI/client gửi lên.

---

## 1. Endpoint Resolve QR (`merchant-service`)

- **Route:** `POST /api/merchants/qr/resolve`
- **Xác thực:** `authenticateServiceRequest` (hỗ trợ cả người dùng qua Gateway và gọi nội bộ qua `x-internal-key`).
- **Rate limit:** Áp dụng giới hạn tần suất theo IP/caller (60 req/phút) để chống dò mã QR.
- **Request body:**
  ```json
  {
    "token": "<base64url(version|merchantId|outletId|outletCode|issuedAt)>.<base64url(hmac)>"
  }
  ```
- **Response `200 OK` — Mức người dùng (qua Gateway, `!req.isInternalCall`):**
  > Tuyệt đối **KHÔNG** trả `ownerId` ra phía người dùng để tránh rò rỉ định danh chủ cửa hàng.
  ```json
  {
    "success": true,
    "message": "Success",
    "data": {
      "merchantId": "uuid",
      "outletId": "uuid",
      "outletCode": "OUTLET_01",
      "businessName": "Cửa hàng A",
      "outletName": "Chi nhánh Quận 1",
      "active": true
    }
  }
  ```
- **Response `200 OK` — Mức nội bộ (`x-internal-key`, `req.isInternalCall === true`):**
  - Trả thêm trường `"ownerId": "uuid"` để `payment-service` kiểm tra chặn tự thanh toán cho chính mình (`ownerId === userId` → `400 SELF_TRANSFER_NOT_ALLOWED`).
- **Mã lỗi:**
  - `400 INVALID_QR`: Token rỗng, sai định dạng, sai version, hoặc chữ ký HMAC không khớp.
  - `404 OUTLET_NOT_FOUND`: `outletId` không tồn tại hoặc không thuộc `merchantId` đã ký.
  - `409 MERCHANT_NOT_ACTIVE`: Merchant không ở trạng thái `APPROVED` (`PENDING` / `REJECTED` / đã xóa).

---

## 2. Endpoint Merchant Checkout (`payment-service`)

- **Route riêng:** `POST /api/payments/merchant/checkout` (`requireGateway`)
- **Đóng lỗ hổng trên route cũ:** `POST /api/payments/checkout` và `POST /api/payments/p2p/checkout` từ chối mọi request có `destinationOwnerType === 'MERCHANT'` với mã `403 MERCHANT_CHECKOUT_REQUIRED`.
- **Headers:** `Idempotency-Key` (bắt buộc, 1..255 ký tự).
- **Request body (strict — từ chối mọi trường thừa như `merchantId`, `destinationUserId`, `destinationOwnerType`):**
  ```json
  {
    "qrToken": "<token QR đã quét>",
    "amount": "150000",
    "note": "Thanh toán đơn hàng (tùy chọn, tối đa 255 ký tự)"
  }
  ```
  - `amount`: Chuỗi số nguyên dương VND (cho phép `.00`), kiểm tra bằng regex + `BigInt` (tối đa 18 chữ số phần nguyên khớp `Decimal(20, 2)`), **không** dùng `Number()`/`parseFloat()`.
  - **Phí & Hạn mức:** Phí giao dịch = `0 VND`; áp dụng kiểm tra hạn mức ngày/tháng giống giao dịch P2P thông qua `wallet-service.createHold`.
- **Quy tắc Idempotency & chống lỗi khi `merchant-service` sập:**
  1. Tính `requestHash = sha256(amount | "MERCHANT_QR" | sha256(qrToken) | note)`.
  2. Kiểm tra bản ghi `(userId, idempotencyKey)` **TRƯỚC** khi gọi `merchant-service`:
     - Đã `COMPLETED` & khớp `requestHash` → trả lại ngay `{ ...payment, merchant, replayed: true }` (kể cả khi `merchant-service` đang sập).
     - Khác `requestHash` → `422 IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD`.
     - Đang `PROCESSING` → `409 IDEMPOTENCY_REQUEST_IN_PROGRESS`.
     - Đã `FAILED` → `409 CHECKOUT_FAILED`.
  3. Gọi nội bộ `POST /api/merchants/qr/resolve` → kiểm tra `active === true` và `ownerId !== userId`.
  4. Tạo bản ghi `Payment` (`type = WALLET_TRANSFER`, `destinationUserId = merchantId`, `destinationOwnerType = 'MERCHANT'`, `referenceId = outletId`, `merchantOutletId = outletId`, `merchantBusinessName = businessName`) và gọi `walletClient.createHold(..., merchantId, 'MERCHANT')`.
- **Response `201 Created`:**
  - Giữ nguyên shape `Payment` theo C07 (9 `PaymentStatus`, `amount` dạng chuỗi), kèm object `merchant`:
    ```json
    {
      "success": true,
      "data": {
        "id": "payment-uuid",
        "status": "PENDING",
        "amount": "150000.00",
        "destinationUserId": "merchant-uuid",
        "destinationOwnerType": "MERCHANT",
        "referenceId": "outlet-uuid",
        "merchant": {
          "merchantId": "merchant-uuid",
          "outletId": "outlet-uuid",
          "businessName": "Cửa hàng A"
        },
        "replayed": false
      }
    }
    ```

---

## 3. Xác nhận (`confirm`) & Chặn hoàn tiền (`refund`)

- **Xác nhận (`POST /api/payments/:id/confirm`):**
  - Bắt buộc PIN (`X-Transaction-Token`, xác thực bởi Đạt).
  - Tuân thủ quy tắc K16: kiểm tra lại `GET /api/merchants/:id/active` **NGOÀI `prisma.$transaction`** và **TRƯỚC** khi tiêu thụ `jti` / chuyển `PROCESSING`:
    - Lỗi mạng / timeout / `5xx` từ `merchant-service` → trả `503 MERCHANT_UNAVAILABLE` (**không** tiêu thụ token, **không** release hold, **không** chuyển `FAILED`).
    - Xác định `active === false` (merchant bị `REJECTED` hoặc không tồn tại) → gọi `walletClient.releaseHold`, cập nhật `Payment.status = FAILED`, `failureCode = 'MERCHANT_NOT_ACTIVE'`, trả `409 MERCHANT_NOT_ACTIVE`.
- **Hoàn tiền (`POST /api/payments/:id/refund`):**
  - Chặn hoàn tiền đối với `destinationOwnerType === 'MERCHANT'` bằng `409 MERCHANT_REFUND_NOT_SUPPORTED` cho đến khi có thiết kế trích nguồn từ ví `MERCHANT` (tránh lấy nhầm từ ví `SETTLEMENT` của K13).

---

## 4. Ma trận mã lỗi

| Mã lỗi | HTTP | Phân loại | Hành vi client |
|---|---:|---|---|
| `INVALID_QR` | 400 | Xác định | Quét lại QR, dùng key mới |
| `SELF_TRANSFER_NOT_ALLOWED` | 400 | Xác định | Không cho tự thanh toán, dùng key mới |
| `MERCHANT_CHECKOUT_REQUIRED` | 403 | Xác định | Chuyển sang `/api/payments/merchant/checkout` |
| `OUTLET_NOT_FOUND` | 404 | Xác định | Dùng key mới |
| `MERCHANT_WALLET_NOT_FOUND` | 404 | Xác định | Dùng key mới |
| `MERCHANT_NOT_ACTIVE` | 409 | Xác định | Không thu tiền, dùng key mới |
| `MERCHANT_REFUND_NOT_SUPPORTED` | 409 | Xác định | Chưa hỗ trợ hoàn tiền merchant |
| `INSUFFICIENT_FUNDS` / `LIMIT_EXCEEDED` | 400 / 422 | Xác định | Dùng key mới |
| `CHECKOUT_FAILED` | 409 | Xác định | Dùng key mới |
| `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD` | 422 | Xác định | Dùng key mới |
| `IDEMPOTENCY_REQUEST_IN_PROGRESS` | 409 | Không xác định | **Giữ nguyên key** để thử lại |
| `MERCHANT_UNAVAILABLE` | 503 | Không xác định | **Giữ nguyên key** để thử lại |
| `WALLET_UNAVAILABLE` | 503 | Không xác định | **Giữ nguyên key** để thử lại |

---

## 5. Checklist ký duyệt với Hữu (`H03`)

- [ ] Chờ Hữu xác nhận: Route `POST /api/merchants/qr/resolve` tách 2 mức response (user không có `ownerId`, internal có `ownerId`).
- [ ] Chờ Hữu xác nhận: Client mobile gửi `{ qrToken, amount, note? }` tới `POST /api/payments/merchant/checkout` kèm `Idempotency-Key` và không truyền `merchantId`.
- [ ] Chờ Hữu xác nhận: Các giới hạn đã biết (chưa có trạng thái `SUSPENDED`, QR tĩnh không chứa số tiền, chủ merchant chưa nhận thông báo vì `receiverId` là `merchantId`, và còn khoảng hở nhỏ giữa bước kiểm tra active và bước capture do ví `MERCHANT` chưa tự khóa khi `REJECTED`).
