# K01 — Wire Contract Ví & Payment (Gửi Đạt / D01)

- **Mã task:** `K01` | **Ưu tiên:** `Must` | **Chặn task:** `D01` (Đạt)
- **Người lập:** Khoa | **Người nhận & sign-off:** Đạt
- **Contracts liên quan:** `C01`, `C02`, `C07`, `C12` | **Test liên quan:** `T02`
- **Ngày chốt:** `2026-11-30`
- **File fixture JSON thuần (đã redact):** `docs/handover/k01-wallet-payment-fixtures.json`
- **Nguyên tắc bắt buộc:** **KHÔNG** thay đổi API backend chỉ để khớp tên/kiểu dữ liệu cũ phía client. Client/FE (task `D01`) map trực tiếp theo wire format thực tế bên dưới.
---

## 0. 
Nguồn đối chiếu (Source of Truth)

| Thành phần | File backend | Tham chiếu |
|---|---|---|
| `GET /api/wallets/me` & `GET /api/wallets/me/ledger` | `services/wallet-service/src/controllers/wallet.controller.ts` | `getMe` (L22–L72), `parseTransferType` / `parseDirection` (L109–L133), `getMeLedger` (L136–L207) |
| Truy vấn & serialize sổ cái | `services/wallet-service/src/services/wallet.service.ts` | `getMeLedger` (L127–L226) |
| Hạn mức chi tiêu ngày/tháng | `services/wallet-service/src/services/limit.service.ts` | `getUsageAndLimits` (L50–L99) |
| Enum Ví & Sổ cái | `services/wallet-service/prisma/schema.prisma` | `WalletStatus`, `LedgerDirection`, `TransferType` |
| Enum Payment (đủ 9 `PaymentStatus`) | `services/payment-service/prisma/schema.prisma` | `PaymentType` (L10–L18), `PaymentStatus` (L20–L30), `Payment` (L45–L81) |
| Payment wire responses | `services/payment-service/src/controllers/payment.controller.ts` | `checkout`, `p2pCheckout`, `getById`, `list` |

---

## 1. Contract Ví — `GET /api/wallets/me`

### 1.1. Mẫu JSON Response (HTTP `200 OK`, đã lược bỏ dữ liệu riêng tư)

```json
{
  "success": true,
  "data": {
    "id": 101,
    "userId": "usr_redacted_001",
    "balance": "1250000.00",
    "heldBalance": "50000.00",
    "availableBalance": "1200000.00",
    "currency": "VND",
    "status": "ACTIVE",
    "kycTier": 1,
    "dailyLimit": "5000000.00",
    "dailyUsed": "200000.00",
    "monthlyLimit": "20000000.00",
    "monthlyUsed": "1500000.00",
    "createdAt": "2026-11-01T00:00:00.000Z",
    "updatedAt": "2026-11-30T08:00:00.000Z"
  }
}
```

### 1.2. Đặc tả trường & kiểu wire

| Trường (`data.*`) | Kiểu JSON | Bắt buộc | Ghi chú wire |
|---|---|---|---|
| `id` | `number` (Int) | Có | **Khóa chính là `id`**, không phải `walletId`. |
| `userId` | `string` | Có | Lấy từ `req.auth.userId` (gateway token). |
| `balance` | `string` | Có | Chuỗi decimal cố định 2 chữ số thập phân (`"1250000.00"`), **không phải `number`**. |
| `heldBalance` | `string` | Có | Số tiền đang bị hold, định dạng 2 chữ số thập phân. |
| `availableBalance` | `string` | Có | `balance - heldBalance`, định dạng 2 chữ số thập phân. |
| `currency` | `string` | Có | Mặc định `"VND"`. |
| `status` | `"ACTIVE" \| "LOCKED"` | Có | Enum `WalletStatus`. |
| `kycTier` | `number` (Int) | Có | `0`, `1`, `2`... |
| `dailyLimit` | `string` | Tùy chọn | Có thể **vắng mặt (`undefined`)** nếu `LimitPolicy` chưa có cho `kycTier` tương ứng. |
| `dailyUsed` | `string` | Tùy chọn | Có thể vắng mặt nếu `limitInfo === null`. |
| `monthlyLimit` | `string` | Tùy chọn | Có thể vắng mặt nếu `limitInfo === null`. |
| `monthlyUsed` | `string` | Tùy chọn | Có thể vắng mặt nếu `limitInfo === null`. |
| `createdAt` | `string` (ISO-8601) | Có | UTC ISO string. |
| `updatedAt` | `string` (ISO-8601) | Có | UTC ISO string. |

