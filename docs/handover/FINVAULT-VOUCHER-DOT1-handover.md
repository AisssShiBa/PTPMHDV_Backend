# Báo cáo Bàn giao — FINVAULT VOUCHER ĐỢT 1 (`BE-01`, `BE-02`, `BE-03`, `BE-09`)

- **Ngày hoàn thành:** 2026-12-25
- **Repo:** `D:\HOCTAP\PTPMHDV\PTPMHDV_Backend`
- **Nhánh làm việc:** `nguyen` (**chưa push** lên `origin/nguyen`)
- **Base `origin/main` đã merge:** `0bd1271` (fast-forward từ `19fd80e..0bd1271`, 0 xung đột)

---

## 1. Bảng các commit trên nhánh `nguyen`

| Thứ tự | SHA | Commit message | Phạm vi |
| --- | --- | --- | --- |
| 1 | `5a95489` | `feat(payment): add voucher Prisma models and migration` | `BE-01`, `BE-02` |
| 2 | `2cc6d1e` | `feat(payment): implement voucher discount and eligibility service with unit tests` | `BE-03` |
| 3 | `5b08ccc` | `feat(gateway): proxy /api/vouchers and /api/admin/vouchers to payment-service` | `BE-09` |
| 4 | *(commit tài liệu hiện tại)* | `docs(voucher): add API contract and Dot 1 handover report` | Tài liệu hợp đồng & bàn giao |

---

## 2. Mọi thay đổi runtime (liệt kê đầy đủ)

> Không có thay đổi nào ngoài phạm vi Đợt 1. Không thêm dependency mới. Không chỉnh sửa migration đã commit.

| File | Loại thay đổi | Mô tả chi tiết |
| --- | --- | --- |
| `services/payment-service/prisma/schema.prisma` | Sửa | Thêm 3 enum (`VoucherDiscountType`, `VoucherStatus`, `UserVoucherStatus`), 2 model (`Voucher`, `UserVoucher`), và 4 cột nullable (`originalAmount`, `discountAmount`, `voucherCode`, `userVoucherId`) + quan hệ `userVoucher` + index `@@index([userVoucherId])` trên `Payment`. Không sửa cột/enum/index cũ. |
| `services/payment-service/prisma/migrations/20261225000000_add_voucher_models/migration.sql` | Thêm mới | Migration PostgreSQL tạo 3 enum, 2 bảng `Voucher`/`UserVoucher`, 4 cột nullable trên `Payment`, các index và khóa ngoại (`ON DELETE RESTRICT` / `ON DELETE SET NULL`). |
| `services/payment-service/src/utils/enums.ts` | Sửa | Đồng bộ 3 enum nội bộ `VoucherDiscountType`, `VoucherStatus`, `UserVoucherStatus` tương ứng Prisma. |
| `services/payment-service/src/services/voucher.service.ts` | Thêm mới | Hằng 7 mã lỗi chuẩn & HTTP status, hằng `VOUCHER_APPLICABLE_PAYMENT_TYPES`, chuẩn hóa VND bằng `BigInt`, hàm `calculateVoucherDiscount`, `evaluateVoucherEligibility`, `assertVoucherApplicable`. |
| `gateway/src/app.ts` | Sửa | Thêm `app.use(createServiceProxy('/api/vouchers', env.services.payment))` và `app.use(createServiceProxy('/api/admin/vouchers', env.services.payment))` đặt **trước** `/api/admin` (`env.services.admin`). Giữ nguyên `requireRole('ADMIN')` cho `/api/admin` và toàn bộ middleware/proxy hiện có. |

### Các file test & tài liệu (không ảnh hưởng runtime production)
- `services/payment-service/tests/voucher-migration.integration.test.ts` (test DB thật cho migration `BE-02`)
- `services/payment-service/tests/voucher-service.test.ts` (unit test cho `BE-03`)
- `gateway/tests/voucher-proxy.test.ts` (test proxy/auth cho `BE-09`, import trực tiếp `gateway/src/app.ts`)
- `docs/voucher-api-contract.md` (tài liệu hợp đồng FE ↔ BE)
- `docs/handover/FINVAULT-VOUCHER-DOT1-handover.md` (báo cáo này)

