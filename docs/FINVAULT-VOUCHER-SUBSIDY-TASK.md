# TASK: FINVAULT-VOUCHER-SUBSIDY — Hạch toán bù tiền khuyến mãi Voucher từ ví hệ thống `PROMO`

- **Mã Task:** `FINVAULT-VOUCHER-SUBSIDY`
- **Ngày lập:** 2026-12-26
- **Phạm vi Repo:** `PTPMHDV_Backend` (`services/wallet-service`, `services/payment-service`)
- **Mức độ ưu tiên:** Cao (Đảm bảo đúng nghiệp vụ kế toán kép & quyết toán bên thứ 3)
- **Trạng thái:** Sẵn sàng triển khai (`READY`)

---

## 1. Bối cảnh & Vấn đề cần giải quyết

### Hiện trạng
- Khi người dùng áp dụng voucher cho giao dịch thanh toán (tiền điện, nước, nạp điện thoại, Merchant QR) với giá gốc `originalAmount = 100.000đ`, giảm `discountAmount = 20.000đ`, khách thanh toán `finalAmount = 80.000đ`:
  - `payment-service` hiện chỉ hold & capture đúng `finalAmount` (`80.000đ`) sang `wallet-service`.
  - Trường hợp voucher giảm 100% (`finalAmount = 0đ`), `payment-service` bỏ qua hoàn toàn bước gọi `wallet-service`.
- **Hạn chế:** Ví `SETTLEMENT` (dùng quyết toán cho bên thứ 3 như EVN, nước, nhà mạng) hoặc ví `MERCHANT` chỉ nhận được `80.000đ` (hoặc `0đ`) thay vì đủ `100.000đ`. Hệ thống không có nguồn ví rõ ràng ghi nhận chi phí khuyến mãi bù vào.

### Mục tiêu
1. Bổ sung ví hệ thống **`PROMO`** (`ownerType = SYSTEM`, `systemCode = PROMO`) đóng vai trò nguồn tài trợ khuyến mãi.
2. Mọi giao dịch thanh toán có áp dụng voucher được hạch toán **kế toán kép đa chân (multi-leg double-entry)** nguyên tử trong cùng 1 `transactionId`:
   - Người dùng chỉ trả `finalAmount`.
   - Ví hệ thống `PROMO` tài trợ `discountAmount`.
   - Ví nhận (`SETTLEMENT` cho tiện ích bên thứ 3 hoặc `MERCHANT` cho QR) nhận đủ `originalAmount`.
3. Xử lý trọn vẹn cả 3 kịch bản: **giảm một phần**, **giảm 100% (`finalAmount = 0`)**, và **hoàn tiền (`refund`)** khi nhà cung cấp bên thứ 3 thất bại.
4. Giữ nguyên tuyệt đối các bất biến kế toán kép & đối soát (`ReconciliationService`):
   - $\sum \text{CREDIT} - \sum \text{DEBIT} = 0$ cho từng `transactionId`.
   - $\sum \text{Wallet.balance} = 0$ trên toàn hệ thống.
   - `anomaliesFound === 0` ở cả chế độ đối soát `QUICK` và `FULL`.

---

## 2. Thiết kế Kế toán kép (Double-Entry Ledger Design)

> **Ràng buộc Schema quan trọng:**
> Bảng `LedgerEntry` trong `services/wallet-service/prisma/schema.prisma` có khóa duy nhất `@@unique([walletId, referenceId])`.
> Vì vậy, ví đích (`SETTLEMENT` / `MERCHANT`) **chỉ được ghi đúng 1 dòng `CREDIT` với tổng `originalAmount`** cho mỗi `referenceId` (không tạo 2 dòng `CREDIT` cùng `walletId` và cùng `referenceId`).

### Kịch bản A: Thanh toán có voucher giảm một phần
*Ví dụ: `originalAmount = 100.000đ`, `discountAmount = 20.000đ`, `finalAmount = 80.000đ`.*

- **Checkout (`createHold`):** Chỉ hold `80.000đ` trên ví `USER` (kiểm tra số dư và hạn mức KYC dựa trên số tiền thực tế khách trả).
- **Confirm (`captureHold` kèm `subsidyAmount = "20000.00"`):** Trong cùng 1 DB transaction nguyên tử, sinh 1 `transactionId` duy nhất và ghi **3 dòng `LedgerEntry`** dùng chung `referenceId`:

| # | Ví (`Wallet`) | `direction` | `amount` | `transferType` | Thay đổi số dư |
| :-: | :--- | :-: | --: | :-: | :--- |
| 1 | Ví `USER` | `DEBIT` | `80.000` | `PAYMENT` | `balance -= 80.000`, `heldBalance -= 80.000` |
| 2 | Ví `SYSTEM (PROMO)` | `DEBIT` | `20.000` | `PAYMENT` | `balance -= 20.000` |
| 3 | Ví `SETTLEMENT` / `MERCHANT` | `CREDIT` | `100.000` | `PAYMENT` | `balance += 100.000` |

- **Kiểm tra cân bằng:** `DEBIT (80.000 + 20.000) == CREDIT (100.000)` → hiệu số = `0`.

### Kịch bản B: Voucher giảm 100% (`finalAmount = 0đ`)
*Ví dụ: `originalAmount = 100.000đ`, `discountAmount = 100.000đ`, `finalAmount = 0đ`.*

- **Checkout:** Không gọi `createHold` trên ví `USER` (`holdId = null`).
- **Confirm:** Gọi endpoint nội bộ `POST /api/wallets/system/promo-settle` để ghi **2 dòng `LedgerEntry`** trong cùng 1 `transactionId`:

| # | Ví (`Wallet`) | `direction` | `amount` | `transferType` | Thay đổi số dư |
| :-: | :--- | :-: | --: | :-: | :--- |
| 1 | Ví `SYSTEM (PROMO)` | `DEBIT` | `100.000` | `PAYMENT` | `balance -= 100.000` |
| 2 | Ví `SETTLEMENT` / `MERCHANT` | `CREDIT` | `100.000` | `PAYMENT` | `balance += 100.000` |

### Kịch bản C: Hoàn tiền (`refund`) khi bên thứ 3 lỗi sau khi đã capture
> **Quy tắc hoàn tiền:** Khách chỉ được hoàn đúng số tiền đã chi (`finalAmount`); khoản khuyến mãi (`discountAmount`) được hoàn ngược về ví `PROMO` để tránh thất thoát ngân sách. Voucher vẫn giữ trạng thái `USED` theo thiết kế hiện tại.

- **Giao dịch thuộc Kịch bản A (`finalAmount = 80.000`, `subsidyAmount = 20.000`):** Ghi **3 dòng `LedgerEntry`** (`transferType = REFUND`) chung 1 `transactionId`:
  1. `DEBIT` ví `SETTLEMENT` (hoặc ví đích): `100.000`
  2. `CREDIT` ví `USER`: `80.000`
  3. `CREDIT` ví `SYSTEM (PROMO)`: `20.000`
- **Giao dịch thuộc Kịch bản B (`finalAmount = 0`, `subsidyAmount = 100.000`):** Gọi `POST /api/wallets/system/promo-refund`, ghi **2 dòng `LedgerEntry`** (`transferType = REFUND`):
  1. `DEBIT` ví `SETTLEMENT`: `100.000`
  2. `CREDIT` ví `SYSTEM (PROMO)`: `100.000`

### Chính sách số dư ví `PROMO`
- **Mặc định (Khuyến nghị):** Ví `PROMO` bắt đầu từ `0đ` và **được phép âm** (giống `CLEARING_TOPUP`). Số dư âm đại diện cho tổng chi phí khuyến mãi đã giải ngân. `ReconciliationService.checkNegativeBalances()` hiện bỏ qua toàn bộ ví `ownerType = 'SYSTEM'`, nên không phát sinh anomaly.
- **Tùy chọn nâng cao (`PROMO_ENFORCE_BUDGET=true`):** Nếu bật biến môi trường này, `wallet-service` kiểm tra `promoWallet.balance >= subsidyAmount` trước khi trừ; không đủ ngân sách trả `422 PROMO_BUDGET_EXCEEDED`.

---

## 3. Phân rã đầu việc kỹ thuật (Breakdown)

### W1. `wallet-service` — Prisma Schema & Migration
- **File:** `services/wallet-service/prisma/schema.prisma`
  - Thêm `PROMO` vào `enum SystemWalletCode`.
  - Thêm field `subsidyAmount Decimal @default(0) @db.Decimal(20, 2)` vào model `WalletHold`.