> **Lưu ý lỗi chuẩn:** `401 UNAUTHORIZED` (thiếu ngữ cảnh auth), `404 WALLET_NOT_FOUND` (user chưa có ví `OwnerType.USER`).

---

## 2. Contract Sổ cái — `GET /api/wallets/me/ledger`

### 2.1. Mẫu JSON Response (HTTP `200 OK`, đã lược bỏ dữ liệu riêng tư)

```json
{
  "success": true,
  "data": {
    "items": [
      {
        "id": "1002",
        "transactionId": "550e8400-e29b-41d4-a716-446655440002",
        "direction": "DEBIT",
        "amount": "50000.00",
        "balanceAfter": "1200000.00",
        "referenceId": "pay_redacted_002",
        "transferType": "P2P_TRANSFER",
        "note": "Chuyen tien an trua",
        "createdAt": "2026-11-30T08:30:00.000Z"
      },
      {
        "id": "1001",
        "transactionId": "550e8400-e29b-41d4-a716-446655440001",
        "direction": "CREDIT",
        "amount": "200000.00",
        "balanceAfter": "1250000.00",
        "referenceId": "topup_redacted_001",
        "transferType": "TOPUP",
        "note": null,
        "createdAt": "2026-11-30T08:15:00.000Z"
      }
    ],
    "nextCursor": "eyJjcmVhdGVkQXQiOiIyMDI2LTExLTMwVDA4OjE1OjAwLjAwMFoiLCJpZCI6IjEwMDEifQ"
  }
}
```

### 2.2. Đặc tả trường & kiểu wire (`data.items[]`)

| Trường | Kiểu JSON | Bắt buộc | Ghi chú wire |
|---|---|---|---|
| `data.items` | `Array<LedgerItem>` | Có | **Tên mảng là `items`**, không phải `entries` hay `transactions`. |
| `data.nextCursor` | `string \| null` | Có | Opaque `base64url` của `{ createdAt, id }` bản ghi cuối; `null` khi hết trang. |
| `item.id` | `string` | Có | Serialize từ `BigInt` (`entry.id.toString()`). **Luôn là `string`**, không parse về JS `number`. |
| `item.transactionId` | `string` (UUID) | Có | Mã bút toán kép (cặp DEBIT/CREDIT dùng chung `transactionId`). |
| `item.direction` | `"DEBIT" \| "CREDIT"` | Có | Enum `LedgerDirection`. |
| `item.amount` | `string` | Có | Số tiền dương dạng chuỗi 2 chữ số thập phân (`"50000.00"`). |
| `item.balanceAfter` | `string` | Có | Số dư sau bút toán, định dạng 2 chữ số thập phân. |
| `item.referenceId` | `string` | Có | Mã tham chiếu nghiệp vụ (`pay_*`, `topup_*`, `refund_*`, `cashout_*`, ...). |
| `item.transferType` | `TransferType` | Có | 1 trong 5 giá trị: `TOPUP`, `PAYMENT`, `REFUND`, `P2P_TRANSFER`, `ADJUSTMENT`. |
| `item.note` | `string \| null` | Có | **Trường ghi chú là `note`** (nullable), không phải `description`. |
| `item.createdAt` | `string` (ISO-8601) | Có | UTC ISO string. |

> **Privacy guard:** Response ledger **không** trả `walletId` của ví đối ứng hay `userId` của người khác.

### 2.3. Quy ước Query Params & Mapping Filter (`GET /api/wallets/me/ledger`)

| Query Param | Giá trị hợp lệ | Mapping thực tế ở backend | Mã lỗi khi sai (`400`) |
|---|---|---|---|
| `limit` | Số nguyên dương `1..100` (mặc định `20`; `> 100` tự clamp về `100`) | Keyset query lấy `limit + 1` dòng để tính `nextCursor` | `INVALID_LIMIT` |
| `cursor` | Chuỗi opaque base64url (rỗng/trống → trang đầu) | Decode `{ createdAt, id }` | `INVALID_CURSOR` |
| `startDate` | `YYYY-MM-DD` hoặc ISO-8601 | Nếu `YYYY-MM-DD` → `T00:00:00.000+07:00` | `INVALID_DATE_FORMAT` |
| `endDate` | `YYYY-MM-DD` hoặc ISO-8601 | Nếu `YYYY-MM-DD` → `T23:59:59.999+07:00`; kiểm tra `startDate <= endDate` | `INVALID_DATE_FORMAT`, `INVALID_DATE_RANGE` |
| `type` | `ALL`, `TRANSFER`, `P2P_TRANSFER`, `WITHDRAW`, `TOPUP`, `PAYMENT`, `REFUND`, `ADJUSTMENT` (case-insensitive) | `ALL` → bỏ lọc; `TRANSFER` → `P2P_TRANSFER`; `WITHDRAW` → trả thẳng `{ items: [], nextCursor: null }` (chưa có enum `WITHDRAW` trong DB) | `INVALID_TYPE` |
| `direction` | `ALL`, `CREDIT`, `IN`, `DEBIT`, `OUT` (case-insensitive) | `ALL` → bỏ lọc; `IN` → `CREDIT`; `OUT` → `DEBIT` | `INVALID_DIRECTION` |