---

## 3. Danh sách mọi mã lỗi mới & HTTP Status

Đúng **7 mã lỗi chuẩn** được định nghĩa trong `VOUCHER_ERROR_CODES` (`services/payment-service/src/services/voucher.service.ts`):

| Mã lỗi | HTTP Status | Ghi chú |
| --- | --- | --- |
| `VOUCHER_NOT_FOUND` | `404` | Không tìm thấy voucher / `UserVoucher` |
| `VOUCHER_EXPIRED` | `400` | Chưa tới `startAt` hoặc đã quá `endAt` |
| `VOUCHER_OUT_OF_QUOTA` | `409` | Hết tổng lượt sử dụng (`usedCount >= totalQuota`) |
| `VOUCHER_ALREADY_CLAIMED` | `409` | Đã thu thập đủ `perUserLimit` |
| `VOUCHER_MIN_ORDER_NOT_MET` | `400` | Giá trị đơn nhỏ hơn `minOrderAmount` (kèm `missingAmount`) |
| `VOUCHER_NOT_APPLICABLE` | `400` | Loại giao dịch không hợp lệ (bao gồm chặn P2P `WALLET_TRANSFER`), hoặc voucher đang `PAUSED` |
| `VOUCHER_IN_USE` | `409` | Voucher đang bị giữ (`RESERVED`) hoặc đã dùng (`USED`) |

*(Lưu ý: Khi số tiền đầu vào âm, `0`, hoặc có phần thập phân khác `.00`, service tái sử dụng mã lỗi hiện có `400 INVALID_AMOUNT` giống `merchant-payment.service.ts` — không tạo mã lỗi voucher mới ngoài 7 mã chuẩn.)*

---

## 4. Nội dung SQL của migration mới

File: `services/payment-service/prisma/migrations/20261225000000_add_voucher_models/migration.sql`

```sql
-- CreateEnum
CREATE TYPE "VoucherDiscountType" AS ENUM ('FIXED', 'PERCENT');

-- CreateEnum
CREATE TYPE "VoucherStatus" AS ENUM ('ACTIVE', 'PAUSED');

-- CreateEnum
CREATE TYPE "UserVoucherStatus" AS ENUM ('CLAIMED', 'RESERVED', 'USED', 'EXPIRED');

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "discountAmount" DECIMAL(20,2),
ADD COLUMN     "originalAmount" DECIMAL(20,2),
ADD COLUMN     "userVoucherId" UUID,
ADD COLUMN     "voucherCode" VARCHAR(50);

-- CreateTable
CREATE TABLE "Voucher" (
    "id" UUID NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "discountType" "VoucherDiscountType" NOT NULL,
    "discountValue" DECIMAL(20,2) NOT NULL,
    "maxDiscountAmount" DECIMAL(20,2),
    "minOrderAmount" DECIMAL(20,2) NOT NULL DEFAULT 0,
    "applicableTypes" TEXT[],
    "totalQuota" INTEGER NOT NULL,
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "perUserLimit" INTEGER NOT NULL DEFAULT 1,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "status" "VoucherStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Voucher_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserVoucher" (
    "id" UUID NOT NULL,
    "userId" VARCHAR(50) NOT NULL,
    "voucherId" UUID NOT NULL,
    "status" "UserVoucherStatus" NOT NULL DEFAULT 'CLAIMED',
    "paymentId" UUID,
    "claimedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserVoucher_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Voucher_code_key" ON "Voucher"("code");

-- CreateIndex
CREATE INDEX "Voucher_status_startAt_endAt_idx" ON "Voucher"("status", "startAt", "endAt");

-- CreateIndex
CREATE INDEX "UserVoucher_userId_status_idx" ON "UserVoucher"("userId", "status");

-- CreateIndex
CREATE INDEX "UserVoucher_voucherId_userId_idx" ON "UserVoucher"("voucherId", "userId");

-- CreateIndex
CREATE INDEX "UserVoucher_paymentId_idx" ON "UserVoucher"("paymentId");

-- CreateIndex
CREATE INDEX "Payment_userVoucherId_idx" ON "Payment"("userVoucherId");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_userVoucherId_fkey" FOREIGN KEY ("userVoucherId") REFERENCES "UserVoucher"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserVoucher" ADD CONSTRAINT "UserVoucher_voucherId_fkey" FOREIGN KEY ("voucherId") REFERENCES "Voucher"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
```

