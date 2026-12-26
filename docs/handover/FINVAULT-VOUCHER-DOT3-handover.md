# Báo cáo Bàn giao — FINVAULT VOUCHER ĐỢT 3 (`BE-05`, `BE-08`, `BE-10`)

- **Ngày hoàn thành:** 2026-12-25
- **Repo:** `D:\HOCTAP\PTPMHDV\PTPMHDV_Backend`
- **Nhánh làm việc:** `nguyen`
- **Base `origin/main`:** `0bd1271` (`Already up to date`, 0 xung đột)
- **Commit cuối Đợt 2:** `b399c33`

---

## 1. Bảng các commit Đợt 3 trên nhánh `nguyen`

| Thứ tự | SHA | Commit message | Phạm vi |
| --- | --- | --- | --- |
| 1 | `58ffde0` | `feat(payment): add admin voucher management APIs with ADMIN role guard` | `BE-05` |
| 2 | `76e5945` | `feat(utilities): forward optional voucherCode to payment-service on topup and bill pay` | `BE-08` |
| 3 | `87633c2` | `feat(payment): add idempotent voucher seed script and Dot 3 integration tests` | `BE-10` |
| 4 | *(commit tài liệu hiện tại)* | `docs(voucher): add Dot 3 handover report` | Báo cáo bàn giao |

---

## 2. Mọi thay đổi runtime (liệt kê đầy đủ)

> Không thêm dependency mới. Không tạo hay sửa migration Prisma ở cả `payment-service` lẫn `utilities-service`. Không sửa `wallet-service`. K16 AST Guard **0 vi phạm**.

### 2.1. `services/payment-service`
| File | Loại thay đổi | Mô tả chi tiết |
| --- | --- | --- |
| `services/payment-service/src/validations/admin-voucher.validation.ts` | Thêm mới | Zod schema `.strict()` cho `POST /api/admin/vouchers` (validate `code`, `FIXED`/`PERCENT`, `maxDiscountAmount`, `minOrderAmount`, chặn `WALLET_TRANSFER` trong `applicableTypes`, `endAt > startAt`), `GET /api/admin/vouchers`, `PATCH /api/admin/vouchers/:id/status`. |
| `services/payment-service/src/controllers/admin-voucher.controller.ts` | Thêm mới | Controller cho `createVoucher` (`201`), `listVouchers` (`200`), `updateVoucherStatus` (`200`). |
| `services/payment-service/src/routes/admin-voucher.routes.ts` | Thêm mới | Router phân quyền 2 lớp ở tầng service: `requireGateway` + `requireRole('ADMIN')` + `attachRequestId`. |
| `services/payment-service/src/app.ts` | Sửa | Mount `app.use('/api/admin/vouchers', adminVoucherRoutes)`. |
| `services/payment-service/src/services/voucher.service.ts` | Sửa | Bổ sung `createAdminVoucher` (bắt `P2002` -> `409 VOUCHER_CODE_ALREADY_EXISTS`), `listAdminVouchers` (lọc `status`, `search`, thống kê `claimedCount`, `reservedCount`, `usedCount`, `expiredCount`, `remainingQuota`), `updateAdminVoucherStatus` (`ACTIVE`/`PAUSED`). |
| `services/payment-service/scripts/seed-vouchers.ts` | Thêm mới | Script seed idempotent 4 voucher mẫu (`CHAOBAN`, `QR10`, `NAPTHE5K`, `HOADON15K`) bằng `prisma.voucher.upsert`, export `seedDefaultVouchers(db)`. |
| `services/payment-service/package.json` | Sửa | Thêm script `"seed:vouchers": "tsx scripts/seed-vouchers.ts"`. |

### 2.2. `services/utilities-service`
| File | Loại thay đổi | Mô tả chi tiết |
| --- | --- | --- |
| `services/utilities-service/src/types/utility.ts` | Sửa | Mở rộng `CheckoutRequest` (`voucherCode?`), `CheckoutResponse` (`originalAmount?`, `discountAmount?`, `finalAmount?`, `voucherCode?`), `OrderView` (`finalAmount?`, `voucherCode?`). |
| `services/utilities-service/src/validations/utility.validation.ts` | Sửa | Nhận `voucherCode` tùy chọn trong `parseTopupBody` và `parseBillPayBody` (validate `1..50` ký tự, chuẩn hóa `trim().toUpperCase()`). |
| `services/utilities-service/src/controllers/utilityController.ts` | Sửa | Truyền `voucherCode` vào `createUtilityOrder` ở cả `createTopupHandler` và `payBillHandler` (vẫn đối chiếu `bill.amount` trên giá gốc), trả kèm `finalAmount`/`voucherCode` trong `toOrderView` khi có. |
| `services/utilities-service/src/services/orderService.ts` | Sửa | Mở rộng `payloadHashFor` (giữ nguyên hash cũ khi không có `voucherCode`; băm thêm `voucherCode` khi có), chuyển `voucherCode` sang `paymentClient.checkout`, cập nhật `discountAmount` từ response `payment-service` trên `UtilityOrder`, lan truyền nguyên mã lỗi 4xx `VOUCHER_*` và message từ `payment-service`. |
| `services/utilities-service/src/services/paymentClient.ts` | Sửa | Đính kèm `voucherCode` vào body `POST /api/payments/checkout` khi có, đọc `originalAmount`/`discountAmount`/`amount` (`finalAmount`)/`voucherCode` từ `payment-service`, giữ `upstreamMessage` trong `PaymentClientError`. |