---

## 3. Enum Payment & Wire Response Payment

### 3.1. Đủ 9 giá trị `PaymentStatus` (khớp `services/payment-service/prisma/schema.prisma`)

| # | Giá trị wire | Nhóm trạng thái | Ý nghĩa nghiệp vụ |
|---|---|---|---|
| 1 | `PENDING` | Khởi tạo | Đã tạo yêu cầu thanh toán, chờ xử lý / xác nhận. |
| 2 | `PROCESSING` | Đang xử lý | Đã hold tiền hoặc đang chạy bước xác nhận/capture. |
| 3 | `SUCCESS` | Kết thúc (thành công) | Đã capture & hoàn tất thanh toán. |
| 4 | `FAILED` | Kết thúc (thất bại) | Thanh toán thất bại (ví dụ hold/capture lỗi). |
| 5 | `REFUNDED` | Kết thúc (đã hoàn) | Đã hoàn tiền toàn phần thành công về ví nguồn. |
| 6 | `REFUNDING` | Đang hoàn tiền | Đang chạy Saga hoàn tiền (chờ worker xử lý / retry). |
| 7 | `REFUND_FAILED` | Hoàn tiền thất bại | Hoàn tiền lỗi xác định (4xx), cần xử lý thủ công (`needsAttention`). |
| 8 | `CANCELLED` | Kết thúc (đã hủy) | Người dùng/hệ thống hủy giao dịch, đã release hold. |
| 9 | `EXPIRED` | Kết thúc (hết hạn) | Quá hạn `holdExpiresAt`, đã tự động hết hạn và release hold. |

> **Bắt buộc cho D01 / T02:** Client phải khai báo/xử lý **đủ cả 9 giá trị `PaymentStatus`** (đặc biệt 3 trạng thái hoàn tiền `REFUNDED`, `REFUNDING`, `REFUND_FAILED` và 2 trạng thái đóng `CANCELLED`, `EXPIRED`) — không được fallback crash hoặc bỏ sót enum.

### 3.2. Đủ 7 giá trị `PaymentType`

`CARD_TOPUP`, `BUS_TICKET`, `MOVIE_TICKET`, `TRAIN_TICKET`, `WALLET_TRANSFER`, `PHONE_TOPUP`, `BILL_PAYMENT`.

### 3.3. Mẫu JSON Response `GET /api/payments/:id` (đã lược bỏ dữ liệu riêng tư)

> Lưu ý wire thực tế trong `payment.controller.ts` (L55): `res.json({ success: true, data: result, ...result })`. Client nên **đọc chuẩn từ `response.data`** để thống nhất với mọi endpoint khác (`GET /api/payments` trả `{ success: true, data: Payment[] }`, `POST /api/payments/checkout` và `POST /api/payments/p2p/checkout` trả `201` với `{ success: true, data: { ...payment, replayed } }`).

```json
{
  "success": true,
  "data": {
    "id": "61b1f874-c87d-4a11-8912-3c1234567890",
    "userId": "usr_redacted_001",
    "workflow": "IDLE",
    "amount": "50000",
    "type": "WALLET_TRANSFER",
    "referenceId": "usr_redacted_002",
    "destinationUserId": "usr_redacted_002",
    "destinationOwnerType": "USER",
    "callbackTopic": "payment.p2p.events",
    "idempotencyKey": "idem_redacted_001",
    "idempotencyStatus": "COMPLETED",
    "idempotencyExpiresAt": "2026-12-01T08:30:00.000Z",
    "status": "SUCCESS",
    "failureReason": null,
    "failureCode": null,
    "refundAttempts": 0,
    "nextRefundAttemptAt": null,
    "refundRequestedAt": null,
    "refundedAt": null,
    "needsAttention": false,
    "holdId": "hold_redacted_001",
    "holdExpiresAt": "2026-11-30T08:45:00.000Z",
    "workerLeaseUntil": null,
    "attempt": 1,
    "createdAt": "2026-11-30T08:29:00.000Z",
    "updatedAt": "2026-11-30T08:30:00.000Z",
    "histories": [
      {
        "id": "71b1f874-c87d-4a11-8912-3c1234567891",
        "paymentId": "61b1f874-c87d-4a11-8912-3c1234567890",
        "fromStatus": null,
        "toStatus": "PENDING",
        "note": "Payment checkout created",
        "changedAt": "2026-11-30T08:29:00.000Z"
      },
      {
        "id": "71b1f874-c87d-4a11-8912-3c1234567892",
        "paymentId": "61b1f874-c87d-4a11-8912-3c1234567890",
        "fromStatus": "PROCESSING",
        "toStatus": "SUCCESS",
        "note": "Payment confirmed",
        "changedAt": "2026-11-30T08:30:00.000Z"
      }
    ]
  }
}
```