---

## 5. Bảng kết quả kiểm thử & Output THÔ

| Hạng mục | Nhãn | Kết quả | Ghi chú |
| --- | --- | --- | --- |
| `payment-service`: `npx prisma generate` | `UNIT` | **PASS** | Prisma Client v6.19.3 sinh thành công |
| `payment-service`: `npx prisma migrate deploy` + `voucher-migration.integration.test.ts` trên Postgres 16 riêng (`-p finvault-voucher-test`, đã `down -v`) | `INTEGRATION` | **PASS** | 15/15 migration áp thành công; kiểm tra unique `code`, FK `UserVoucher`/`Payment`, default values và tương thích `Payment` cũ |
| `payment-service`: `npm run build` (`tsc -p tsconfig.json`) | `UNIT` | **PASS** | 0 lỗi TypeScript |
| `payment-service`: `npx tsx --test tests/voucher-service.test.ts` | `UNIT` | **PASS** | 8/8 test đạt |
| `payment-service`: `tests/k06-merchant-payment.test.ts` + `k16-transaction-static-guard.test.ts` + `voucher-service.test.ts` | `UNIT` | **PASS** | 20/20 test đạt (với `INTERNAL_KEY` giả cho unit test) |
| `payment-service`: toàn bộ `npm test` không bật DB `localhost:5432` | `UNIT` / `INTEGRATION` | **77 PASS / 18 FAIL / 3 SKIP** | Toàn bộ 18 test fail là các test cũ `k06`/`k07`/`k13`/`k14`/`k16` cần `INTERNAL_KEY` hoặc PostgreSQL sống ở `localhost:5432`, không liên quan Đợt 1 |
| `gateway`: `npm run test:security` (với `ACCESS_TOKEN_SECRET` giả) | `UNIT` | **PASS** | 41/41 test bảo mật đạt |
| `gateway`: `npx tsx --test tests/voucher-proxy.test.ts` | `INTEGRATION` | **PASS** | 4/4 test đạt trên `gateway/src/app.ts` + 2 mock upstream server thật |
| Quét secret trên `git diff origin/main..HEAD` | `UNIT` | **PASS** | `NO_SECRETS_FOUND` |

### 5.1. Output THÔ — `prisma migrate deploy` & `voucher-migration.integration.test.ts` (`INTEGRATION`)

```text
=== PRISMA MIGRATE DEPLOY ===
Prisma schema loaded from prisma\schema.prisma
Datasource "db": PostgreSQL database "payment_voucher_test", schema "public" at "127.0.0.1:15439"

15 migrations found in prisma/migrations

Applying migration `20260917000000_payment_baseline`
Applying migration `20261008172000_scope_idempotency_key_to_user`
Applying migration `20261028_payment_p2p`
Applying migration `20261029220000_add_destination_user_and_owner_type`
Applying migration `20261029235000_add_used_transaction_token`
Applying migration `20261030101500_add_processing_payment_status`
Applying migration `20261031_payment_outbox_leases`
Applying migration `20261031_reconcile_transaction_tokens`
Applying migration `20261101000000_add_refund_and_payment_type_enums`
Applying migration `20261101000001_add_payment_refund_fields`
Applying migration `20261104120000_cashout_funding`
Applying migration `20261106140000_add_payment_workflow_lease`
Applying migration `20261113090000_topup_idempotency`
Applying migration `20261201_k06_merchant_payment`
Applying migration `20261225000000_add_voucher_models`

All migrations have been successfully applied.
=== INTEGRATION TEST ===
✔ Voucher and UserVoucher schema constraints, defaults, FKs, and legacy Payment compatibility (140.435ms)
ℹ tests 1
ℹ suites 0
ℹ pass 1
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 543.3414
=== CLEANUP DOCKER COMPOSE ===
 Container finvault-voucher-test-postgres-voucher-test-1 Stopping 
 Container finvault-voucher-test-postgres-voucher-test-1 Stopped 
 Container finvault-voucher-test-postgres-voucher-test-1 Removing 
 Container finvault-voucher-test-postgres-voucher-test-1 Removed 
 Network finvault-voucher-test_default Removing 
 Network finvault-voucher-test_default Removed 
```