### 2.3. File test mới (không ảnh hưởng runtime production)
- `services/payment-service/tests/voucher-admin.integration.test.ts`
- `services/utilities-service/tests/voucher-utility.test.ts`

---

## 3. Danh sách mọi mã lỗi mới

- **7 mã lỗi chuẩn phía User/Checkout (giữ nguyên từ Đợt 1–2):**
  `VOUCHER_NOT_FOUND` (404), `VOUCHER_EXPIRED` (400), `VOUCHER_OUT_OF_QUOTA` (409), `VOUCHER_ALREADY_CLAIMED` (409), `VOUCHER_MIN_ORDER_NOT_MET` (400), `VOUCHER_NOT_APPLICABLE` (400), `VOUCHER_IN_USE` (409).
- **1 mã lỗi mới ở API Admin (`BE-05`):**
  - `VOUCHER_CODE_ALREADY_EXISTS` (HTTP `409`): trả về khi Admin tạo voucher trùng `code` đã tồn tại trong DB (`P2002`).

---

## 4. Hướng dẫn chạy lệnh seed mẫu

Trong thư mục `services/payment-service` (sau khi đã có `DATABASE_URL` hoặc `PAYMENT_DATABASE_URL` và đã chạy `npx prisma migrate deploy`):

```powershell
cd D:\HOCTAP\PTPMHDV\PTPMHDV_Backend\services\payment-service
npm run seed:vouchers
```

Lệnh có tính lũy đẳng (`upsert`), chạy lặp lại nhiều lần không lỗi và luôn bảo đảm 4 voucher mẫu: `CHAOBAN`, `QR10`, `NAPTHE5K`, `HOADON15K`.

---

## 5. Bảng kết quả kiểm thử & Output THÔ

| Hạng mục | Nhãn | Kết quả | Ghi chú |
| --- | --- | --- | --- |
| `payment-service`: `npm run build` | `UNIT` | **PASS** | 0 lỗi TypeScript |
| `payment-service`: `voucher-service.test.ts` + `k06-merchant-payment.test.ts` + `k16-transaction-static-guard.test.ts` | `UNIT` | **PASS** | 20/20 test đạt; K16 AST Guard **0 vi phạm** |
| `payment-service`: `prisma migrate deploy` + `voucher-lifecycle.integration.test.ts` + `voucher-admin.integration.test.ts` trên Postgres 16 riêng (`-p finvault-voucher-dot3-test`, đã `down -v`) | `INTEGRATION` | **PASS** | 10/10 test đạt (phân quyền 401/403 tầng service, CRUD Admin, chặn `WALLET_TRANSFER`, `PAUSED` chặn claim/preview, seed idempotent 2 lần, retry `FAILED` hold, và toàn bộ 6 test lifecycle Đợt 2) |
| `utilities-service`: `npm run typecheck` | `UNIT` | **PASS** | `tsc --noEmit` — 0 lỗi |
| `utilities-service`: `prisma migrate deploy` + `validate.test.ts` + `order.test.ts` + `voucher-utility.test.ts` trên Postgres 16 riêng (`-p finvault-voucher-dot3-test`, đã `down -v`) | `UNIT` / `INTEGRATION` | **PASS** | 20/20 test đạt (tương thích ngược 100% test cũ `validate` + `order`, xác thực `voucherCode`, `payloadHashFor`, `HttpPaymentClient`, `createUtilityOrder` lưu `discountAmount`, `422` đổi `voucherCode`, lan truyền `400 VOUCHER_MIN_ORDER_NOT_MET`) |
| Quét secret trên `git diff b399c33..HEAD` | `UNIT` | **PASS** | `NO_SECRETS_FOUND` |

### 5.1. Output THÔ — `payment-service` build, `k06`, `k16-transaction-static-guard`, `voucher-service` (`UNIT`)