---

## 4. Bảng Mapping Client/FE (Không đổi API backend)

Nếu phía FE/mobile đang dùng kiểu/tên cũ, **map ở lớp adapter của client (D01)** theo bảng sau:

| Khái niệm | Tên/kiểu cũ hay bị nhầm | Wire Backend chuẩn (giữ nguyên) | Quy tắc map phía Client |
|---|---|---|---|
| Mã ví | `walletId` / `string` | `data.id` (`number`) | Đọc `data.id` (nếu UI cần string thì `String(data.id)`). |
| Số tiền ví & ledger | `number` | `string` (`"50000.00"`) | Parse/format bằng decimal-safe formatter, không giả định JSON `number`. |
| Mảng sổ cái | `entries` / `transactions` / `list` | `data.items` (`LedgerItem[]`) | Đọc `data.items` + phân trang bằng `data.nextCursor`. |
| Mã dòng sổ cái | `number` | `item.id` (`string`, từ `BigInt`) | Giữ nguyên `string` làm React key / cursor ref. |
| Loại giao dịch sổ cái | `type` | `item.transferType` | Đọc `item.transferType`; query lọc gửi `?type=P2P_TRANSFER` (hoặc alias `TRANSFER`). |
| Ghi chú sổ cái | `description` / `memo` | `item.note` (`string \| null`) | Đọc `item.note ?? ""`. |
| Trạng thái Payment | Chỉ 4–5 trạng thái cơ bản | Đủ **9** `PaymentStatus` | Map badge/label cho đủ 9 enum trong §3.1. |

---

## 5. Chính sách lược bỏ dữ liệu riêng tư (Redaction)

Toàn bộ fixture gửi kèm đã lược bỏ:
- Access token / Gateway token (`x-gateway-token`) / `x-internal-key` / transaction token.
- Email, số điện thoại, họ tên thật, số tài khoản ngân hàng, `requestHash` nội bộ.
- Toàn bộ ID người dùng, mã tham chiếu và key đều thay bằng giá trị giả lập (`usr_redacted_*`, `pay_redacted_*`, `idem_redacted_*`).

---

## 6. Checklist Xong Khi & Sign-off (C01 / C02 / C07 / C12)

### Tiêu chí hoàn thành K01
- [x] Xác nhận wire `id` (ví: `number`, ledger item: `string`).
- [x] Xác nhận wire `items` + `nextCursor` trên `GET /api/wallets/me/ledger`.
- [x] Xác nhận wire `transferType` (5 enum + mapping query `type` gồm `ALL`/`TRANSFER`/`WITHDRAW`) và `note` (`string | null`).
- [x] Xác nhận đủ **9** giá trị `PaymentStatus` từ `payment-service/prisma/schema.prisma`.
- [x] Xác nhận **không** sửa đổi API backend chỉ để khớp kiểu cũ.
- [x] Tạo bộ fixture JSON đã redact dữ liệu riêng tư (`docs/handover/k01-wallet-payment-fixtures.json`).

### Bảng Sign-off gửi Đạt (Block `D01`, phục vụ `T02`)

| Contract | Nội dung chốt | Khoa (BE) | Đạt (FE/Client) | Ghi chú |
|---|---|---|---|---|
| **C01** | Wire response `GET /api/wallets/me` (`id`, số dư dạng string, `kycTier`, limit fields) | Đã chốt | [ ] Chờ xác nhận | Không đổi API |
| **C02** | Wire response `GET /api/wallets/me/ledger` (`items`, `nextCursor`, `id`, `transferType`, `note`, query mapping) | Đã chốt | [ ] Chờ xác nhận | Không đổi API |
| **C07** | Enum Payment đầy đủ **9 `PaymentStatus`** & **7 `PaymentType`** + wire response Payment | Đã chốt | [ ] Chờ xác nhận | Đủ 9 trạng thái |
| **C12** | Bộ fixture contract redacted dùng chung cho `D01` & test `T02` | Đã chốt | [ ] Chờ xác nhận | Dùng file JSON kèm theo |
# K01 — Wire Contract Ví & Payment (Gửi Đạt / D01)

