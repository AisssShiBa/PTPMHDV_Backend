# Báo cáo Bàn giao — FINVAULT VOUCHER ĐỢT 2 (`BE-04`, `BE-06`, `BE-07`)

- **Ngày hoàn thành:** 2026-12-25
- **Repo:** `D:\HOCTAP\PTPMHDV\PTPMHDV_Backend`
- **Nhánh làm việc:** `nguyen` (**chưa push** lên `origin/nguyen`)
- **Base `origin/main`:** `0bd1271` (`Already up to date`, 0 xung đột)
- **Commit cuối Đợt 1:** `8d65859`

---

## 1. Bảng các commit Đợt 2 trên nhánh `nguyen`

| Thứ tự | SHA | Commit message | Phạm vi |
| --- | --- | --- | --- |
| 1 | `29f5887` | `feat(payment): add user voucher endpoints and atomic claim` | `BE-04` |
| 2 | `3cf4683` | `feat(payment): integrate voucher reservation and finalAmount hold into checkout` | `BE-06` |
| 3 | `f2215cc` | `feat(payment): handle voucher consume on confirm and release on cancel/expiry/failure` | `BE-07` |
| 4 | `5c55ae8` | `test(payment): add voucher lifecycle and concurrency integration tests` | Integration test DB thật |
| 5 | *(commit tài liệu hiện tại)* | `docs(voucher): update API contract and add Dot 2 handover report` | Cập nhật hợp đồng & bàn giao |

---

## 2. Mọi thay đổi runtime (liệt kê đầy đủ)

> Không thêm dependency mới. Không tạo hay sửa migration Prisma. Không chạm vào `wallet-service`. K16 AST Guard **0 vi phạm**.

| File | Loại thay đổi | Mô tả chi tiết |
| --- | --- | --- |
| `services/payment-service/src/validations/voucher.validation.ts` | Thêm mới | Zod schema cho 4 endpoint user (`GET /api/vouchers`, `POST /api/vouchers/:code/claim`, `GET /api/vouchers/me`, `POST /api/vouchers/preview` với `.strict()`). |
| `services/payment-service/src/controllers/voucher.controller.ts` | Thêm mới | Controller lấy `userId` tuyệt đối từ `req.auth!.userId`, ủy quyền cho `VoucherService`. |
| `services/payment-service/src/routes/voucher.routes.ts` | Thêm mới | Router dùng `requireGateway`, `attachRequestId`, `validate(...)` cho 4 route `/me`, `/preview`, `/:code/claim`, `/`. |
| `services/payment-service/src/app.ts` | Sửa | Mount `app.use('/api/vouchers', voucherRoutes)`. |
| `services/payment-service/src/services/voucher.service.ts` | Sửa | Bổ sung `VoucherService` (`listAvailableVouchers`, `claimVoucher` khóa `FOR UPDATE`, `listMyVouchers` có lazy-expire `CLAIMED -> EXPIRED`, `previewVoucher` cô lập user) và 3 helper transactional (`reserveUserVoucherInTx`, `consumeReservedVoucherInTx`, `releaseReservedVoucherInTx`, `formatVndDecimal`). |
| `services/payment-service/src/validations/payment.validation.ts` | Sửa | Mở rộng `checkoutSchema` và `merchantCheckoutSchema` (giữ `.strict()`) nhận thêm `voucherCode` tùy chọn. |
| `services/payment-service/src/controllers/payment.controller.ts` | Sửa | Truyền `voucherCode` vào `merchantPaymentService.checkout(...)`. |
| `services/payment-service/src/services/merchant-payment.service.ts` | Sửa | Đưa `voucherCode` vào `requestHash` (giữ nguyên hash cũ khi không có `voucherCode`), khóa & chuyển `CLAIMED -> RESERVED` nguyên tử trong `$transaction` cùng tạo `Payment`, hold ví đúng bằng `finalAmount` (bỏ qua `createHold` nếu `finalAmount === '0'`), nhả voucher khi `createHold` lỗi 4xx, trả kèm 4 trường voucher trên response. |
| `services/payment-service/src/services/payment.service.ts` | Sửa | (1) `checkout`: chặn `WALLET_TRANSFER` kèm `voucherCode` (`400 VOUCHER_NOT_APPLICABLE`), đưa `voucherCode` vào `requestHash`, reserve voucher trong `$transaction`, hold đúng `finalAmount` (bỏ qua nếu `0`), nhả voucher nếu `createHold` lỗi; (2) `confirm` & `internalConfirm`: bỏ qua `captureHold` nếu `holdId === null`, gọi `consumeReservedVoucherInTx` khi `SUCCESS` (tăng `usedCount` đúng +1), gọi `releaseReservedVoucherInTx` khi `EXPIRED` / `FAILED` / merchant inactive; (3) `cancel`: **sửa điều kiện định tuyến Merchant QR** thành `payment.type === PaymentType.WALLET_TRANSFER && payment.destinationOwnerType !== 'MERCHANT'` để hủy Merchant QR không bị đẩy nhầm sang `P2pService.cancel`, dùng `updateMany` có điều kiện `PENDING -> CANCELLED` + `releaseReservedVoucherInTx`. |
| `services/payment-service/src/jobs/payment-expiry.job.ts` | Sửa | Trong `sweepExpiredPayments` (nhánh `updateResult.count === 1`), gọi `releaseReservedVoucherInTx` để nhả `RESERVED -> CLAIMED` (hoặc `EXPIRED` nếu đã quá `endAt`). |

