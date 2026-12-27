# Bằng chứng kiểm thử thực tế — Đồ án PTPMHDV (FinVault)

> **Ngày chạy kiểm thử:** 2026-12-27 (UTC+7)  
> **Môi trường máy chạy:** Windows, Node.js `v24.21.0`, npm `11.19.0`, Docker `29.8.0`  
> **Quy tắc an toàn:** Toàn bộ lệnh kiểm thử Backend chạy trên bản sao cô lập (`git worktree --detach origin/main`) với dự án Docker Compose riêng (`finvault-acceptance-14396b8147f8`) và container PostgreSQL tạm (`finvault-slides-pg-*`), không can thiệp container đang chạy của máy (`sopiskill-*`), không sửa mã nguồn, không đọc hay in bí mật thật. Mọi chuỗi kết nối DB và token trong log đều đã được che (`[REDACTED]`).

---

## 1. Thông tin Git & Phạm vi kiểm thử

| Repo | Nhánh đang checkout | SHA đang checkout | SHA `origin/main` | Ghi chú đồng bộ |
|---|---|---|---|---|
| `PTPMHDV_Backend` | `nguyen` | `eb122b1eb58f5b9a88bff703a9c20e3ed73d514a` | `836a29e2bda8a0c6ce3a30cfeef078c3b70b93c2` | `nguyen` và `origin/main` có xung đột merge (do PR #103 được squash-merge cùng PR #104–#106); đã dùng `git worktree --detach origin/main` ở thư mục tạm để chạy kiểm thử trên đúng `origin/main` theo mục C.1. |
| `PTPMHDV_Frontend` | `nguyen` | `a41f83e6b50bfe7d1d5ad96ad95590a8f77ed8a9` | `a41f83e6b50bfe7d1d5ad96ad95590a8f77ed8a9` | Fast-forward `nguyen` lên `origin/main` (0 xung đột). |

- **Thư mục tài liệu ngoài (`Tổng hợp wallet và payment`):** `NOT_FOUND` trong `Downloads`, `Desktop`, `Documents`, `OneDrive` và thư mục dự án; kiểm chứng hoàn toàn bằng mã nguồn `origin/main` và tài liệu có sẵn trong `docs/`, `TaiLieu/` của repo.
- **Cài đặt phụ thuộc trên worktree Backend:** `npm ci --no-audit --no-fund` thành công (`exit 0`) cho toàn bộ 11 package/service (`packages/finvault-internal-auth`, `packages/finvault-events`, `gateway`, và 8 service trong `services/`), kèm `npx prisma generate` cho 8 service dùng Prisma.

---

## 2. Kiểm tra tĩnh Backend (`typecheck` / `build` / `guard`)

Chạy trên `PTPMHDV_Backend` (`origin/main` `836a29e`) lúc `2026-12-27T10:39:20+07:00` – `10:39:44+07:00`:

| Thành phần | Lệnh | Mã thoát | Tổng kết thô | Thời lượng | Trạng thái |
|---|---|---:|---|---:|---|
| `packages/finvault-internal-auth` | `npm run build` (`tsc`) | `0` | Biên dịch sạch, 0 lỗi | 1.03s | **PASS** |
| `packages/finvault-events` | `npm run build` (`tsc`) | `0` | Biên dịch sạch, 0 lỗi | 1.50s | **PASS** |
| `services/merchant-service` | `npm run typecheck` (`tsc --noEmit`) | `0` | 0 lỗi kiểu | 1.99s | **PASS** |
| `services/merchant-service` | `npm run build` (`tsc`) | `0` | Biên dịch sạch, 0 lỗi | 1.90s | **PASS** |
| `services/notification-service` | `npm run typecheck` (`tsc --noEmit`) | `0` | 0 lỗi kiểu | 1.90s | **PASS** |
| `services/user-service` | `npm run typecheck` (`tsc --noEmit`) | `0` | 0 lỗi kiểu | 2.82s | **PASS** |
| `services/user-service` | `npm run build` (`tsc`) | `0` | Biên dịch sạch, 0 lỗi | 2.50s | **PASS** |
| `services/utilities-service` | `npm run typecheck` (`tsc --noEmit`) | `0` | 0 lỗi kiểu | 1.73s | **PASS** |
| `services/utilities-service` | `npm run build` (`tsc`) | `0` | Biên dịch sạch, 0 lỗi | 2.67s | **PASS** |
| `services/wallet-service` | `npm run build` (`tsc -p tsconfig.json`) | `0` | Biên dịch sạch, 0 lỗi | 2.59s | **PASS** |
| `services/payment-service` | `npm run build` (`tsc -p tsconfig.json`) | `0` | Biên dịch sạch, 0 lỗi | 3.47s | **PASS** |
| `services/payment-service` | `npm run guard:transactions` | `0` | `Đã quét 58 file .ts, phát hiện 38 khối prisma.$transaction. [PASS] 100% SẠCH SẼ` | 0.63s | **PASS** |

> Ghi chú: `gateway`, `auth-service`, `admin-service` không khai báo script `typecheck`/`build`/`lint` trong `package.json`.

---

## 3. Unit / Contract Test các Package dùng chung (Backend)

| Thành phần | Lệnh | Thời điểm | Mã thoát | Dòng tổng kết thô | Thời lượng | Trạng thái |
|---|---|---|---:|---|---:|---|
| `packages/finvault-internal-auth` | `npm test` | 2026-12-27 10:39:44 | `0` | `tests 4 \| pass 4 \| fail 0 \| skipped 0 \| duration_ms 170.973` | 1.56s | **PASS** |
| `packages/finvault-events` | `npm test` | 2026-12-27 10:39:46 | `0` | `tests 18 \| pass 17 \| fail 0 \| skipped 1 \| duration_ms 879.2385` | 2.85s | **PASS** (1 skip: `integration.test.ts` cần broker RabbitMQ live) |

---

## 4. Unit / Contract Test theo từng Service (Backend)

Các service không cần DB chạy trực tiếp với `NODE_ENV=test` và khóa thử nghiệm cô lập; các service cần PostgreSQL chạy trên DB cô lập riêng (đã `prisma migrate deploy`) trong container PostgreSQL tạm thời và xóa ngay sau khi xong.

### 4.1. `gateway`
- **Lệnh:** `npm test` (gồm `npm run test:security`, `tsx test-gateway.ts`, `tsx --test test-k15-gateway-wallet.ts`)
- **Thời điểm:** `2026-12-27T10:42:29+07:00` | **Mã thoát:** `0` | **Thời lượng:** `2.50s`
- **Dòng tổng kết thô:**
  - `test:security`: `tests 41 | pass 41 | fail 0 | skipped 0 | duration_ms 438.8456`
  - `test-gateway.ts`: `tests 6 | pass 6 | fail 0 | skipped 0 | duration_ms 107.1397`
  - `test-k15-gateway-wallet.ts`: `tests 5 | pass 5 | fail 0 | skipped 0 | duration_ms 570.7825`
- **Tổng:** **52 pass / 0 fail / 0 skip** — **PASS**
- **Ghi chú:** File `gateway/tests/voucher-proxy.test.ts` tồn tại nhưng chưa được gắn vào script `npm test` của `gateway/package.json`.

### 4.2. `user-service`
- **Lệnh:** `npm test` (`tsx --test --test-concurrency=1 tests/*.test.ts`)
- **Thời điểm:** `2026-12-27T10:43:15+07:00` | **Mã thoát:** `0` | **Thời lượng:** `6.23s`
- **Dòng tổng kết thô:** `tests 32 | pass 32 | fail 0 | skipped 0 | duration_ms 5714.7801`
- **Trạng thái:** **PASS**

### 4.3. `merchant-service`
- **Lệnh:** `npm test` (`tsx --test --test-concurrency=1 tests/*.test.ts`, cung cấp env thử nghiệm hợp lệ không để `RABBITMQ_URL=""`)
- **Thời điểm:** `2026-12-27T10:50:45+07:00` | **Mã thoát:** `0` | **Thời lượng:** `5.55s`
- **Dòng tổng kết thô:** `tests 38 | pass 38 | fail 0 | skipped 0 | duration_ms 4660.9205`
- **Trạng thái:** **PASS**

### 4.4. `notification-service`
- **Lệnh:** `npm test` (`tsx --test tests/*.test.ts`, DB cô lập `notification_unit_test`)
- **Thời điểm:** `2026-12-27T10:50:00+07:00` | **Mã thoát:** `0` | **Thời lượng:** `3.29s`
- **Dòng tổng kết thô:** `tests 99 | pass 98 | fail 0 | skipped 1 | duration_ms 2708.7204`
- **Trạng thái:** **PASS** (1 skip: `financeEvents.integration.test.ts` cần broker RabbitMQ live)

### 4.5. `admin-service`
- **Lệnh:** `npm test` (`tsx --test tests/*.test.ts`, DB cô lập `admin_unit_test` qua `ADMIN_TEST_DATABASE_URL`)
- **Thời điểm:** `2026-12-27T10:50:04+07:00` | **Mã thoát:** `0` | **Thời lượng:** `2.06s`
- **Dòng tổng kết thô:** `tests 20 | pass 20 | fail 0 | skipped 0 | duration_ms 1407.7263`
- **Trạng thái:** **PASS**

### 4.6. `utilities-service`
- **Lệnh:** `npm test` (`tsx --test --test-concurrency=1 tests/*.test.ts`, DB cô lập `utilities_unit_test` qua `UTILITIES_TEST_DATABASE_URL`)
- **Thời điểm:** `2026-12-27T10:52:52+07:00` | **Mã thoát:** `0` | **Thời lượng:** `6.25s`
- **Dòng tổng kết thô:** `tests 51 | pass 51 | fail 0 | skipped 0 | duration_ms 5758.9108`
- **Trạng thái:** **PASS**

### 4.7. `auth-service`
- **Lệnh:** `npm test` (`tsx --test tests/*.test.ts`)
- **Thời điểm:** `2026-12-27T10:42:32+07:00` | **Mã thoát:** `1` | **Thời lượng:** `5.63s`
- **Dòng tổng kết thô:** `tests 26 | pass 18 | fail 8 | skipped 0 | duration_ms 5068.2382`
- **Trạng thái:** **FAIL (18 pass / 8 fail)**
- **Chi tiết các test FAIL:**
  1. `tests/gateway.test.ts` — `real Gateway forwards both PIN aliases with signed identity and strips spoofed credentials`:
     - Lỗi: `Error: expected 200 "OK", got 503 "Service Unavailable"`
     - Nguyên nhân: `gateway/src/app.ts` áp dụng `rateLimiter` Fail-Closed (503) cho `/api/auth/pin/status` khi Redis chưa ở trạng thái `ready` trong môi trường unit test; bài test không mock `redisClient.status = 'ready'`.
     - Phân loại: **`nghi lỗi mã nguồn`** (bài test tích hợp Gateway nội bộ chưa cập nhật theo cơ chế Fail-Closed của Đ14).
  2. `tests/refreshTokenFamily.test.ts` — `Kịch bản nghiệm thu S1: Refresh Token Family và Phát hiện Tái sử dụng Token` (1 test cha + 6 subtest):
     - Lỗi: Subtest 1 trả `500 !== 200`, các subtest 2–6 kéo theo `401 !== 200`.
     - Nguyên nhân: `refreshTokenFamily.test.ts` mock `prisma.user.findUnique`, nhưng commit `c3a1169` (PR #97 — cho phép đăng nhập bằng SĐT hoặc username) đã đổi `AuthService.signIn` sang gọi `prisma.user.findFirst(...)`, khiến bài test gọi xuống DB thật chưa tồn tại (`auth_test`).
     - Phân loại: **`nghi lỗi mã nguồn`** (mock của unit test lỗi thời sau PR #97).

### 4.8. `wallet-service`
- **Lệnh:** `npm test` (`tsx --test tests/*.test.ts`, DB cô lập `wallet_k07_test` đã migrate)
- **Thời điểm:** `2026-12-27T10:52:58+07:00` | **Mã thoát:** `1` | **Thời lượng:** `11.69s`
- **Dòng tổng kết thô:** `tests 87 | pass 85 | fail 2 | skipped 0 | duration_ms 11180.5483`
- **Trạng thái:** **FAIL (85 pass / 2 fail)** (lưu ý: toàn bộ K07 A1-Wallet 10/10 vòng, A9 & S6, K8 Limit Engine, K13–K15, K17 W1–W4, K18, K20, PROMO W2/W3 đều PASS)
- **Chi tiết các test FAIL:**
  1. `tests/wallet-route-ownership.test.ts` — `wallet router enforces ownership after route parameters are matched`:
     - Lỗi: `Error: Route.post() requires a callback function but got a [object Undefined] at services/wallet-service/src/routes/wallet.routes.ts:37:8`
     - Nguyên nhân: PR #104 (`41141a5`) thêm route `POST /system/promo-settle` và `/system/promo-refund` gọi `walletController.promoSettle`/`promoRefund`, nhưng bản mock `wallet.controller` trong `wallet-route-ownership.test.ts` chưa khai báo hai hàm này.
     - Phân loại: **`nghi lỗi mã nguồn`** (unit test mock lỗi thời sau PR #104).
  2. `tests/k07-regression-a1-a9.test.ts` — `K07 K17 Full Reconciliation & Ledger Invariants: SUM(balance)=0`:
     - Lỗi: `AssertionError: System conservation: SUM(Wallet.balance) must be 0.00 (actual: '46150000.49', expected: '0.00')`
     - Nguyên nhân: Script `npm test` chạy song song tất cả `tests/*.test.ts` trên cùng 1 DB (không có `--test-concurrency=1`), nên các file test khác đồng thời tạo ví thử nghiệm không có bút toán đối ứng `CLEARING_TOPUP` làm lệch phép tính tổng toàn cục của K07.
     - Phân loại: **`môi trường`** (thiếu cô lập chạy tuần tự `--test-concurrency=1` giữa các file test dùng chung DB).

### 4.9. `payment-service`
- **Lệnh 1 (K16 tuần tự):** `npm run test:k16` (`tsx --test --test-concurrency=1 tests/k16-*.test.ts`, DB cô lập `payment_k16_test` + `wallet_k16_test`)
  - **Thời điểm:** `2026-12-27T10:53:09+07:00` | **Mã thoát:** `0` | **Thời lượng:** `16.64s`
  - **Dòng tổng kết thô:** `tests 35 | pass 35 | fail 0 | skipped 0 | duration_ms 16135.1562`
  - **Trạng thái:** **PASS** (100% K16 crash boundary 1–4, slow-wallet, static AST guard, dynamic transaction guard)
- **Lệnh 2 (Toàn bộ suite):** `npm test` (`tsx --test tests/*.test.ts`, DB cô lập `payment_k07_test` + `wallet_k07_test` + `VOUCHER_TEST_DATABASE_URL` + `VOUCHER_MIGRATION_TEST_DATABASE_URL`)
  - **Thời điểm:** `2026-12-27T10:53:26+07:00` | **Mã thoát:** `1` | **Thời lượng:** `13.07s`
  - **Dòng tổng kết thô:** `tests 154 | pass 146 | fail 6 | skipped 2 | duration_ms 12568.7799`
  - **Trạng thái:** **FAIL (146 pass / 6 fail / 2 skip)** (2 skip: `outbox-claim.integration.test.ts` và bài test manual topup cần `TOPUP_TEST_ACCEPTANCE_RUN_FILE`)
- **Chi tiết 6 test FAIL trong `npm test`:**
  1. `tests/voucher-lifecycle.integration.test.ts` — `BE-06/BE-07: zero-amount checkout (voucher covers 100%) skips createHold & captureHold and consumes voucher`:
     - Lỗi: `TypeError: this.walletClient.settlePromoOnly is not a function at PaymentService.confirm (services/payment-service/src/services/payment.service.ts:519:33)` → trả `DomainException` 503.
     - Nguyên nhân: PR #104 đổi luồng đơn giảm 100% (`finalAmount = 0`) sang hạch toán bù từ ví `PROMO` qua `walletClient.settlePromoOnly()`, nhưng mock `walletClient` trong bài test Đợt 2 chưa bổ sung phương thức `settlePromoOnly`.
     - Phân loại: **`nghi lỗi mã nguồn`** (integration test mock lỗi thời sau PR #104).
  2. `tests/k07-regression-a2-a4-refund.test.ts` (4 test: `K07 A1-P2P`, `K07 A1-P2P Multi-Process`, `K07 A2 & A4`, `K07 Refund Saga`):
     - Lỗi: `TypeError: fetch failed — ECONNREFUSED 127.0.0.1:3104`
     - Nguyên nhân: Bộ K07 yêu cầu khởi chạy trước 1 tiến trình `wallet-service` riêng lắng nghe trên `WALLET_SERVICE_URL` (`127.0.0.1:3104`) ngoài phạm vi `npm test`.
     - Phân loại: **`môi trường`**.
  3. `tests/k13-e2e-saga.test.ts` — `K13-11: Luồng E2E thành công P2P và non-P2P, bảo toàn số dư toàn hệ thống`:
     - Lỗi: `AssertionError: Tổng số dư toàn hệ thống trước và sau hoàn tiền phải bằng nhau (460000 !== 0)`
     - Nguyên nhân: `npm test` chạy song song nhiều file test trên cùng `wallet_k07_test` (không có `--test-concurrency=1`), gây nhiễu phép đo tổng số dư toàn hệ thống.
     - Phân loại: **`môi trường`** (xung đột chạy song song giữa các file test).

---

## 5. Khung Acceptance & Nghiệm thu End-to-End (Backend — K20 Runner)

Đã dựng cụm Docker Compose cô lập hoàn toàn bằng chính `tests/acceptance/week2/runtime.mjs` (`COMPOSE_PROJECT_NAME=finvault-acceptance-14396b8147f8`, cổng ngẫu nhiên `127.0.0.1:59772` cho Gateway, `127.0.0.1:59773` cho Postgres). Toàn bộ **16/16 container** khởi động và `healthy` (`docker compose up -d --build --wait`, 197.89s), `hostReady` PASS, sau khi chạy xong đã dọn sạch hoàn toàn đúng project bằng `docker compose down -v --remove-orphans` (`exit 0`).

| Mục | Lệnh | Thời điểm | Mã thoát | Dòng tổng kết thô | Thời lượng | Trạng thái |
|---|---|---|---:|---|---:|---|
| Framework (không có manifest) | `npm run test:framework` | 2026-12-27 10:39:49 | `1` | `tests 1 \| pass 0 \| fail 1` (`ERR_ASSERTION`: yêu cầu `LIVE_ACCEPTANCE_RUN_FILE`) | 0.45s | **FAIL (`môi trường`)** |
| Framework (trên cụm cô lập) | `npm run test:framework` (kèm `LIVE_ACCEPTANCE_RUN_FILE`) | 2026-12-27 10:50:43 | `1` | `tests 4 \| pass 1 \| fail 3 \| skipped 0 \| duration_ms 5098.275` | 5.52s | **FAIL (`nghi lỗi mã nguồn`)** |
| Acceptance mặc định | `npm run acceptance` (target mặc định `test-framework`) | 2026-12-27 10:50:48 | `1` | `tests 4 \| pass 1 \| fail 3 \| skipped 0 \| duration_ms 4535.4072` | 5.06s | **FAIL (`nghi lỗi mã nguồn`)** |
| Acceptance E2E đầy đủ | `npm run acceptance -- all` (`A2`, `A9`, `A1`, `A8`, `ROLLBACK_K12`) | 2026-12-27 10:50:53 | `1` | `A2: FAIL, A9: FAIL, A1: FAIL, A8: FAIL, ROLLBACK_K12: FAIL` (0/5 pass) | 12.55s | **FAIL (`nghi lỗi mã nguồn`)** |

- **Chi tiết lỗi gốc chung cho toàn bộ K20 (trừ `Test 3: verifyDeltaConservation` PASS):**
  - Thông báo lỗi: `Error: resetToSeed failed conservation: Tổng số dư hệ thống khác 0: -1650000 VND (User: 0, System: -1650000)` (và ở `ROLLBACK_K12`: `AssertionError: Source fixture must conserve system balance, actual '-1650000.00'`).
  - **Nguyên nhân thực tế trong code:** Commit `c3a1169` (PR #97: `feat(auth,user): require phone and gmail on signup and allow phone or username login`) bổ sung ràng buộc bắt buộc `phone` và địa chỉ `@gmail.com` cho `POST /api/auth/signup`. Tuy nhiên `tests/acceptance/k20/k20-shared.mjs` (dòng 339–349) vẫn gọi `/api/auth/signup` với email `@demo.vn` và không truyền `phone`, khiến việc tạo 5 tài khoản seed bị từ chối 400 (`userId = ''`), toàn bộ số dư User không được gán đúng trong khi `CLEARING_TOPUP` bị ghi `-1.650.000 VND`.
  - **Phân loại:** **`nghi lỗi mã nguồn`** (harness kiểm thử K20 chưa đồng bộ sau thay đổi validation đăng ký ở PR #97).

---

## 6. Kiểm thử Frontend (`PTPMHDV_Frontend` — `origin/main` `a41f83e`)

Chạy lúc `2026-12-27T10:36:42+07:00` – `10:38:32+07:00`:

| Mục | Lệnh | Mã thoát | Dòng tổng kết thô | Thời lượng | Trạng thái |
|---|---|---:|---|---:|---|
| Pipeline tổng hợp | `npm run check` (`lint && check:pages && typecheck && test && build`) | `1` | Dừng tại `eslint .`: `✖ 24 problems (8 errors, 16 warnings)` | 29.59s | **FAIL (`nghi lỗi mã nguồn`)** |
| Chạy lẻ: `check:pages` | `npm run check:pages` | `0` | `Đã quét 24 file; lỗi import: 0; cảnh báo cần rà soát: 0.` | 0.80s | **PASS** |
| Chạy lẻ: `typecheck` | `npm run typecheck` (`tsc -b --noEmit`) | `0` | 0 lỗi TypeScript | 12.07s | **PASS** |
| Chạy lẻ: `test` (Node tests) | `npm run test` (`tests/*.test.ts`) | `1` | `tests 115 \| pass 113 \| fail 2 \| skipped 0 \| duration_ms 2691.3477` | 3.55s | **FAIL (`nghi lỗi mã nguồn`)** |
| Chạy lẻ: `build` | `npm run build` (`tsc -b && vite build`) | `0` | `✓ built in 1.90s` | 13.90s | **PASS** |
| Unit/UI tests (Vitest) | `npm run test:unit` (`vitest run`) | `0` | `Test Files 36 passed (36) \| Tests 289 passed (289) \| Duration 32.39s` | 34.30s | **PASS** |
| Hợp đồng OpenAPI | `npm run contract:lint` (Redocly) | `0` | `packages/api-contract/openapi.yaml: validated in 150ms — valid, 203 warnings` | 1.88s | **PASS** |

- **Chi tiết các mục FAIL của Frontend:**
  1. `npm run lint` (8 errors trong `apps/mobile/`, 0 error ở Web `src/`):
     - `apps/mobile/metro.config.js`: 2 lỗi `@typescript-eslint/no-require-imports`.
     - `apps/mobile/src/app/MobileNavigator.tsx:22`: 1 lỗi unused var `Button`.
     - `apps/mobile/src/features/admin/AdminScreen.tsx:62,89`: 2 lỗi `react-hooks/set-state-in-effect`.
     - `apps/mobile/src/features/merchant/MerchantScreen.tsx:69`: 1 lỗi `react-hooks/set-state-in-effect`.
     - `apps/mobile/src/features/utilities/UtilitiesScreen.tsx:142,336`: 1 lỗi unused var `billExample`, 1 lỗi `react-hooks/exhaustive-deps` thiếu `ownerId`.
     - Phân loại: **`nghi lỗi mã nguồn`**.
  2. `npm run test` — 2 test FAIL trong `tests/contracts.test.ts`:
     - `profile accepts nullable initial values and only updates changed allowed fields`: kỳ vọng `fullName: 'Nguyen Van A'`, thực tế nhận `'NGUYEN VAN A'` (do `src/features/user/schemas/user.schema.ts` chuẩn hóa in hoa không dấu sau PR #98 `b35a45c`).
     - `profile backend length limits and no-change payload`: kỳ vọng `address: 'x'.repeat(501)` bị từ chối (`false`), thực tế `true` vì `createProfileSchema` đã bỏ trường `address` (chỉ giữ `fullName`, `phone`).
     - Phân loại: **`nghi lỗi mã nguồn`** (unit test hợp đồng cũ chưa cập nhật sau thay đổi schema hồ sơ).

---

## 7. Số liệu tải (k6) và Nghiệm thu lịch sử có sẵn (chưa chạy lại)

Theo mục C.3, không chạy lại load test k6 mà trích nguyên văn số liệu đã ghi nhận trong tài liệu repo kèm ngày đo:

1. **Đo tải k6 (`Đ23`) — số liệu có sẵn, chưa đo lại:**
   - **Nguồn:** `tests/acceptance/README.md` (cập nhật `24/11/2026`, project `finvault-acceptance-e5b7b35cfdd2`) và `TaiLieu/FinVault_Tai_Lieu_Ky_Thuat_v2.docx` (trang 2, `24/11/2026`).
   - **Cấu hình:** 50 VU trong 5 phút (nhịp 120 giây/lượt, lệch pha 2 giây để giữ nguyên quota IP 120 req/phút, không tắt rate limiter), 390 HTTP requests, **130 giao dịch thành công**, tỷ lệ lỗi **0%**, **0** mã 429; tổng số dư hệ thống giữ nguyên, người nhận tăng đúng `130.000,00 VND`.
   - **Độ trễ p95:**
     - `POST checkout`: **69,35 ms** (130 mẫu, lỗi 0%)
     - `POST confirm`: **97,58 ms** (130 mẫu, lỗi 0%)
   - **Lưu ý trung thực:** Đây là phép đo trên cụm local theo nhịp giãn cách để tuân thủ rate limit, không phải thông lượng cực đại (max throughput) của production.
2. **Nghiệm thu Backend Tuần 3 — số liệu có sẵn, chưa đo lại:**
   - **Nguồn:** `docs/week3-final-acceptance.md` (ngày `06/11/2026`, commit `c7ab3f5`).
   - **Kết quả:** **PASS=63, FAIL=0, BLOCKED=5, NOT_RUN=2, MANUAL_PENDING=2** trên 4 cụm Compose cô lập (H11 VNPAY IPN/recovery 17 PASS, H12 Cash-out 21 PASS, H13 Merchant/Outlet/API key/QR 13 PASS, H14 KYC reject/TTL 12 PASS). Lưu ý: trên `origin/main` hiện tại, 3 hạng mục từng BLOCKED ở mốc 06/11 (thu hẹp whitelist `/api/funding/*`, consumer `funding.cashout_*`, schema+binding `user.kyc_reviewed`) đã được triển khai trong code.
3. **Review K22 tách biên DB/HTTP của K16 — số liệu có sẵn:**
   - **Nguồn:** `docs/k22-review-report.md` (ngày `16/11/2026`, commit `cd4f6bf`).
   - **Kết quả:** Thời gian giữ DB transaction giảm từ `> 2.000 ms` xuống **8 ms – 23 ms** (`< 50 ms`) khi mock ví trễ 2 giây; đã chạy lại `npm run test:k16` ngày `27/12/2026` đạt **35/35 PASS** (log cho thấy DB transaction `15 ms, 8 ms` cho `completeHold` và `15 ms, 12 ms, 15 ms` cho `resume` khi mock ví trễ 2 giây).

---

## 8. Rủi ro cần nói thật khi hỏi đáp (từ test FAIL và NOT_RUN)

1. **Harness nghiệm thu K20 (`tests/acceptance/k20/k20-shared.mjs`) chưa đồng bộ với PR #97:** Sau khi bắt buộc `phone` + `@gmail.com` lúc đăng ký, toàn bộ kịch bản tự động `test:framework` và `npm run acceptance -- all` (A1, A2, A8, A9, ROLLBACK_K12) đều FAIL ở bước `resetToSeed`. Đây là lỗi đồng bộ test harness, không phải lỗi bảo toàn tiền của lõi ví/payment (các test đơn vị lõi như K8, K16 35/35, K07 A1-Wallet 10/10 vòng vẫn PASS).
2. **3 bộ test mock lỗi thời sau các PR cuối (PR #97, PR #104, PR #98):**
   - `auth-service/tests/refreshTokenFamily.test.ts` (mock `findUnique` thay vì `findFirst` sau PR #97) và `auth-service/tests/gateway.test.ts` (thiếu mock Redis ready cho Fail-Closed).
   - `wallet-service/tests/wallet-route-ownership.test.ts` (mock thiếu `promoSettle`/`promoRefund` sau PR #104).
   - `payment-service/tests/voucher-lifecycle.integration.test.ts` (`BE-06/BE-07` đơn 0đ thiếu mock `settlePromoOnly` sau PR #104).
   - `PTPMHDV_Frontend/tests/contracts.test.ts` (2 test hồ sơ chưa cập nhật chuẩn hóa `fullName` in hoa không dấu và bỏ trường `address`).
3. **8 lỗi ESLint ở `apps/mobile/` làm đỏ `npm run check` của Frontend:** Web (`src/`) không có lỗi ESLint (chỉ 16 warning) và `typecheck`/`build`/`check:pages`/`vitest 289/289` đều PASS, nhưng pipeline `npm run check` dừng ngay ở bước `eslint .` do 8 lỗi trong thư mục `apps/mobile/`.
4. **Hạng mục `NOT_RUN` / chưa nghiệm thu thật:** VNPAY Sandbox thật (`REAL-VNPAY-SANDBOX`, `H20`) và payOS production chưa chạy với URL callback công khai (toàn bộ nạp/rút kiểm thử đều dùng IPN/payout tổng hợp hoặc mock có chữ ký); các bài test tích hợp cần RabbitMQ live bị `skip` trong unit suite (`finvault-events`: 1 skip, `notification-service`: 1 skip); chưa chạy lại load test k6 trên revision `836a29e`.

---

## 9. Bảng tổng hợp bằng chứng kiểm thử (Nguồn truy vết cho Slide)

| Thành phần | Lệnh thực thi | Kết quả (Pass / Fail / Skip) | Trạng thái | Nguồn / Mục đối chiếu |
|---|---|---:|---|---|
| Backend static checks (10 mục `typecheck`/`build` + 2 package) | `npm run typecheck` / `npm run build` | 11 / 0 / 0 | **PASS** | Mục 2 (`test-results.md`) |
| Payment AST Transaction Guard | `npm run guard:transactions` | 58 file, 38 `$transaction`, 0 vi phạm | **PASS** | Mục 2 (`test-results.md`) |
| `finvault-internal-auth` | `npm test` | 4 / 0 / 0 | **PASS** | Mục 3 (`test-results.md`) |
| `finvault-events` | `npm test` | 17 / 0 / 1 | **PASS** | Mục 3 (`test-results.md`) |
| `gateway` (security + gateway + k15) | `npm test` | 52 / 0 / 0 | **PASS** | Mục 4.1 (`test-results.md`) |
| `user-service` | `npm test` | 32 / 0 / 0 | **PASS** | Mục 4.2 (`test-results.md`) |
| `merchant-service` | `npm test` | 38 / 0 / 0 | **PASS** | Mục 4.3 (`test-results.md`) |
| `notification-service` | `npm test` | 98 / 0 / 1 | **PASS** | Mục 4.4 (`test-results.md`) |
| `admin-service` (PostgreSQL cô lập) | `npm test` | 20 / 0 / 0 | **PASS** | Mục 4.5 (`test-results.md`) |
| `utilities-service` (PostgreSQL cô lập) | `npm test` | 51 / 0 / 0 | **PASS** | Mục 4.6 (`test-results.md`) |
| `auth-service` | `npm test` | 18 / 8 / 0 | **FAIL** (`nghi lỗi mã nguồn`: mock cũ) | Mục 4.7 (`test-results.md`) |
| `wallet-service` (PostgreSQL `wallet_k07_test`) | `npm test` | 85 / 2 / 0 | **FAIL** (1 mock PR #104, 1 song song DB) | Mục 4.8 (`test-results.md`) |
| `payment-service` (K16 tuần tự) | `npm run test:k16` | 35 / 0 / 0 | **PASS** | Mục 4.9 (`test-results.md`) |
| `payment-service` (toàn bộ suite + voucher DB) | `npm test` | 146 / 6 / 2 | **FAIL** (1 mock PR #104, 5 môi trường/song song) | Mục 4.9 (`test-results.md`) |
| Backend K20 Framework & Acceptance E2E (`finvault-acceptance-14396b8147f8`) | `npm run test:framework` & `npm run acceptance -- all` | Framework 1/3/0; All 0/5/0 | **FAIL** (`nghi lỗi mã nguồn`: harness K20 chưa cập nhật PR #97) | Mục 5 (`test-results.md`) |
| Frontend `npm run check` | `npm run check` | Dừng tại lint (8 errors Mobile, 16 warnings) | **FAIL** (`nghi lỗi mã nguồn`) | Mục 6 (`test-results.md`) |
| Frontend `check:pages` / `typecheck` / `build` | Chạy lẻ từng script | 24 trang sạch / 0 lỗi TS / build 1.90s | **PASS** | Mục 6 (`test-results.md`) |
| Frontend Node tests (`tests/*.test.ts`) | `npm run test` | 113 / 2 / 0 | **FAIL** (`nghi lỗi mã nguồn`: 2 test profile cũ) | Mục 6 (`test-results.md`) |
| Frontend Vitest (`src/test/*`, `src/**/*.test.*`) | `npm run test:unit` | 289 / 0 / 0 (36/36 file) | **PASS** | Mục 6 (`test-results.md`) |
| Frontend OpenAPI Contract Lint | `npm run contract:lint` | Valid (0 error, 203 warnings) | **PASS** | Mục 6 (`test-results.md`) |
| Load test k6 (`Đ23`) — số liệu cũ, chưa đo lại | `node tests/acceptance/week4/load.mjs` | 50 VU / 5 phút, 130/130 GD (0% lỗi), p95 checkout 69,35 ms, confirm 97,58 ms | **PASS (24/11/2026)** | `tests/acceptance/README.md` |
| Nghiệm thu Tuần 3 (H11–H14) — số liệu cũ | `tests/acceptance/` | 63 PASS, 0 FAIL, 5 BLOCKED, 2 NOT_RUN, 2 MANUAL_PENDING | **Lịch sử (06/11/2026)** | `docs/week3-final-acceptance.md` |