- **Mã task:** `K01` | **Ưu tiên:** `Must` | **Chặn task:** `D01` (Đạt)
- **Người lập:** Khoa | **Người nhận & sign-off:** Đạt
- **Contracts liên quan:** `C01`, `C02`, `C07`, `C12` | **Test liên quan:** `T02`
- **Base commit (`origin/main`):** `3cd5601`
- **Ngày chốt:** `2026-11-30`
- **File fixture JSON thuần (đã redact):** `docs/handover/k01-wallet-payment-fixtures.json`
- **Nguyên tắc bắt buộc:** **KHÔNG** thay đổi API backend chỉ để khớp tên/kiểu dữ liệu cũ phía client. Client/FE (task `D01`) map trực tiếp theo wire format thực tế bên dưới.

---

## 0. Nguồn đối chiếu (Source of Truth)

| Thành phần | File backend | Tham chiếu |
|---|---|---|
| `GET /api/wallets/me` & `GET /api/wallets/me/ledger` | `services/wallet-service/src/controllers/wallet.controller.ts` | `getMe` (L22–L72), `parseTransferType` / `parseDirection` (L109–L133), `getMeLedger` (L136–L207) |
| Truy vấn & serialize sổ cái | `services/wallet-service/src/services/wallet.service.ts` | `getMeLedger` (L127–L226) |
| Hạn mức chi tiêu ngày/tháng | `services/wallet-service/src/services/limit.service.ts` | `getUsageAndLimits` (L50–L99) |
| Enum Ví & Sổ cái | `services/wallet-service/prisma/schema.prisma` | `WalletStatus`, `LedgerDirection`, `TransferType` |
| Enum Payment (đủ 9 `PaymentStatus`) | `services/payment-service/prisma/schema.prisma` | `PaymentType` (L10–L18), `PaymentStatus` (L20–L30), `Payment` (L45–L81) |
| Payment wire responses | `services/payment-service/src/controllers/payment.controller.ts` | `checkout`, `p2pCheckout`, `getById`, `list` |

---

## 1. Contract Ví — `GET /api/wallets/me`

### 1.1. Mẫu JSON Response (HTTP `200 OK`, đã lược bỏ dữ liệu riêng tư)

```json
{
  "success": true,
  "data": {
    "id": 101,
    "userId": "usr_redacted_001",
    "balance": "1250000.00",
    "heldBalance": "50000.00",
    "availableBalance": "1200000.00",
    "currency": "VND",
    "status": "ACTIVE",
    "kycTier": 1,
    "dailyLimit": "5000000.00",
    "dailyUsed": "200000.00",
    "monthlyLimit": "20000000.00",
    "monthlyUsed": "1500000.00",
    "createdAt": "2026-11-01T00:00:00.000Z",
    "updatedAt": "2026-11-30T08:00:00.000Z"
  }
}
```

### 1.2. Đặc tả trường & kiểu wire

| Trường (`data.*`) | Kiểu JSON | Bắt buộc | Ghi chú wire |
|---|---|---|---|
| `id` | `number` (Int) | Có | **Khóa chính là `id`**, không phải `walletId`. |
| `userId` | `string` | Có | Lấy từ `req.auth.userId` (gateway token). |
| `balance` | `string` | Có | Chuỗi decimal cố định 2 chữ số thập phân (`"1250000.00"`), **không phải `number`**. |
| `heldBalance` | `string` | Có | Số tiền đang bị hold, định dạng 2 chữ số thập phân. |
| `availableBalance` | `string` | Có | `balance - heldBalance`, định dạng 2 chữ số thập phân. |
| `currency` | `string` | Có | Mặc định `"VND"`. |
| `status` | `"ACTIVE" \| "LOCKED"` | Có | Enum `WalletStatus`. |
| `kycTier` | `number` (Int) | Có | `0`, `1`, `2`... |
| `dailyLimit` | `string` | Tùy chọn | Có thể **vắng mặt (`undefined`)** nếu `LimitPolicy` chưa có cho `kycTier` tương ứng. |
| `dailyUsed` | `string` | Tùy chọn | Có thể vắng mặt nếu `limitInfo === null`. |
| `monthlyLimit` | `string` | Tùy chọn | Có thể vắng mặt nếu `limitInfo === null`. |
| `monthlyUsed` | `string` | Tùy chọn | Có thể vắng mặt nếu `limitInfo === null`. |
| `createdAt` | `string` (ISO-8601) | Có | UTC ISO string. |
| `updatedAt` | `string` (ISO-8601) | Có | UTC ISO string. |