### Quy tắc nghiệp vụ cốt lõi đã triển khai
- **Quy tắc đếm `totalQuota` khi claim (`claimVoucher`):** Khóa dòng `Voucher` bằng `SELECT ... FROM "Voucher" WHERE "code" = $1 FOR UPDATE` trong `$transaction`, sau đó đếm tổng bản ghi `UserVoucher` của voucher ở trạng thái `CLAIMED | RESERVED | USED`. Nếu `activeClaimCount >= totalQuota` hoặc `usedCount >= totalQuota` -> ném `409 VOUCHER_OUT_OF_QUOTA`. Đồng thời đếm **mọi** bản ghi `UserVoucher` của `(userId, voucherId)` (kể cả `USED`/`EXPIRED`): nếu `>= perUserLimit` -> `409 VOUCHER_ALREADY_CLAIMED`.
- **Xử lý `finalAmount === '0'` (voucher giảm 100% giá trị đơn):** Khi `BigInt(finalAmount) === 0n`, bản ghi `Payment` lưu `amount = '0'`, `holdId = null`, bỏ qua `walletClient.createHold` ở bước checkout và bỏ qua `walletClient.captureHold` ở bước `confirm`/`internalConfirm`, sau đó chuyển `Payment -> SUCCESS` và gọi `consumeReservedVoucherInTx` như bình thường.

---

## 3. Danh sách mã lỗi mới

- **Không phát sinh mã lỗi mới ngoài 7 mã lỗi chuẩn đã duyệt ở Đợt 1:**
  `VOUCHER_NOT_FOUND` (404), `VOUCHER_EXPIRED` (400), `VOUCHER_OUT_OF_QUOTA` (409), `VOUCHER_ALREADY_CLAIMED` (409), `VOUCHER_MIN_ORDER_NOT_MET` (400), `VOUCHER_NOT_APPLICABLE` (400), `VOUCHER_IN_USE` (409).

---

## 4. Bảng kết quả kiểm thử & Output THÔ

| Hạng mục | Nhãn | Kết quả | Ghi chú |
| --- | --- | --- | --- |
| `payment-service`: `npm run build` (`tsc -p tsconfig.json`) | `UNIT` | **PASS** | 0 lỗi TypeScript |
| `payment-service`: `tests/k16-transaction-static-guard.test.ts` | `UNIT` | **PASS** | **0 vi phạm** trên toàn bộ `payment-service/src` |
| `payment-service`: `tests/voucher-service.test.ts` + `tests/k06-merchant-payment.test.ts` + `tests/k16-transaction-static-guard.test.ts` | `UNIT` | **PASS** | 20/20 test đạt |
| `payment-service`: `prisma migrate deploy` + `tests/voucher-lifecycle.integration.test.ts` trên Postgres 16 riêng (`-p finvault-voucher-dot2-test`, đã `down -v`) | `INTEGRATION` | **PASS** | 6/6 test integration đạt (claim race, checkout race `409 VOUCHER_IN_USE`, hold `finalAmount`, idempotency `422`, P2P block `400`, confirm +1 `usedCount`, cancel `PHONE_TOPUP` & `MERCHANT_QR`, expiry sweep `CLAIMED`/`EXPIRED`, capture 4xx release, refund giữ `USED`, zero-amount checkout) |
| Quét secret trên `git diff 8d65859..HEAD` | `UNIT` | **PASS** | `NO_SECRETS_FOUND` |