### 5.2. Output THÔ — `payment-service` build & `voucher-service.test.ts` (`UNIT`)

```text
> transaction-service@1.0.0 build
> tsc -p tsconfig.json

✔ FIXED voucher: normal discount and discount capped at originalAmount (never negative) (1.79ms)
✔ PERCENT voucher: without cap, with maxDiscountAmount cap, and floor rounding for fractional VND (0.4125ms)
✔ Rejects WALLET_TRANSFER (P2P) with 400 VOUCHER_NOT_APPLICABLE even when applicableTypes is empty (0.8309ms)
✔ Allows MERCHANT_QR, PHONE_TOPUP, BILL_PAYMENT when in applicableTypes and rejects otherwise (1.4274ms)
✔ Rejects voucher before startAt or after endAt with 400 VOUCHER_EXPIRED (0.3104ms)
✔ Rejects order below minOrderAmount with 400 VOUCHER_MIN_ORDER_NOT_MET and exact missingAmount (0.2205ms)
✔ Rejects PAUSED voucher with 400 VOUCHER_NOT_APPLICABLE (no extra error code outside the 7 standard codes) (0.2599ms)
✔ Rejects negative, zero, fractional, or invalid order amounts with 400 INVALID_AMOUNT (0.2485ms)
ℹ tests 8
ℹ suites 0
ℹ pass 8
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 259.5609
```

### 5.3. Output THÔ — `payment-service` hồi quy (`k06`, `k16-static-guard`, `voucher-service`) (`UNIT`)

```text
✔ 1. T20: Valid signed QR + APPROVED merchant creates hold targeting MERCHANT wallet from QR (including > MAX_SAFE_INTEGER amount) (10.0982ms)
✔ 2. T20: Rejects client-supplied merchantId/destinationOwnerType on merchantCheckoutSchema AND closes loophole on legacy /checkout & /p2p/checkout (3.1714ms)
✔ 3. T20: Invalid QR (400 INVALID_QR) and inactive merchant (409 MERCHANT_NOT_ACTIVE) never call wallet hold (0.6186ms)
✔ 4. T20: Idempotency replay returns completed payment even when merchant-service is DOWN; different amount with same key returns 422 (0.6643ms)
✔ 5. T20/K16 Confirm: merchant-service 503 returns 503 without consuming jti or releasing hold; merchant REJECTED releases hold & marks FAILED (2.0166ms)
✔ 6. T20/K13 Refund guard: blocks refund for destinationOwnerType === MERCHANT with 409 MERCHANT_REFUND_NOT_SUPPORTED (0.5056ms)
✔ 7. Static audit: new K06 merchant files have no Number()/parseFloat() on money and no console.* token leaks (1.7217ms)
▶ K16-6 / K21: Automated AST Guard & Regression Blocker Suite
  ✔ Quét toàn bộ thư mục payment-service/src: 0 vi phạm trên toàn bộ các khối transaction (152.974ms)
  ✔ Quét mã nguồn thực tế: p2p.service.ts có 9 khối transaction và 0 vi phạm (7.0498ms)
  ✔ Bẫy vi phạm 1: Phát hiện và chặn nếu ai đó gọi this.wallet.createHold trong transaction (0.9761ms)
  ✔ Bẫy vi phạm 2: Phát hiện và chặn nếu ai đó gọi fetch() mạng trong transaction (0.3964ms)
  ✔ Bẫy vi phạm 3: Phát hiện và chặn nếu ai đó dùng setTimeout / sleep giữ lock DB trong transaction (0.4323ms)
✔ K16-6 / K21: Automated AST Guard & Regression Blocker Suite (163.5856ms)
ℹ tests 20
ℹ suites 1
ℹ pass 20
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1053.5223
```

### 5.4. Output THÔ — `gateway` security & `voucher-proxy.test.ts` (`UNIT` / `INTEGRATION`)