> **Lưu ý lỗi chuẩn:** `401 UNAUTHORIZED` (thiếu ngữ cảnh auth), `404 WALLET_NOT_FOUND` (user chưa có ví `OwnerType.USER`).

---

## 2. Contract Sổ cái — `GET /api/wallets/me/ledger`

### 2.1. Mẫu JSON Response (HTTP `200 OK`, đã lược bỏ dữ liệu riêng tư)

```json
{
  "success": true,
  "data": {
    "items": [
      {
        "id": "1002",
        "transactionId": "550e8400-e29b-41d4-a716-446655440002",
        "direction": "DEBIT",
        "amount": "50000.00",
        "balanceAfter": "1200000.00",
        "referenceId": "pay_redacted_002",
        "transferType": "P2P_TRANSFER",
        "note": "Chuyen tien an trua",
        "createdAt": "2026-11-30T08:30:00.000Z"
      },
      {
        "id": "1001",
        "transactionId": "550e8400-e29b-41d4-a716-446655440001",
        "direction": "CREDIT",
        "amount": "200000.00",
        "balanceAfter": "1250000.00",
        "referenceId": "topup_redacted_001",
        "transferType": "TOPUP",
        "note": null,
        "createdAt": "2026-11-30T08:15:00.000Z"
      }
    ],
    "nextCursor": "eyJjcmVhdGVkQXQiOiIyMDI2LTExLTMwVDA4OjE1OjAwLjAwMFoiLCJpZCI6IjEwMDEifQ"
  }
}
```

### 2.2. Đặc tả trường & kiểu wire (`data.items[]`)

| Trường | Kiểu JSON | Bắt buộc | Ghi chú wire |
|---|---|---|---|
| `data.items` | `Array<LedgerItem>` | Có | **Tên mảng là `items`**, không phải `entries` hay `transactions`. |
| `data.nextCursor` | `string \| null` | Có | Opaque `base64url` của `{ createdAt, id }` bản ghi cuối; `null` khi hết trang. |
| `item.id` | `string` | Có | Serialize từ `BigInt` (`entry.id.toString()`). **Luôn là `string`**, không parse về JS `number`. |
| `item.transactionId` | `string` (UUID) | Có | Mã bút toán kép (cặp DEBIT/CREDIT dùng chung `transactionId`). |
| `item.direction` | `"DEBIT" \| "CREDIT"` | Có | Enum `LedgerDirection`. |
| `item.amount` | `string` | Có | Số tiền dương dạng chuỗi 2 chữ số thập phân (`"50000.00"`). |
| `item.balanceAfter` | `string` | Có | Số dư sau bút toán, định dạng 2 chữ số thập phân. |
| `item.referenceId` | `string` | Có | Mã tham chiếu nghiệp vụ (`pay_*`, `topup_*`, `refund_*`, `cashout_*`, ...). |
| `item.transferType` | `TransferType` | Có | 1 trong 5 giá trị: `TOPUP`, `PAYMENT`, `REFUND`, `P2P_TRANSFER`, `ADJUSTMENT`. |
| `item.note` | `string \| null` | Có | **Trường ghi chú là `note`** (nullable), không phải `description`. |
| `item.createdAt` | `string` (ISO-8601) | Có | UTC ISO string. |

> **Privacy guard:** Response ledger **không** trả `walletId` của ví đối ứng hay `userId` của người khác.

### 2.3. Quy ước Query Params & Mapping Filter (`GET /api/wallets/me/ledger`)

| Query Param | Giá trị hợp lệ | Mapping thực tế ở backend | Mã lỗi khi sai (`400`) |
|---|---|---|---|
| `limit` | Số nguyên dương `1..100` (mặc định `20`; `> 100` tự clamp về `100`) | Keyset query lấy `limit + 1` dòng để tính `nextCursor` | `INVALID_LIMIT` |
| `cursor` | Chuỗi opaque base64url (rỗng/trống → trang đầu) | Decode `{ createdAt, id }` | `INVALID_CURSOR` |
| `startDate` | `YYYY-MM-DD` hoặc ISO-8601 | Nếu `YYYY-MM-DD` → `T00:00:00.000+07:00` | `INVALID_DATE_FORMAT` |
| `endDate` | `YYYY-MM-DD` hoặc ISO-8601 | Nếu `YYYY-MM-DD` → `T23:59:59.999+07:00`; kiểm tra `startDate <= endDate` | `INVALID_DATE_FORMAT`, `INVALID_DATE_RANGE` |
| `type` | `ALL`, `TRANSFER`, `P2P_TRANSFER`, `WITHDRAW`, `TOPUP`, `PAYMENT`, `REFUND`, `ADJUSTMENT` (case-insensitive) | `ALL` → bỏ lọc; `TRANSFER` → `P2P_TRANSFER`; `WITHDRAW` → trả thẳng `{ items: [], nextCursor: null }` (chưa có enum `WITHDRAW` trong DB) | `INVALID_TYPE` |
| `direction` | `ALL`, `CREDIT`, `IN`, `DEBIT`, `OUT` (case-insensitive) | `ALL` → bỏ lọc; `IN` → `CREDIT`; `OUT` → `DEBIT` | `INVALID_DIRECTION` |