- **File migration mới:** `services/wallet-service/prisma/migrations/<timestamp>_add_promo_wallet_and_hold_subsidy/migration.sql`
  - Thêm giá trị enum `'PROMO'` vào `"SystemWalletCode"`.
  - Thêm cột `"subsidyAmount" DECIMAL(20,2) NOT NULL DEFAULT 0` vào `"WalletHold"`.
  - Seed idempotent bản ghi ví hệ thống `PROMO`:
    ```sql
    INSERT INTO "Wallet" ("ownerType", "systemCode", "balance", "heldBalance", "currency", "status", "kycTier", "createdAt", "updatedAt")
    VALUES ('SYSTEM', 'PROMO', 0, 0, 'VND', 'ACTIVE', 0, NOW(), NOW())
    ON CONFLICT ("systemCode") DO NOTHING;
    ```

### W2. `wallet-service` — Validation, DTO & Routes
- **File:** `services/wallet-service/src/validations/wallet.validation.ts`
  - Thêm `'PROMO'` vào `systemCode` enum của `creditDebitSchema`.
  - Tạo `captureSchema` mở rộng từ `referenceSchema`: thêm `subsidyAmount` (tùy chọn, chuỗi số `>= 0`, tối đa 2 chữ số thập phân, không chấp nhận số âm hoặc `NaN`).
  - Tạo `promoSettleSchema` (`referenceId`, `amount > 0`, `destinationUserId?`, `destinationOwnerType?`, `note?`).
  - Tạo `promoRefundSchema` (`referenceId`, `originalReferenceId`, `amount > 0`, `destinationUserId?`, `destinationOwnerType?`, `note?`).
- **File:** `services/wallet-service/src/dtos/wallet.dto.ts`
  - Cập nhật `CaptureHoldDto`, bổ sung `PromoSettleDto`, `PromoRefundDto`.
- **File:** `services/wallet-service/src/routes/wallet.routes.ts` & `src/controllers/wallet.controller.ts`
  - Cập nhật `POST /:userId/capture` dùng `schemas.captureSchema`, truyền `subsidyAmount` xuống `walletHoldService.captureHold(...)`.
  - Đăng ký 2 route nội bộ **trước** nhóm route `/:userId/*` (gắn `requireInternalOrAdmin`):
    - `POST /api/wallets/system/promo-settle`
    - `POST /api/wallets/system/promo-refund`

### W3. `wallet-service` — Ledger & Hold Service (Chống Deadlock + Idempotency)
- **File:** `services/wallet-service/src/services/ledger.service.ts`
  - Thêm `moveMoneyWithSubsidyTxInternal(tx, input)`:
    - Kiểm tra idempotency theo `walletId_referenceId` trên `fromWallet`; nếu replay thì đối chiếu khớp cả `userAmount` và `subsidyAmount` (lệch → ném `409 REFERENCE_ID_REUSED`).
    - Kiểm tra `assertWalletActive` cho cả 3 ví (`fromWallet`, `promoWallet`, `toWallet`) và khớp `currency`.
    - Nếu bật `PROMO_ENFORCE_BUDGET=true` và `promoWallet.balance.lt(subsidyAmount)` → ném `422 PROMO_BUDGET_EXCEEDED`.
    - Cập nhật số dư 3 ví (`fromWallet.heldBalance -= userAmount`, `fromWallet.balance -= userAmount`, `promoWallet.balance -= subsidyAmount`, `toWallet.balance += userAmount + subsidyAmount`).
    - Ghi 3 dòng `LedgerEntry` dùng chung 1 `transactionId` và cùng `referenceId`.
    - Ghi `WalletOutboxEvent` (`wallet.balance_deducted` với `userAmount` cho USER; nếu `toWallet` là `USER` hoặc `MERCHANT` thì ghi `wallet.balance_added` với `totalAmount`).
  - Thêm `reverseMoneyWithSubsidyTxInternal(tx, input)` cho luồng hoàn tiền 3 chân (`DEBIT DEST`, `CREDIT USER`, `CREDIT PROMO`).