```text
=== GATEWAY SECURITY TESTS ===
> api-gateway@1.0.0 test:security
> tsx --test tests/funding-auth.test.ts tests/whitelist.test.ts tests/rateLimiter.test.ts

ℹ tests 41
ℹ suites 0
ℹ pass 41
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 560.8135

=== GATEWAY VOUCHER PROXY TESTS ===
✔ unauthenticated requests to /api/vouchers and /api/admin/vouchers are rejected with 401 (929.3384ms)
✔ USER token calling /api/admin/vouchers is rejected with 403 (8.9758ms)
✔ USER token calling /api/vouchers is proxied to payment-service with x-gateway-token and no x-internal-key (15.339ms)
✔ ADMIN token calling /api/admin/vouchers is proxied to payment-service (NOT admin-service) (16.9121ms)
ℹ tests 4
ℹ suites 0
ℹ pass 4
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1334.0691
```

---

## 6. Đề xuất cần duyệt & Phần chưa làm (Đợt 2–5)

- **Đề xuất cần duyệt:** Không có thay đổi hợp đồng API hay hành vi dòng tiền ngoài danh sách đã duyệt.
- **Phần chưa làm (thuộc Đợt 2–5):**
  - `BE-04`: Controller & routes API user (`/api/vouchers`, `/api/vouchers/claim`, `/api/vouchers/me`, `/api/vouchers/preview`).
  - `BE-05`: Controller & routes API admin (`/api/admin/vouchers/*`).
  - `BE-06`, `BE-07`: Tích hợp áp voucher vào checkout / hold / confirm / cancel / expiry / refund.
  - `BE-08`: Tích hợp voucher vào `utilities-service`.
  - `BE-10`: Seed dữ liệu mẫu & kiểm thử race condition quota / `UserVoucher`.
  - `BE-11`: Tích hợp thông báo `notification-service` (nếu có).

---

## 7. Nội dung mô tả PR dự kiến (`nguyen -> main`)

```markdown
## Tóm tắt — FinVault Voucher Đợt 1 (`BE-01`, `BE-02`, `BE-03`, `BE-09`)

Triển khai nền tảng dữ liệu, logic tính giảm giá/kiểm tra điều kiện voucher và cấu hình proxy trên API Gateway theo thống nhất FE ↔ BE ngày 2026-12-25:

- **BE-01 (`schema.prisma`, `enums.ts`):** Thêm enum (`VoucherDiscountType`, `VoucherStatus`, `UserVoucherStatus`), model `Voucher`, `UserVoucher` và 4 cột nullable (`originalAmount`, `discountAmount`, `voucherCode`, `userVoucherId`) trên `Payment` (tương thích ngược 100% dữ liệu cũ).
- **BE-02 (`20261225000000_add_voucher_models`):** Tạo migration Prisma mới kèm đầy đủ index/FK và kiểm chứng `prisma migrate deploy` + integration test trên PostgreSQL 16 riêng.
- **BE-03 (`voucher.service.ts`):** Cài đặt logic tính giảm giá bằng `BigInt` (làm tròn xuống VND cho `PERCENT`, cắt trần `maxDiscountAmount` và `originalAmount`), kiểm tra điều kiện áp dụng với đúng 7 mã lỗi chuẩn, chặn tuyệt đối P2P (`WALLET_TRANSFER`), hỗ trợ `MERCHANT_QR` và map `PAUSED -> VOUCHER_NOT_APPLICABLE`.
- **BE-09 (`gateway/src/app.ts`):** Proxy `/api/vouchers` và `/api/admin/vouchers` sang `payment-service` (đặt `/api/admin/vouchers` trước `/api/admin`), giữ nguyên phân quyền `requireRole('ADMIN')`.
- **Tài liệu:** Bổ sung `docs/voucher-api-contract.md` và `docs/handover/FINVAULT-VOUCHER-DOT1-handover.md`.

## Kiểm thử
- `payment-service`: `npm run build` (PASS), `voucher-service.test.ts` (8/8 PASS), `voucher-migration.integration.test.ts` trên Postgres 16 riêng (PASS), hồi quy `k06` + `k16-static-guard` (20/20 PASS).
- `gateway`: `npm run test:security` (41/41 PASS), `voucher-proxy.test.ts` (4/4 PASS).
```