---

## 3. Enum Payment & Wire Response Payment

### 3.1. Đủ 9 giá trị `PaymentStatus` (khớp `services/payment-service/prisma/schema.prisma`)

| # | Giá trị wire | Nhóm trạng thái | Ý nghĩa nghiệp vụ |
|---|---|---|---|
| 1 | `PENDING` | Khởi tạo | Đã tạo yêu cầu thanh toán, chờ xử lý / xác nhận. |
| 2 | `PROCESSING` | Đang xử lý | Đã hold tiền hoặc đang chạy bước xác nhận/capture. |
| 3 | `SUCCESS` | Kết thúc (thành công) | Đã capture & hoàn tất thanh toán. |
| 4 | `FAILED` | Kết thúc (thất bại) | Thanh toán thất bại (ví dụ hold/capture lỗi). |
| 5 | `REFUNDED` | Kết thúc (đã hoàn) | Đã hoàn tiền toàn phần thành công về ví nguồn. |
| 6 | `REFUNDING` | Đang hoàn tiền | Đang chạy Saga hoàn tiền (chờ worker xử lý / retry). |
| 7 | `REFUND_FAILED` | Hoàn tiền thất bại | Hoàn tiền lỗi xác định (4xx), cần xử lý thủ công (`needsAttention`). |
| 8 | `CANCELLED` | Kết thúc (đã hủy) | Người dùng/hệ thống hủy giao dịch, đã release hold. |
| 9 | `EXPIRED` | Kết thúc (hết hạn) | Quá hạn `holdExpiresAt`, đã tự động hết hạn và release hold. |

> **Bắt buộc cho D01 / T02:** Client phải khai báo/xử lý **đủ cả 9 giá trị `PaymentStatus`** (đặc biệt 3 trạng thái hoàn tiền `REFUNDED`, `REFUNDING`, `REFUND_FAILED` và 2 trạng thái đóng `CANCELLED`, `EXPIRED`) — không được fallback crash hoặc bỏ sót enum.

### 3.2. Đủ 7 giá trị `PaymentType`

`CARD_TOPUP`, `BUS_TICKET`, `MOVIE_TICKET`, `TRAIN_TICKET`, `WALLET_TRANSFER`, `PHONE_TOPUP`, `BILL_PAYMENT`.

### 3.3. Mẫu JSON Response `GET /api/payments/:id` (đã lược bỏ dữ liệu riêng tư)

> Lưu ý wire thực tế trong `payment.controller.ts` (L55): `res.json({ success: true, data: result, ...result })`. Client nên **đọc chuẩn từ `response.data`** để thống nhất với mọi endpoint khác (`GET /api/payments` trả `{ success: true, data: Payment[] }`, `POST /api/payments/checkout` và `POST /api/payments/p2p/checkout` trả `201` với `{ success: true, data: { ...payment, replayed } }`).

```json
{
  "success": true,
  "data": {
    "id": "61b1f874-c87d-4a11-8912-3c1234567890",
    "userId": "usr_redacted_001",
    "workflow": "IDLE",
    "amount": "50000",
    "type": "WALLET_TRANSFER",
    "referenceId": "usr_redacted_002",
    "destinationUserId": "usr_redacted_002",
    "destinationOwnerType": "USER",
    "callbackTopic": "payment.p2p.events",
    "idempotencyKey": "idem_redacted_001",
    "idempotencyStatus": "COMPLETED",
    "idempotencyExpiresAt": "2026-12-01T08:30:00.000Z",
    "status": "SUCCESS",
    "failureReason": null,
    "failureCode": null,
    "refundAttempts": 0,
    "nextRefundAttemptAt": null,
    "refundRequestedAt": null,
    "refundedAt": null,
    "needsAttention": false,
    "holdId": "hold_redacted_001",
    "holdExpiresAt": "2026-11-30T08:45:00.000Z",
    "workerLeaseUntil": null,
    "attempt": 1,
    "createdAt": "2026-11-30T08:29:00.000Z",
    "updatedAt": "2026-11-30T08:30:00.000Z",
    "histories": [
      {
        "id": "71b1f874-c87d-4a11-8912-3c1234567891",
        "paymentId": "61b1f874-c87d-4a11-8912-3c1234567890",
        "fromStatus": null,
        "toStatus": "PENDING",
        "note": "Payment checkout created",
        "changedAt": "2026-11-30T08:29:00.000Z"
      },
      {
        "id": "71b1f874-c87d-4a11-8912-3c1234567892",
        "paymentId": "61b1f874-c87d-4a11-8912-3c1234567890",
        "fromStatus": "PROCESSING",
        "toStatus": "SUCCESS",
        "note": "Payment confirmed",
        "changedAt": "2026-11-30T08:30:00.000Z"
      }
    ]
  }
}
```