- **File:** `services/wallet-service/src/services/wallet-hold.service.ts`
  - Cập nhật `captureHold(userId, referenceId, ownerType, subsidyAmountInput = '0')`:
    - Nếu `subsidyAmount > 0`: lấy `promoWallet.id` (`systemCode = PROMO`) và đưa vào mảng `ids` trước khi gọi `lockAndFetchWalletsTx(tx, ids)` (khóa tăng dần theo `id`, tuyệt đối tránh deadlock).
    - Khi replay (`hold.status === HoldStatus.CAPTURED`): xác nhận `hold.subsidyAmount.equals(subsidyAmount)`, nếu khác ném `409 REFERENCE_ID_REUSED`.
    - Nếu `subsidyAmount > 0`: gọi `moveMoneyWithSubsidyTxInternal`, cập nhật `WalletHold` (`status = CAPTURED`, `transactionId`, `subsidyAmount`).
    - Nếu `subsidyAmount === 0`: giữ nguyên luồng `moveMoneyTxInternal` cũ (tương thích ngược 100%).
  - Cập nhật `refundCapture(...)`:
    - Đọc `hold.subsidyAmount`; nếu `> 0`, đưa `promoWallet.id` vào mảng `ids` khóa bởi `lockAndFetchWalletsTx`, kiểm tra ví nguồn đủ `hold.amount + hold.subsidyAmount` (nếu không phải ví `SYSTEM`), và gọi `reverseMoneyWithSubsidyTxInternal`.
  - Thêm `settlePromoOnly(dto)` và `refundPromoOnly(dto)`:
    - Khóa 2 ví `[promoWallet.id, destWallet.id]` theo thứ tự tăng dần ID, dùng `moveMoneyTxInternal` giữa `PROMO` và `SETTLEMENT` / `MERCHANT`.

### P1. `payment-service` — Wallet Client & Confirm/Refund Flow
> **Ràng buộc bắt buộc:** Tuân thủ **K16 AST Guard** — mọi lời gọi HTTP sang `wallet-service` phải nằm **NGOÀI** khối `prisma.$transaction(...)`.

- **File:** `services/payment-service/src/clients/wallet.client.ts`
  - Mở rộng `captureHold(userId: string, referenceId: string, subsidyAmount?: string)` truyền `subsidyAmount` khi `BigInt(subsidyAmount) > 0n`.
  - Thêm `settlePromoOnly(input)` gọi `POST /api/wallets/system/promo-settle`.
  - Thêm `refundPromoOnly(input)` gọi `POST /api/wallets/system/promo-refund`.
- **File:** `services/payment-service/src/services/payment.service.ts` (tại cả `confirm` và `internalConfirm`)
  - Lấy `subsidyAmount` từ `payment.discountAmount` (dạng chuỗi số nguyên/BigInt, tuyệt đối không dùng `Number`).
  - Nếu `payment.holdId` tồn tại: gọi `walletClient.captureHold(payment.userId, payment.holdId, subsidyAmount)`.
  - Nếu `payment.holdId === null` và `BigInt(subsidyAmount) > 0n`: gọi `walletClient.settlePromoOnly(...)` với `referenceId = payment.id`, đích là `MERCHANT` (nếu `destinationOwnerType === 'MERCHANT'`) hoặc `SYSTEM` (`SETTLEMENT`).
- **File:** `services/payment-service/src/jobs/refund.worker.ts`
  - Nếu `payment.holdId !== null`: giữ nguyên gọi `wallet.refundCapture(...)` (`wallet-service` tự xử lý hoàn 3 chân dựa trên `hold.subsidyAmount`).
  - Nếu `payment.holdId === null` và `discountAmount > 0`: gọi `wallet.refundPromoOnly(...)` để thu hồi tiền từ `SETTLEMENT` về `PROMO`.

### R1. Kiểm tra Đối soát & Tác động Frontend
- **Đối soát (`reconciliation.service.ts`):** Xác minh không cần đổi công thức đối soát vì:
  - `checkNegativeBalances` đã bỏ qua `ownerType = 'SYSTEM'`.
  - `checkTransactionIntegrity` nhóm theo `transactionId` với $\sum \text{CREDIT} - \sum \text{DEBIT} = 0$.
  - `checkBalanceDriftQuick` & `checkBalanceDriftFull` khớp vì mỗi ví nhận đúng 1 dòng `LedgerEntry` trên mỗi giao dịch.
  - `checkSystemConservation` giữ tổng `SUM(balance) = 0`.
