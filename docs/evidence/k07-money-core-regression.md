# K07 — Báo Cáo Regression Lõi Tiền & Bằng Chứng DB/Ledger (`wallet-service` & `payment-service`)

- **Owner:** Khoa | **Reviewer:** Đạt | **Contracts:** `C07`, `C12` | **Tests:** `T14`, `T15`, `T16`
- **Nhánh / Commit nền:** `feature/wallet-payment` (`c9ff2f3`)
- **2 DB thử riêng đã dùng (`connection_limit=30`):** `wallet_service_k07_test`, `payment_service_k07_test` (đã **DROP sạch** sau khi chụp bằng chứng; 2 DB dev chính `wallet_service` & `payment_service` không bị tác động).
- **Lỗi tái hiện trong mã nguồn lõi tiền:** **0 lỗi tái hiện** (không sửa mã nguồn `src/**`, không bỏ bất kỳ khóa/trigger/constraint nào).

---

## 1. Kết quả Baseline (trước khi thêm test K07)

| Service | Lệnh | Kết quả | Ghi chú |
|---|---|---|---|
| `wallet-service` | `npm test` + `tsc --noEmit` | **97/97 PASS**, 0 lỗi TS | Bao gồm K13, K14 (3 sweeper), K15, K17, K18, K20, `limit-engine`, `timezone` |
| `payment-service` | `npm run guard:transactions` | **PASS (0 vi phạm / 31 khối `prisma.$transaction`)** | 48 file `.ts` sạch 100% |
| `payment-service` | `tsc --noEmit` | **PASS (0 lỗi TS)** | — |
| `payment-service` | `npm test` (mặc định song song) | Có 6 fail sẵn ở `finvault.publisher.test.ts` (refund envelope cũ) và nhiễu `deleteMany()` khi chạy song song nhiều file DB | Khi chạy tuần tự `--test-concurrency=1` trên `payment_service_k07_test`, toàn bộ suite K06/K07/K13 workers/K14 đều PASS |

---

## 2. Kết quả K07 Đầy Đủ (2 service chạy thật — `wallet-service` trên cổng `3104`)

| Hạng mục | Kịch bản kiểm chứng | Kết quả |
|---|---|---|
| **A1-Wallet (10/10 vòng)** | Ví A `100.000` (từ `CLEARING_TOPUP`), 20 hold song song × `60.000` → đúng **1/20** thành công, **19/20** `INSUFFICIENT_FUNDS`, ví A = `40.000.00`, ví B = `60.000.00` | **PASS (10/10 vòng)** |
| **A1-P2P (10/10 vòng + Đa tiến trình)** | 20 luồng `P2pService.checkout + confirm` song song × `60.000` trên ví `100.000` gọi `wallet-service:3104` thật + biến thể **10 OS worker processes** (`child_process.fork`) → đúng **1 `SUCCESS`**, ví A = `40.000.00`, `heldBalance = 0`, ví B = `60.000.00` | **PASS (10/10 vòng + MP)** |
| **A2 (Idempotency P2P)** | Replay cùng `Idempotency-Key` + payload → `replayed: true`, cùng `payment.id`; khác số tiền → `422 IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD` | **PASS** |
| **A4 (Token Binding & Single-Use `jti`)** | Sai `paymentId` / `amount` → `403` không tiêu thụ `jti`; 2 `confirm` song song cùng `jti` → đúng **1** thành công, ví trừ đúng 1 lần | **PASS** |
| **A9 + S6 (10/10 vòng + GMT+7)** | Ví `2.000.000` (Tier 0: `perTxn=200.000`, `perDay=500.000`): vượt `perTxn` → `422`; tuần tự `K = floor(500.000/200.000) = 2` thành công, lệnh 3 → `422 PER_DAY`; S6 10 lệnh song song × `100.000` (`K = 5`) → **10/10 vòng** đúng 5 thành công / 5 `422`, `spentDay = 500.000.00`, 0 side effect; ranh giới GMT+7 (`16:59:59Z` → `01/12`, `17:00:00Z` → `02/12`) | **PASS (10/10 vòng)** |
| **K14 (Hold hết hạn đồng thời)** | `k14-concurrency.test.ts` (3 sweeper) + `k14-payment-expiry.test.ts` (4/4 ca, idempotent outbox) | **PASS** |
| **Refund Saga K13 + K06** | `k13-refund-worker-success`, `k13-refund-worker-retry`, `k13-refund-worker-failure` (`INSUFFICIENT_FUNDS` → `REFUND_FAILED`), kill-worker gọi lại `refundCapture` cùng `referenceId` trên `wallet-service:3104` thật → hoàn đúng 1 lần (`300.000` / `0`), chặn `MERCHANT` refund (`409 MERCHANT_REFUND_NOT_SUPPORTED`) | **PASS** |
| **Đối soát K17 (FULL)** | `ReconciliationService.runReconciliation('FULL')` | **PASS (`isBalanced = true`, `Anomalies found: 0`)** |
| **K16/K21 AST Guard** | `npm run guard:transactions` | **PASS (0 vi phạm / 31 khối)** |

---

## 3. Bằng chứng SQL / Ledger gốc (trích từ 2 DB `_k07_test`)

### `wallet_service_k07_test`
```text
 sum_balance | wallet_count 
-------------+--------------
        0.00 |          105
(1 row)

 direction | total_amount | entry_count 
-----------+--------------+-------------
 DEBIT     |  30510000.00 |          93
 CREDIT    |  30510000.00 |          93
(2 rows)

  status  | count 
----------+-------
 CAPTURED |    40
 RELEASED |     1
 EXPIRED  |    50
 REFUNDED |     1
(4 rows)
```

### `payment_service_k07_test`
```text
  status   | count 
-----------+-------
 PENDING   |     4
 SUCCESS   |    27
 FAILED    |   426
 REFUNDING |     3
(4 rows)

 used_jti_count 
----------------
             30
(1 row)
```

### Constraints lõi tiền xác nhận nguyên vẹn trên `wallet_service_k07_test`
- `Wallet_heldBalance_nonnegative` (`c`, `"Wallet"`)
- `Wallet_owner_matches_userId` (`c`, `"Wallet"`)
- `wallet_balance_check` (`c`, `"Wallet"`)
- `wallet_held_balance_check` (`c`, `"Wallet"`)
- `wallet_held_positive_check` (`c`, `"Wallet"`)
- `LedgerEntry_amount_positive` (`c`, `"LedgerEntry"`)
- `WalletHold_amount_positive` (`c`, `"WalletHold"`)
- `AnomalyAdjustment_anomalyId_key`, `AnomalyAdjustment_referenceId_key` (`u`, `"AnomalyAdjustment"`)

---

## 4. File đã tạo trong K07
- `services/wallet-service/tests/k07-regression-a1-a9.test.ts`
- `services/payment-service/tests/k07-regression-a2-a4-refund.test.ts`
- `services/payment-service/tests/k07-p2p-worker.ts`
- `docs/evidence/k07-money-core-regression.md`