### 4.1. Output THÔ — `npm run build`, `k06`, `k16-transaction-static-guard`, `voucher-service` (`UNIT`)

```text
> transaction-service@1.0.0 build
> tsc -p tsconfig.json

✔ 1. T20: Valid signed QR + APPROVED merchant creates hold targeting MERCHANT wallet from QR (including > MAX_SAFE_INTEGER amount) (13.4604ms)
✔ 2. T20: Rejects client-supplied merchantId/destinationOwnerType on merchantCheckoutSchema AND closes loophole on legacy /checkout & /p2p/checkout (4.8232ms)
✔ 3. T20: Invalid QR (400 INVALID_QR) and inactive merchant (409 MERCHANT_NOT_ACTIVE) never call wallet hold (0.8557ms)
✔ 4. T20: Idempotency replay returns completed payment even when merchant-service is DOWN; different amount with same key returns 422 (0.9571ms)
✔ 5. T20/K16 Confirm: merchant-service 503 returns 503 without consuming jti or releasing hold; merchant REJECTED releases hold & marks FAILED (2.6478ms)
✔ 6. T20/K13 Refund guard: blocks refund for destinationOwnerType === MERCHANT with 409 MERCHANT_REFUND_NOT_SUPPORTED (0.654ms)
✔ 7. Static audit: new K06 merchant files have no Number()/parseFloat() on money and no console.* token leaks (2.0205ms)
▶ K16-6 / K21: Automated AST Guard & Regression Blocker Suite
  ✔ Quét toàn bộ thư mục payment-service/src: 0 vi phạm trên toàn bộ các khối transaction (264.9001ms)
  ✔ Quét mã nguồn thực tế: p2p.service.ts có 9 khối transaction và 0 vi phạm (16.2129ms)
  ✔ Bẫy vi phạm 1: Phát hiện và chặn nếu ai đó gọi this.wallet.createHold trong transaction (1.8601ms)
  ✔ Bẫy vi phạm 2: Phát hiện và chặn nếu ai đó gọi fetch() mạng trong transaction (0.655ms)
  ✔ Bẫy vi phạm 3: Phát hiện và chặn nếu ai đó dùng setTimeout / sleep giữ lock DB trong transaction (0.5786ms)
✔ K16-6 / K21: Automated AST Guard & Regression Blocker Suite (286.0218ms)
✔ FIXED voucher: normal discount and discount capped at originalAmount (never negative) (2.8857ms)
✔ PERCENT voucher: without cap, with maxDiscountAmount cap, and floor rounding for fractional VND (8.2423ms)
✔ Rejects WALLET_TRANSFER (P2P) with 400 VOUCHER_NOT_APPLICABLE even when applicableTypes is empty (1.0856ms)
✔ Allows MERCHANT_QR, PHONE_TOPUP, BILL_PAYMENT when in applicableTypes and rejects otherwise (0.8691ms)
✔ Rejects voucher before startAt or after endAt with 400 VOUCHER_EXPIRED (0.8107ms)
✔ Rejects order below minOrderAmount with 400 VOUCHER_MIN_ORDER_NOT_MET and exact missingAmount (0.611ms)
✔ Rejects PAUSED voucher with 400 VOUCHER_NOT_APPLICABLE (no extra error code outside the 7 standard codes) (0.7463ms)
✔ Rejects negative, zero, fractional, or invalid order amounts with 400 INVALID_AMOUNT (0.7432ms)
ℹ tests 20
ℹ suites 1
ℹ pass 20
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1307.4349
```

### 4.2. Output THÔ — `prisma migrate deploy` & `voucher-lifecycle.integration.test.ts` (`INTEGRATION`)