```text
> transaction-service@1.0.0 build
> tsc -p tsconfig.json

▶ K16-6 / K21: Automated AST Guard & Regression Blocker Suite
  ✔ Quét toàn bộ thư mục payment-service/src: 0 vi phạm trên toàn bộ các khối transaction (199.6127ms)
  ✔ Quét mã nguồn thực tế: p2p.service.ts có 9 khối transaction và 0 vi phạm (5.7771ms)
  ✔ Bẫy vi phạm 1: Phát hiện và chặn nếu ai đó gọi this.wallet.createHold trong transaction (0.9672ms)
  ✔ Bẫy vi phạm 2: Phát hiện và chặn nếu ai đó gọi fetch() mạng trong transaction (0.3373ms)
  ✔ Bẫy vi phạm 3: Phát hiện và chặn nếu ai đó dùng setTimeout / sleep giữ lock DB trong transaction (0.4164ms)
✔ K16-6 / K21: Automated AST Guard & Regression Blocker Suite (208.8738ms)
ℹ tests 20
ℹ suites 1
ℹ pass 20
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1252.1739
```

### 5.2. Output THÔ — `payment-service` integration (`voucher-lifecycle` + `voucher-admin` + `seed`) (`INTEGRATION`)

```text
=== PAYMENT-SERVICE VOUCHER INTEGRATION TESTS (LIFECYCLE + ADMIN + SEED) ===
✔ BE-05 security: /api/admin/vouchers blocks unauthenticated (401) and USER role (403) at service layer (795.6925ms)
✔ BE-05 CRUD: ADMIN creates voucher (201), rejects duplicate (409) and WALLET_TRANSFER (400), lists with stats, toggles PAUSED (200) (182.3773ms)
✔ BE-10: seedDefaultVouchers is idempotent across 2 consecutive runs with exact 4 default vouchers (30.0082ms)
✔ BE-10: retry checkout after FAILED hold re-reserves released voucher with same Idempotency-Key (124.1231ms)
✔ BE-04: claim atomic, perUserLimit, parallel quota=1 race, and user isolation (734.6305ms)
✔ BE-06: parallel checkout race on same UserVoucher -> 1 RESERVED, 1 gets 409 VOUCHER_IN_USE (45.5277ms)
✔ BE-06: Merchant QR holds finalAmount (80000, not 100000), idempotency detects voucherCode change, P2P blocked (35.2955ms)
✔ BE-07: confirm consumes voucher once (+1 usedCount, even if paused after reserve), refund keeps USED & refunds finalAmount (110.9141ms)
✔ BE-07: cancel (PHONE_TOPUP & MERCHANT_QR), expiry sweep (CLAIMED vs EXPIRED), and capture 4xx failure all release voucher (242.6255ms)
✔ BE-06/BE-07: zero-amount checkout (voucher covers 100%) skips createHold & captureHold and consumes voucher (54.644ms)
ℹ tests 10
ℹ suites 0
ℹ pass 10
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 3123.3629
```

### 5.3. Output THÔ — `utilities-service` typecheck + `validate` + `order` + `voucher-utility` (`UNIT` / `INTEGRATION`)

```text
> utilities-service@1.0.0 typecheck
> tsc --noEmit

=== UTILITIES-SERVICE TESTS (VALIDATE + ORDER + VOUCHER) ===
✔ a new order stores the 3% discount as an integer and never moves money itself (152.3005ms)
✔ discount uses floor(amount * 3 / 100) for every denomination (142.4364ms)
✔ the same key with the same payload replays the existing order (52.3856ms)
✔ the same key with a different payload is rejected with 422 (38.8784ms)
✔ twenty concurrent requests with one key create one order and one payment (108.8315ms)
✔ a 5xx checkout keeps PENDING_PAYMENT and a retry resumes the same order (39.5608ms)
✔ a definite 4xx checkout marks the order FAILED and forwards the payment code (41.8623ms)
✔ checkout forwards the caller Gateway token and never the internal key (60.0332ms)
✔ a payment response with only the real Payment id field still stores paymentId (75.6759ms)
✔ a missing Idempotency-Key is rejected with 400 (99.385ms)
✔ an over-long Idempotency-Key is rejected with 400 (14.4246ms)
✔ amounts outside the fixed denomination list are rejected with 400 (35.6797ms)
✔ a phone number outside the Vietnamese mobile pattern is rejected with 400 (25.334ms)
✔ a +84 phone number is normalised to the local 0 form (53.6985ms)
✔ a userId in the body is ignored and ownership comes from the Gateway token (81.1036ms)
✔ the utilities routes require a Gateway token (14.1493ms)
✔ BE-08 validation: parseTopupBody and parseBillPayBody normalize optional voucherCode and reject > 50 chars (2.4966ms)
✔ BE-08 idempotency hash: payloadHashFor changes when voucherCode is added/changed and stays backward-compatible when omitted (7.6438ms)
✔ BE-08 HttpPaymentClient: forwards voucherCode, reads discount/finalAmount, and propagates 4xx VOUCHER_* error (68.0092ms)
✔ BE-08 integration: createUtilityOrder forwards voucherCode, saves discountAmount, detects idempotency payload change, and propagates VOUCHER_* 4xx (147.0847ms)
ℹ tests 20
ℹ suites 0
ℹ pass 20
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 4252.6586
=== CLEANUP DOCKER COMPOSE ===
 Container finvault-voucher-dot3-test-postgres-voucher-dot3-test-1 Stopping 
 Container finvault-voucher-dot3-test-postgres-voucher-dot3-test-1 Stopped 
 Container finvault-voucher-dot3-test-postgres-voucher-dot3-test-1 Removing 
 Container finvault-voucher-dot3-test-postgres-voucher-dot3-test-1 Removed 
 Network finvault-voucher-dot3-test_default Removing 
 Network finvault-voucher-dot3-test_default Removed 
```