- **Frontend (`PTPMHDV_Frontend`):** Không cần thay đổi UI bắt buộc cho user/merchant.
  - *(Mở rộng tùy chọn đợt sau):* Hiển thị số dư ví `PROMO` (tổng chi khuyến mãi) trên màn `/admin/reconciliation` hoặc `/admin/vouchers`.

---

## 4. Hợp đồng API Nội bộ (Internal Contract)

### 4.1. `POST /api/wallets/:userId/capture` (Mở rộng tương thích ngược)
```json
// Request Body
{
  "referenceId": "hold-uuid-or-ref",
  "subsidyAmount": "20000"
}
```
- `subsidyAmount`: tùy chọn, mặc định `"0"`.

### 4.2. `POST /api/wallets/system/promo-settle` (Mới — dùng khi `finalAmount === "0"`)
```json
// Request Body
{
  "referenceId": "payment-uuid",
  "amount": "100000",
  "destinationUserId": "merchant-id-if-merchant-qr",
  "destinationOwnerType": "SYSTEM",
  "note": "Voucher 100% subsidy (GIAM100K)"
}
```

### 4.3. `POST /api/wallets/system/promo-refund` (Mới — hoàn tiền giao dịch giảm 100%)
```json
// Request Body
{
  "referenceId": "refund_payment-uuid",
  "originalReferenceId": "payment-uuid",
  "amount": "100000",
  "destinationUserId": "merchant-id-if-merchant-qr",
  "destinationOwnerType": "SYSTEM"
}
```

---

## 5. Bộ Test Cases & Tiêu chí Nghiệm thu (Definition of Done)

### 5.1. `wallet-service` (Unit + Integration trên Postgres thật)
- [ ] **TC-01 (Capture 3 chân):** Đơn `100.000đ`, hold `80.000đ`, `subsidyAmount = 20.000đ` → `USER` giảm `80.000đ` (`heldBalance` về `0`), `PROMO` giảm `20.000đ`, `SETTLEMENT`/`MERCHANT` tăng đủ `100.000đ`; 3 dòng `LedgerEntry` chung 1 `transactionId`.
- [ ] **TC-02 (Idempotency Capture):** Replay cùng `(referenceId, subsidyAmount)` trả `replayed: true` và không trừ lặp `PROMO`; replay cùng `referenceId` nhưng khác `subsidyAmount` trả `409 REFERENCE_ID_REUSED`.
- [ ] **TC-03 (Giảm 100% — `promo-settle`):** `USER` không đổi số dư; `PROMO` giảm `100.000đ`; `SETTLEMENT`/`MERCHANT` tăng `100.000đ`; replay cùng `referenceId` là idempotent.
- [ ] **TC-04 (Refund 3 chân & Refund 100%):** Hoàn đơn thường → `SETTLEMENT` giảm `100.000đ`, `USER` tăng `80.000đ`, `PROMO` tăng `20.000đ`. Hoàn đơn giảm 100% → `SETTLEMENT` giảm `100.000đ`, `PROMO` tăng `100.000đ`. Replay refund là idempotent.
- [ ] **TC-05 (Concurrency / Anti-Deadlock):** Chạy song song 10 capture có voucher đồng thời vào cùng `PROMO` và `SETTLEMENT` → 0 deadlock, số dư cuối chính xác tuyệt đối.
- [ ] **TC-06 (Reconciliation):** Chạy `runReconciliation('quick')` và `runReconciliation('full')` sau toàn bộ kịch bản trên → `isBalanced === true`, `anomaliesFound === 0`.

### 5.2. `payment-service` (Unit + Integration + Static Guard)
- [ ] **TC-07 (`confirm` & `internalConfirm`):** Truyền `subsidyAmount` đúng khi `holdId != null`; gọi `settlePromoOnly` khi `holdId == null && discountAmount > 0`.
- [ ] **TC-08 (`refund.worker.ts`):** Hoàn tiền đơn có voucher giảm một phần và đơn giảm 100% đều chuyển trạng thái `REFUNDED` đúng và giữ voucher ở trạng thái `USED`.
- [ ] **TC-09 (K16 AST Guard):** Chạy `tests/k16-transaction-static-guard.test.ts` → **0 vi phạm**.
- [ ] **TC-10 (Build):** `npm run build` ở cả `wallet-service` và `payment-service` pass với **0 lỗi TypeScript**.
