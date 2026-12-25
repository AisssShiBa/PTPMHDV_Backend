# Báo cáo Nghiệm thu E2E — FINVAULT VOUCHER ĐỢT 5 (5/5 Tiêu chí DoD)

- **Ngày nghiệm thu:** 2026-12-25 (`2026-12-25T06:19:05.412Z`)
- **Backend Repo (`PTPMHDV_Backend`):** nhánh `nguyen`, SHA trước Đợt 5 = `6e76439` (base `origin/main` = `0bd1271`)
- **Frontend Repo (`PTPMHDV_Frontend`):** nhánh `nguyen`, SHA = `a256b99` (base `origin/main` = `64edb8b`)
- **Kiến trúc nghiệm thu:** Client HTTP thật -> API Gateway thật (`gateway/src/app.ts`) -> `payment-service` thật + `utilities-service` thật -> PostgreSQL 16 thật + Redis 7 thật (project Docker Compose riêng `-p finvault-voucher-dod-e2e`, đã `down -v` dọn sạch sau khi chạy) + mock nhẹ `wallet-service` (ghi nhận chính xác mọi lệnh `hold`/`capture`/`release` & số tiền) và `merchant-service`.
- **Thay đổi code sản phẩm ở Đợt 5:** **KHÔNG CÓ** (0 bug phát sinh trong quá trình nghiệm thu E2E).

---

## 1. Bảng tổng hợp 5/5 tiêu chí DoD

| Tiêu chí DoD | Nhãn | Kết quả | Chi tiết kiểm chứng qua HTTP thật (API Gateway) |
| --- | --- | --- | --- |
| **DoD-1:** Săn & lưu voucher, chặn quota & `perUserLimit` | `E2E` | **PASS** | `GET /api/vouchers` trả đủ 4 mã seed (`CHAOBAN`, `QR10`, `NAPTHE5K`, `HOADON15K`) kèm `isClaimedByMe`, `remainingQuota`. User A claim `CHAOBAN` -> `201 CLAIMED`; claim lại -> `409 VOUCHER_ALREADY_CLAIMED`. Admin tạo `QUOTA1` (`totalQuota = 1`), User A & User B gọi song song (`Promise.all`) -> đúng 1 `201`, 1 `409 VOUCHER_OUT_OF_QUOTA`. |
| **DoD-2:** Thanh toán Merchant QR & Tiện ích áp voucher — hold/trừ đúng `finalAmount`, chặn P2P | `E2E` | **PASS** | **Merchant QR (`QR10`):** preview `100000` -> giảm `10000`, thực trả `90000`; `POST /api/payments/merchant/checkout` hold đúng `'90000'` trên `wallet-service` (không phải `'100000'`); `POST /api/payments/:id/confirm` với ES256 `X-Transaction-Token` (`90000`) -> `SUCCESS`, `UserVoucher = USED`, `usedCount = 1`. **Utilities Topup (`NAPTHE5K`):** `POST /api/utilities/topup` (`50000`) qua Gateway -> `utilities-service` -> `payment-service` -> hold đúng `'45000'`, lưu `discountAmount = '5000'`, `finalAmount = '45000'`. **Chặn P2P:** preview & checkout `WALLET_TRANSFER` đều trả `VOUCHER_NOT_APPLICABLE`. |
| **DoD-3:** 2 request checkout song song cùng 1 mã -> `409 VOUCHER_IN_USE` | `E2E` | **PASS** | User A gửi 2 request `POST /api/payments/merchant/checkout` song song (`Promise.all`, khác `Idempotency-Key`, cùng `voucherCode: 'CHAOBAN'`) -> đúng 1 nhận `201` (`RESERVED`), 1 nhận `409 VOUCHER_IN_USE`. |
| **DoD-4:** Hủy giao dịch & Hết hạn hold 5 phút -> `UserVoucher` tự về `CLAIMED` | `E2E` | **PASS** | `POST /api/payments/:id/cancel` trên đơn Merchant QR ở DoD-3 -> `CANCELLED`, `wallet-service` nhận `releaseHold`, `GET /api/vouchers/me?status=CLAIMED` xác nhận `CHAOBAN` đã về `CLAIMED`. Tạo đơn mới giữ `CHAOBAN`, lùi `holdExpiresAt` 6 phút và chạy `sweepExpiredPayments` -> `EXPIRED`, `wallet-service` nhận `releaseHold`, `CHAOBAN` tự về `CLAIMED`. |
| **DoD-5:** Admin tạo & tạm dừng `PAUSED` voucher + chặn phân quyền `USER` | `E2E` | **PASS** | `USER` gọi `POST /api/admin/vouchers` qua Gateway -> `403`. `ADMIN` tạo `DODADMIN` (`201`), xem `GET /api/admin/vouchers` thấy thống kê, chuyển `PATCH /api/admin/vouchers/:id/status` -> `PAUSED` (`200`). `USER` gọi `POST /api/vouchers/DODADMIN/claim` sau khi `PAUSED` -> `400 VOUCHER_NOT_APPLICABLE`. |