---

## 4. Bảng Mapping Client/FE (Không đổi API backend)

Nếu phía FE/mobile đang dùng kiểu/tên cũ, **map ở lớp adapter của client (D01)** theo bảng sau:

| Khái niệm | Tên/kiểu cũ hay bị nhầm | Wire Backend chuẩn (giữ nguyên) | Quy tắc map phía Client |
|---|---|---|---|
| Mã ví | `walletId` / `string` | `data.id` (`number`) | Đọc `data.id` (nếu UI cần string thì `String(data.id)`). |
| Số tiền ví & ledger | `number` | `string` (`"50000.00"`) | Parse/format bằng decimal-safe formatter, không giả định JSON `number`. |
| Mảng sổ cái | `entries` / `transactions` / `list` | `data.items` (`LedgerItem[]`) | Đọc `data.items` + phân trang bằng `data.nextCursor`. |
| Mã dòng sổ cái | `number` | `item.id` (`string`, từ `BigInt`) | Giữ nguyên `string` làm React key / cursor ref. |
| Loại giao dịch sổ cái | `type` | `item.transferType` | Đọc `item.transferType`; query lọc gửi `?type=P2P_TRANSFER` (hoặc alias `TRANSFER`). |
| Ghi chú sổ cái | `description` / `memo` | `item.note` (`string \| null`) | Đọc `item.note ?? ""`. |
| Trạng thái Payment | Chỉ 4–5 trạng thái cơ bản | Đủ **9** `PaymentStatus` | Map badge/label cho đủ 9 enum trong §3.1. |

---

## 5. Chính sách lược bỏ dữ liệu riêng tư (Redaction)

Toàn bộ fixture gửi kèm đã lược bỏ:
- Access token / Gateway token (`x-gateway-token`) / `x-internal-key` / transaction token.
- Email, số điện thoại, họ tên thật, số tài khoản ngân hàng, `requestHash` nội bộ.
- Toàn bộ ID người dùng, mã tham chiếu và key đều thay bằng giá trị giả lập (`usr_redacted_*`, `pay_redacted_*`, `idem_redacted_*`).

---

## 6. Checklist Xong Khi & Sign-off (C01 / C02 / C07 / C12)

### Tiêu chí hoàn thành K01
- [x] Xác nhận wire `id` (ví: `number`, ledger item: `string`).
- [x] Xác nhận wire `items` + `nextCursor` trên `GET /api/wallets/me/ledger`.
- [x] Xác nhận wire `transferType` (5 enum + mapping query `type` gồm `ALL`/`TRANSFER`/`WITHDRAW`) và `note` (`string | null`).
- [x] Xác nhận đủ **9** giá trị `PaymentStatus` từ `payment-service/prisma/schema.prisma`.
- [x] Xác nhận **không** sửa đổi API backend chỉ để khớp kiểu cũ.
- [x] Tạo bộ fixture JSON đã redact dữ liệu riêng tư (`docs/handover/k01-wallet-payment-fixtures.json`).

### Bảng Sign-off gửi Đạt (Block `D01`, phục vụ `T02`)

| Contract | Nội dung chốt | Khoa (BE) | Đạt (FE/Client) | Ghi chú |
|---|---|---|---|---|
| **C01** | Wire response `GET /api/wallets/me` (`id`, số dư dạng string, `kycTier`, limit fields) | Đã chốt | [ ] Chờ xác nhận | Không đổi API |
| **C02** | Wire response `GET /api/wallets/me/ledger` (`items`, `nextCursor`, `id`, `transferType`, `note`, query mapping) | Đã chốt | [ ] Chờ xác nhận | Không đổi API |
| **C07** | Enum Payment đầy đủ **9 `PaymentStatus`** & **7 `PaymentType`** + wire response Payment | Đã chốt | [ ] Chờ xác nhận | Đủ 9 trạng thái |
| **C12** | Bộ fixture contract redacted dùng chung cho `D01` & test `T02` | Đã chốt | [ ] Chờ xác nhận | Dùng file JSON kèm theo |