```text
=== PRISMA MIGRATE DEPLOY ===
Prisma schema loaded from prisma\schema.prisma
Datasource "db": PostgreSQL database "payment_voucher_dot2_test", schema "public" at "127.0.0.1:15440"

15 migrations found in prisma/migrations
All migrations have been successfully applied.
=== VOUCHER LIFECYCLE INTEGRATION TESTS ===
✔ BE-04: claim atomic, perUserLimit, parallel quota=1 race, and user isolation (776.7156ms)
✔ BE-06: parallel checkout race on same UserVoucher -> 1 RESERVED, 1 gets 409 VOUCHER_IN_USE (47.4617ms)
✔ BE-06: Merchant QR holds finalAmount (80000, not 100000), idempotency detects voucherCode change, P2P blocked (48.493ms)
✔ BE-07: confirm consumes voucher once (+1 usedCount, even if paused after reserve), refund keeps USED & refunds finalAmount (123.6552ms)
✔ BE-07: cancel (PHONE_TOPUP & MERCHANT_QR), expiry sweep (CLAIMED vs EXPIRED), and capture 4xx failure all release voucher (217.2922ms)
✔ BE-06/BE-07: zero-amount checkout (voucher covers 100%) skips createHold & captureHold and consumes voucher (56.3675ms)
ℹ tests 6
ℹ suites 0
ℹ pass 6
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1679.261
=== CLEANUP DOCKER COMPOSE ===
 Container finvault-voucher-dot2-test-postgres-voucher-dot2-test-1 Stopping 
 Container finvault-voucher-dot2-test-postgres-voucher-dot2-test-1 Stopped 
 Container finvault-voucher-dot2-test-postgres-voucher-dot2-test-1 Removing 
 Container finvault-voucher-dot2-test-postgres-voucher-dot2-test-1 Removed 
 Network finvault-voucher-dot2-test_default Removing 
 Network finvault-voucher-dot2-test_default Removed 
```

---

## 5. Phần chưa làm (Đợt 3–5) & Mô tả PR dự kiến

### Phần chưa làm
- `BE-05`: API Admin quản lý voucher (`/api/admin/vouchers`, `PATCH /api/admin/vouchers/:id/status`, thống kê).
- `BE-08`: Tích hợp voucher vào `utilities-service`.
- `BE-10`: Script seed voucher mẫu & test race condition mở rộng.
- `BE-11`: Thông báo voucher ở `notification-service` (nếu có).
- `FE-01..08`: Giao diện Voucher phía Frontend.

### Nội dung mô tả PR dự kiến (`nguyen -> main`)

```markdown
## Tóm tắt — FinVault Voucher Đợt 1 + Đợt 2 (`BE-01`, `BE-02`, `BE-03`, `BE-04`, `BE-06`, `BE-07`, `BE-09`)

- **BE-04 (`/api/vouchers/*`):** Mở 4 endpoint user (`GET /api/vouchers`, `POST /api/vouchers/:code/claim` khóa `FOR UPDATE` chống race quota/perUserLimit, `GET /api/vouchers/me` tự chuyển `CLAIMED -> EXPIRED` quá hạn, `POST /api/vouchers/preview` cô lập user tuyệt đối).
- **BE-06 (Checkout & Hold `finalAmount`):** Tích hợp `voucherCode` tùy chọn vào `POST /api/payments/merchant/checkout` và `POST /api/payments/checkout`, khóa `UserVoucher` nguyên tử (`CLAIMED -> RESERVED`), đưa `voucherCode` vào `requestHash`, hold ví đúng bằng `finalAmount` (bỏ qua hold nếu `0đ`), chặn P2P `WALLET_TRANSFER` kèm voucher.
- **BE-07 (Vòng đời Voucher):** `confirm`/`internalConfirm` tiêu thụ `RESERVED -> USED` và tăng `usedCount` đúng 1 lần; `cancel` (đã sửa nhánh hủy Merchant QR không đẩy nhầm sang `P2pService`), `sweepExpiredPayments`, hold/capture 4xx fail và merchant inactive đều nhả `RESERVED -> CLAIMED` (hoặc `EXPIRED` nếu quá hạn, idempotent); `refund` hoàn đúng `finalAmount`, không hoàn voucher đã `USED`.
- **Kiểm thử:** `npm run build` (PASS), `k16-transaction-static-guard.test.ts` (0 vi phạm), `k06-merchant-payment.test.ts` + `voucher-service.test.ts` (20/20 PASS), `voucher-lifecycle.integration.test.ts` trên Postgres 16 riêng (6/6 PASS).
```