---

## 2. Output THÔ từ bằng chứng (`docs/evidence/voucher-dod/result.log`)

```text
=================================================================
FINVAULT VOUCHER - DOT 5 E2E ACCEPTANCE RUNNER (5 DoD CRITERIA)
Timestamp   : 2026-12-25T06:19:05.412Z
Backend SHA : 6e76439
Frontend SHA: a256b99
=================================================================
[Setup] Starting isolated PostgreSQL 16 container (-p finvault-voucher-dod-e2e)...
[Setup] Applying Prisma migrations for payment-service and utilities-service...
[Setup] Seeding 4 default vouchers (CHAOBAN, QR10, NAPTHE5K, HOADON15K)...
[Setup] Starting real payment-service, utilities-service, and api-gateway...
[Setup] All 3 real HTTP services are healthy.

[E2E] PASS DoD-1: Discover 4 seeded vouchers, atomic claim, perUserLimit (409), parallel quota=1 race (201 + 409 VOUCHER_OUT_OF_QUOTA)
[E2E] PASS DoD-2: Merchant QR (QR10 hold 90000 + confirm USED), Utilities Topup (NAPTHE5K hold 45000), P2P blocked (VOUCHER_NOT_APPLICABLE)
[E2E] PASS DoD-3: 2 parallel Merchant QR checkouts with same CHAOBAN -> 1 RESERVED (201), 1 rejected (409 VOUCHER_IN_USE)
[E2E] PASS DoD-4: Cancel Merchant QR & 5-minute hold expiry sweep both release wallet hold and return CHAOBAN to CLAIMED
[E2E] PASS DoD-5: USER blocked 403 on /api/admin/vouchers; ADMIN creates/lists/pauses DODADMIN; PAUSED blocks claim with 400 VOUCHER_NOT_APPLICABLE

=================================================================
SUMMARY: 5/5 DoD CRITERIA PASSED [E2E]
=================================================================

[Cleanup] Stopping services, mock servers, and isolated PostgreSQL container...
[Cleanup] Done.
```

---

## 3. Lệnh tự chạy lại nghiệm thu bất cứ lúc nào

Đảm bảo Docker Desktop đang chạy, tại gốc repo `PTPMHDV_Backend`:

```powershell
cd D:\HOCTAP\PTPMHDV\PTPMHDV_Backend
node tests/acceptance/voucher-dod.mjs
```

Runner tự khởi tạo container PostgreSQL 16 + Redis 7 cô lập (`-p finvault-voucher-dod-e2e`), áp migration, seed 4 mã mẫu, chạy đủ 5 kịch bản DoD qua API Gateway thật, và tự dọn sạch toàn bộ container/volume khi kết thúc.