---

## 6. Nội dung mô tả PR trọn bộ Backend (`BE-01` → `BE-10`, `nguyen -> main`)

```markdown
## FinVault Voucher — Trọn bộ Backend MVP (`BE-01` → `BE-10`)

Triển khai đầy đủ hệ thống Voucher khuyến mãi trên Backend (không sửa `wallet-service`, không làm gãy dữ liệu `Payment` và `UtilityOrder` cũ):

- **BE-01 & BE-02 (Schema & Migration):** Thêm 3 enum, model `Voucher`, `UserVoucher` và 4 cột nullable trên `Payment` cùng migration `20261225000000_add_voucher_models`.
- **BE-03 (Logic tính giảm giá & điều kiện):** Tính giảm giá bằng `BigInt` (làm tròn xuống VND cho `PERCENT`, cắt trần `maxDiscountAmount`/`originalAmount`), đúng 7 mã lỗi chuẩn, chặn tuyệt đối P2P (`WALLET_TRANSFER`), map `PAUSED -> VOUCHER_NOT_APPLICABLE`.
- **BE-04 (API User `/api/vouchers/*`):** `GET /api/vouchers`, `POST /api/vouchers/:code/claim` (khóa `FOR UPDATE` chống race quota/`perUserLimit`), `GET /api/vouchers/me` (lazy-expire), `POST /api/vouchers/preview` (cô lập user).
- **BE-05 (API Admin `/api/admin/vouchers/*`):** `POST`, `GET` (kèm thống kê), `PATCH /:id/status` với bảo vệ 2 lớp `requireGateway` + `requireRole('ADMIN')`.
- **BE-06 & BE-07 (Checkout & Vòng đời Voucher):** Tích hợp `voucherCode` tùy chọn vào Merchant QR và Checkout chung, khóa nguyên tử `CLAIMED -> RESERVED`, hold ví đúng bằng `finalAmount` (hỗ trợ `0đ`), `confirm` tiêu thụ `USED` (+1 `usedCount` đúng 1 lần), `cancel` (đã sửa nhánh hủy Merchant QR)/`expiry`/`capture 4xx` nhả `CLAIMED`/`EXPIRED`, `refund` hoàn đúng `finalAmount` và không hoàn voucher đã `USED`.
- **BE-08 (`utilities-service`):** Chuyển tiếp `voucherCode` tùy chọn trên Nạp điện thoại và Thanh toán hóa đơn sang `payment-service`, cập nhật `discountAmount` và bảo toàn idempotency `payloadHash`.
- **BE-09 (API Gateway):** Proxy `/api/vouchers` và `/api/admin/vouchers` (đặt trước `/api/admin`) sang `payment-service`.
- **BE-10 (Seed & Tests):** Script `npm run seed:vouchers` idempotent 4 mã mẫu (`CHAOBAN`, `QR10`, `NAPTHE5K`, `HOADON15K`) cùng bộ test unit + integration trên PostgreSQL 16 riêng.

### Kết quả kiểm thử
- `payment-service`: `npm run build` (PASS), `k16-transaction-static-guard` (0 vi phạm), `voucher-service` + `k06` (20/20 PASS), integration `voucher-lifecycle` + `voucher-admin` + `seed` trên Postgres 16 riêng (10/10 PASS).
- `utilities-service`: `npm run typecheck` (PASS), `validate` + `order` + `voucher-utility` trên Postgres 16 riêng (20/20 PASS).
- `gateway`: `test:security` (41/41 PASS), `voucher-proxy.test.ts` (4/4 PASS).
```
