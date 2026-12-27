# Nội dung Slide Thuyết trình Đồ án Môn PTPMHDV — FinVault

> **Lưu ý phạm vi:** FinVault là **đồ án học tập mô phỏng ví điện tử** theo kiến trúc Microservices / SOA, không phải dịch vụ tài chính được cấp phép vận hành thật. Mọi số liệu kiểm thử trong tài liệu này đều được truy vết trực tiếp về [`docs/presentation/test-results.md`](test-results.md) hoặc tài liệu có sẵn trong repo kèm ngày ghi nhận.

---

## 0. Giả định, Tham số, Revision & Phân công

### 0.1. Tham số đã sử dụng (dùng mặc định cho các ô trống)

| Tham số | Giá trị đã dùng | Ghi chú / Giả định |
|---|---|---|
| Thư mục tài liệu giải nén "Tổng hợp wallet và payment" | `NOT_FOUND` | Đã tìm trong `Downloads`, `Desktop`, `Documents`, `OneDrive` và thư mục dự án nhưng không có; chỉ dùng mã nguồn `origin/main` và `docs/`, `TaiLieu/` của hai repo. |
| Repo Backend | `PTPMHDV_Backend` (`origin/main`: `836a29e2bda8a0c6ce3a30cfeef078c3b70b93c2`) | Nhánh đang checkout: `nguyen` (`eb122b1eb58f5b9a88bff703a9c20e3ed73d514a` trước commit tài liệu; dùng `git worktree` cô lập trên `origin/main` do xung đột merge từ squash-merge PR #103–#106). |
| Repo Frontend | `PTPMHDV_Frontend` (`origin/main`: `a41f83e6b50bfe7d1d5ad96ad95590a8f77ed8a9`) | Nhánh đang checkout: `nguyen` (fast-forward khớp `origin/main`). |
| Ngày chạy kiểm thử thực tế | `2026-12-27` (UTC+7) | Chi tiết tại `docs/presentation/test-results.md`. |
| Tổng thời lượng thuyết trình | **20 phút** (mặc định) | Mở đầu 2 phút, 4 thành viên × 4 phút = 16 phút, tổng kết/chất lượng/demo 2 phút; Q&A tính riêng. |
| Tiêu chí chấm của giảng viên | Không cung cấp riêng | Bám sát toàn bộ khái niệm cốt lõi môn PTPMHDV / SOA theo mục D. |
| Demo trực tiếp | Có kịch bản (Mục 4), `NOT_RUN` trên `836a29e` | Kịch bản bám đúng code và có phương án dự phòng; không bịa kết quả chạy thử. |

### 0.2. Bảng phân công thành viên & Suy luận sở hữu service

| Thành viên | Service / Thành phần phụ trách | Nguồn phân công | Trạng thái |
|---|---|---|---|
| **Đạt** | `gateway`, bảo mật Zero-Trust, `auth-service` (JWT, QR Login, PIN, Token Family), hạ tầng Docker/PostgreSQL/Redis/RabbitMQ, thư viện `finvault-internal-auth` | `README.md`, `git shortlog` (`gateway` 17, `auth-service` 17) | Xác nhận từ README |
| **Khoa** | `wallet-service` (sổ cái kép, hold/capture, hạn mức KYC, ví `PROMO`, đối soát W1–W4), `payment-service` (P2P, Merchant QR checkout, Refund Saga, Voucher) | `README.md`, `git shortlog` (`wallet-service` 68, `payment-service` 67) | Xác nhận từ README |
| **Hữu** | `user-service` (hồ sơ, KYC hai mặt, MinIO), `merchant-service` (cửa hàng, outlet, QR HMAC, API key), module `funding` trong `payment-service` (VNPAY, payOS, Cash-out) | `README.md`, `TaiLieu/FinVault_Tai_Lieu_Ky_Thuat_v2.docx`, `git shortlog` (`user-service` 11, `merchant-service` 15) | Xác nhận từ README & docs |
| **Nguyên** | `notification-service` (RabbitMQ consumer, Inbox, Socket.IO, thiết bị), `packages/finvault-events`, Frontend Web & Mobile | `README.md`, `git shortlog` (`notification-service` 30, `finvault-events` 4, Frontend 57) | Xác nhận từ README |
| **`utilities-service`** *(suy luận)* | Gán tạm cho **Nguyên** trong bài thuyết trình | **Suy luận:** `TaiLieu/FinVault_Tai_Lieu_Ky_Thuat_v2.docx` (trang 9) ghi Nguyên; `git shortlog`: `zero_3203` (3 commit PR #103/#105/#106), `Dat Tran` (2), `zunTd`/Nguyên (2 commit khởi tạo N12), `2k3hocviec`/Khoa (1). | **`[CẦN XÁC NHẬN]`** |
| **`admin-service`** *(suy luận)* | Chia trình bày: nền tảng/audit nhắc ở phần **Đạt**, KYC/Merchant review nhắc ở **Hữu**, đối soát ví W4/N13 trình bày ở **Nguyên** | **Suy luận:** `TaiLieu/FinVault_Tai_Lieu_Ky_Thuat_v2.docx` (trang 9) ghi Nguyên, nhưng `git shortlog` cho thấy `Dat Tran` đóng góp chính (8 commit), `HuuNguyen`/`XuanHuu2906` (5), `zunTd`/Nguyên (1 commit N13 đối soát), `2k3hocviec` (1). | **`[CẦN XÁC NHẬN]`** |

---

## 1. Thông điệp chính (3 câu)

1. **FinVault giải quyết bài toán cốt lõi của ví điện tử theo hướng dịch vụ (SOA):** đảm bảo dòng tiền không âm, không trừ kép và không thất thoát dù dịch vụ con hay mạng gặp sự cố giữa chừng.
2. **Hệ thống tách rạch ròi 8 microservice độc lập dữ liệu sau một API Gateway Zero-Trust:** dùng REST đồng bộ cho bước cần phản hồi tức thì và RabbitMQ kèm Transactional Outbox/Inbox cho đồng bộ trạng thái bất đồng bộ.
3. **Mọi thiết kế đều được kiểm chứng bằng kiểm thử tự động trên hạ tầng thật:** đồng thời nhóm công khai thẳng thắn các bài test đang hỏng do lệch mock/harness sau các PR cuối và ranh giới giữa phần thật với phần mô phỏng.

---

## 2. Mục lục Slide (Tổng thời lượng: 20,0 phút)

| Slide | Tiêu đề (Câu kết luận, ≤ 12 từ) | Người nói | Thời gian |
|---:|---|---|---:|
| 1 | FinVault mô phỏng ví điện tử SOA gồm tám microservice | Đạt | 0,5 phút |
| 2 | Kiến trúc tách rõ REST đồng bộ và RabbitMQ bất đồng bộ | Đạt | 1,5 phút |
| 3 | API Gateway là điểm vào duy nhất bảo vệ Zero-Trust | Đạt | 1,2 phút |
| 4 | QR Login và PIN tách định danh khỏi xác thực tiền | Đạt | 1,4 phút |
| 5 | Rate limiter Lua, Token Family và sổ cái chặn tấn công | Đạt | 1,4 phút |
| 6 | Sổ cái kép bất biến giữ tổng số dư bằng không | Khoa | 1,0 phút |
| 7 | Luồng Hold–Capture tách khỏi transaction DB loại bỏ nghẽn kết nối | Khoa | 1,0 phút |
| 8 | Khóa bi quan theo ID và hạn mức chặn double-spend | Khoa | 1,0 phút |
| 9 | Refund Saga, hết hạn hold và đối soát xử lý lỗi mạng | Khoa | 1,0 phút |
| 10 | User và Merchant tách dữ liệu, đồng bộ qua Outbox/Inbox | Hữu | 1,2 phút |
| 11 | Ảnh KYC lưu MinIO riêng tư, QR ký HMAC chống giả | Hữu | 1,4 phút |
| 12 | Nạp IPN và rút hai bước an toàn khi mất mạng | Hữu | 1,4 phút |
| 13 | Notification dùng Inbox chống trùng và Socket.IO ticket đẩy tin | Nguyên | 1,2 phút |
| 14 | Utilities tính giá tại server, đặt vé và hoàn tiền tự động | Nguyên | 1,4 phút |
| 15 | Frontend dùng BigInt, lưu token RAM, đủ bốn trạng thái UI | Nguyên | 1,4 phút |
| 16 | Chất lượng thật: lõi xanh, bốn nhóm hồi quy cần đồng bộ | Nguyên | 0,8 phút |
| 17 | Bài học tích hợp, giới hạn mô phỏng và hướng phát triển | Khoa | 0,7 phút |
| 18 | Kịch bản demo ba luồng chính và chuyển sang hỏi đáp | Đạt | 0,5 phút |
| **Tổng** | **18 slide (Mở đầu 2,0 + Đạt 4,0 + Khoa 4,0 + Hữu 4,0 + Nguyên 4,0 + Kết 2,0)** | **4 thành viên** | **20,0 phút** |

---

## 3. Nội dung chi tiết từng Slide

### Slide 1 — FinVault mô phỏng ví điện tử SOA gồm tám microservice
- **Người nói / Thời gian:** Đạt / 0,5 phút (Mở đầu)
- **Ý chính:**
  - Đồ án học tập mô phỏng ví điện tử, không vận hành thật.
  - Trọng tâm là tính đúng đắn dòng tiền phân tán.
  - Gồm một API Gateway, tám service và hai package chung.
  - Hỗ trợ đầy đủ cả Web quản trị lẫn Mobile giao dịch.
- **Hình minh họa:** Biểu đồ khối tổng quan 4 lớp (Client Web/Mobile → API Gateway cổng 3000 → 8 Microservices → Hạ tầng PostgreSQL, Redis, RabbitMQ, MinIO) với nhãn nổi bật "Đồ án học tập mô phỏng".
- **Lời thuyết trình:**
  "Kính chào thầy cô và các bạn. Hôm nay nhóm gồm bốn thành viên — Đạt, Khoa, Hữu và Nguyên — xin trình bày đồ án môn Phát triển phần mềm hướng dịch vụ mang tên FinVault. Trước hết, nhóm xin khẳng định rõ FinVault là đồ án học tập mô phỏng ví điện tử, không kết nối ngân hàng thật. Mục tiêu của nhóm không phải làm thật nhiều màn hình, mà giải quyết đúng các bài toán khó của kiến trúc hướng dịch vụ trong thanh toán: chống trừ tiền kép, giữ tổng số dư bảo toàn bằng không, và tự phục hồi khi một service bị sập giữa chừng."
- **Nguồn:** `docker-compose.yml`, `init-db.sql`, `TaiLieu/FinVault_Tai_Lieu_Ky_Thuat_v2.docx` (trang 6–9)
- **Độ tin cậy:** `VERIFIED_CODE`

---

### Slide 2 — Kiến trúc tách rõ REST đồng bộ và RabbitMQ bất đồng bộ
- **Người nói / Thời gian:** Đạt / 1,5 phút (Mở đầu)
- **Ý chính:**
  - Phân rã theo nghiệp vụ; mỗi service sở hữu một database riêng.
  - REST nội bộ xử lý quyết định ngay: PIN, hold, capture.
  - RabbitMQ Outbox/Inbox đồng bộ sau: cấp ví, KYC, thông báo.
  - Chỉ Gateway mở cổng công khai; hạ tầng ở mạng nội bộ.
- **Hình minh họa:**
```mermaid
flowchart LR
  C["Web & Mobile Client"] -->|HTTPS/REST + WS| GW["API Gateway :3000 (public_net)"]
  subgraph INT["internal_net (Zero-Trust)"]
    GW --> AUTH["auth-service :3001"]
    GW --> USER["user-service :3002"]
    GW --> MERCH["merchant-service :3003"]
    GW --> WAL["wallet-service :3004"]
    GW --> PAY["payment-service :3005"]
    GW --> NOTI["notification-service :3006"]
    GW --> ADM["admin-service :3007"]
    GW --> UTIL["utilities-service :3008"]
    PAY -.->|REST nội bộ| WAL
    PAY -.->|REST nội bộ| MERCH
    UTIL -.->|REST nội bộ| PAY
    AUTH & USER & MERCH & PAY & WAL & UTIL -->|Outbox| RMQ["RabbitMQ (finvault.events)"]
    RMQ -->|Inbox| USER & WAL & NOTI & UTIL
    GW & AUTH --> REDIS["Redis 7"]
    USER --> MINIO["MinIO (KYC riêng tư)"]
    PG[("PostgreSQL 16 (8 DB + 8 role)")]
  end
```
- **Lời thuyết trình:**
  "Nhìn vào sơ đồ tổng thể, FinVault áp dụng chuẩn Database-per-Service: tám service có tám cơ sở dữ liệu và tám tài khoản PostgreSQL tách biệt trong `init-db.sql`, không service nào đọc trực tiếp bảng của service khác. Về giao tiếp, nhóm tuân theo một quy tắc rõ ràng: thao tác ảnh hưởng trực tiếp tới số dư hoặc cần phản hồi ngay cho người dùng — như tạo hold, capture, kiểm tra merchant đang hoạt động — sẽ đi qua REST nội bộ. Ngược lại, các tác vụ lan truyền trạng thái — như đăng ký xong tự tạo hồ sơ và ví, duyệt KYC xong đồng bộ hạn mức sang ví, hay giao dịch xong gửi thông báo — đều đi bất đồng bộ qua RabbitMQ với exchange `finvault.events` và hợp đồng sự kiện `finvault-events` để tách rời sự phụ thuộc lúc chạy. Sau đây, tôi sẽ đi sâu vào lớp biên bảo mật mà tôi phụ trách."
- **Nguồn:** `docker-compose.yml`, `init-db.sql`, `gateway/src/app.ts`, `packages/finvault-events/src/schemas.ts`
- **Độ tin cậy:** `VERIFIED_RUN` *(cụm 16 container Docker Compose khởi động healthy thực tế trong `test-results.md` mục 5)*

---

### Slide 3 — API Gateway là điểm vào duy nhất bảo vệ Zero-Trust
- **Người nói / Thời gian:** Đạt / 1,2 phút (Phần Đạt — Sơ đồ service)
- **Ý chính:**
  - Mọi request từ Internet buộc đi qua Gateway cổng 3000.
  - `sanitizeHeaders` xóa sạch header giả mạo trước khi xác thực JWT.
  - Gateway ký `x-gateway-token` chuẩn ES256, hiệu lực đúng 60 giây.
  - Gói `finvault-internal-auth` giúp tám service xác minh bằng public key.
- **Hình minh họa:**
```mermaid
flowchart LR
  REQ["Client Request"] --> RL["rateLimiter (Redis Lua)"]
  RL --> SAN["sanitizeHeaders (xóa header nội bộ)"]
  SAN --> RID["attachRequestId"]
  RID --> AUTH["authenticate (Verify Bearer HS256 -> Ký ES256 60s)"]
  AUTH --> ROLE["requireRole('ADMIN') cho /api/admin & /api/wallets/admin"]
  ROLE --> PROXY["Reverse Proxy (xóa x-internal-key, giữ x-gateway-token)"]
  PROXY --> SVC["Microservice (requireGateway verify ES256 Public Key)"]
```
- **Lời thuyết trình:**
  "Chuyển sang phần của tôi về API Gateway, bảo mật Zero-Trust và `auth-service`. Trong cụm Docker Compose, không service con nào mở cổng ra host. Mọi request đều đi qua đúng một đường ống tại `gateway/src/app.ts`: đầu tiên là bộ đếm rate limit trên Redis, tiếp đến `sanitizeHeaders` xóa triệt để mọi header mà kẻ tấn công có thể tự nhồi như `x-gateway-token`, `x-gateway-verified`, `x-user-id`, `x-internal-key`. Sau đó Gateway kiểm tra Access Token của client rồi ký một Gateway Token mới bằng khóa riêng ES256 sống đúng 60 giây. Các service bên trong chỉ cần gắn middleware `requireGateway` từ gói `finvault-internal-auth` để xác minh bằng public key mà không cần giữ khóa bí mật. Nhóm cũng đã thu hẹp whitelist công khai tại Đ16, chỉ mở các endpoint auth, callback HMAC của VNPAY/payOS và WebSocket handshake, tuyệt đối không để lọt `/api/funding/cash-out`. Bộ 52 test của Gateway đều đã vượt qua."
- **Nguồn:** `gateway/src/app.ts`, `gateway/src/middlewares/sanitizeHeaders.ts`, `gateway/src/middlewares/authenticate.ts`, `packages/finvault-internal-auth/src/index.ts`, `docs/presentation/test-results.md` (mục 3, 4.1)
- **Độ tin cậy:** `VERIFIED_RUN` *(52/52 test `gateway` và 4/4 test `finvault-internal-auth` PASS)*

---

### Slide 4 — QR Login và PIN tách định danh khỏi xác thực tiền
- **Người nói / Thời gian:** Đạt / 1,4 phút (Phần Đạt — Luồng nghiệp vụ)
- **Ý chính:**
  - Web nhận Refresh Token qua Cookie; Mobile nhận qua JSON body.
  - QR Login dùng Redis TTL 120 giây và Lua nguyên tử.
  - Xác nhận tiền cần PIN 6 số, sai 5 lần khóa 30p.
  - Đúng PIN cấp `transactionToken` ES256 gắn `paymentId`, `amount`, `jti`.
- **Hình minh họa:**
```mermaid
sequenceDiagram
  autonumber
  participant W as Web Browser
  participant A as auth-service + Redis
  participant M as Mobile App
  W->>A: POST /api/auth/qr-login/init
  A-->>W: qrId, nonce, pollSecret (Redis EX 120s)
  M->>A: POST /api/auth/qr-login/confirm (Bearer + qrId + nonce)
  Note over A: Lua script kiểm PENDING & nonce -> APPROVED (EX 30s)
  W->>A: GET /api/auth/qr-login/:id/status (pollSecret)
  A-->>W: Access Token + HttpOnly Cookie, DEL key Redis ngay
```
- **Lời thuyết trình:**
  "Về nghiệp vụ xác thực, `auth-service` phân luồng rõ ràng giữa Web và Mobile: Web lưu Refresh Token trong HTTP-Only Cookie để chống XSS, còn Mobile gửi header `x-client-platform: mobile` để nhận Refresh Token trong JSON body lưu vào SecureStore. Để kết nối hai nền tảng, nhóm triển khai QR Login trên Redis: Web gọi `init` nhận `qrId`, `nonce` và `pollSecret` với thời hạn 120 giây; Mobile đã đăng nhập quét mã và gọi `confirm` chạy một Lua script nguyên tử nên dù hai máy cùng bấm vẫn chỉ một máy duyệt thành công; khi Web poll lấy xong phiên, key trong Redis bị xóa ngay, gọi lần hai trả 410 `QR_EXPIRED`. Đặc biệt với giao dịch tiền, đăng nhập chỉ đủ xem số dư; khi bấm xác nhận, người dùng phải nhập PIN. `PinService.verifyPin` khóa hàng `UserPin` bằng `SELECT ... FOR UPDATE` chống brute-force song song, sai 5 lần khóa 30 phút, đúng thì ký `transactionToken` ES256 sống 60 giây gắn cứng `paymentId`, `amount` và `jti` dùng một lần."
- **Nguồn:** `services/auth-service/src/controllers/authController.ts`, `services/auth-service/src/services/qrLoginService.ts`, `services/auth-service/src/services/pinService.ts`
- **Độ tin cậy:** `VERIFIED_CODE`

---

### Slide 5 — Rate limiter Lua, Token Family và sổ cái chặn tấn công
- **Người nói / Thời gian:** Đạt / 1,4 phút (Phần Đạt — Điểm kỹ thuật khó)
- **Ý chính:**
  - Rate limiter Lua: 120 req/phút/IP và 10 req/phút/user nhạy cảm.
  - Redis sập: Auth/PIN Fail-Closed (503), route đọc Fail-Open.
  - Token Family thu hồi cả chuỗi phiên khi phát hiện dùng lại.
  - Sổ cái khóa hai lớp: phân quyền role và trigger PostgreSQL.
- **Hình minh họa:**
```mermaid
flowchart TD
  R["Request vào Gateway"] --> CHK{"Redis sẵn sàng?"}
  CHK -->|Không| SENS{"Route Auth / PIN / Confirm / Cash-out?"}
  SENS -->|Có| FC["503 SERVICE_UNAVAILABLE (Fail-Closed)"]
  SENS -->|Không| FO["Cho qua + Cảnh báo log (Fail-Open)"]
  CHK -->|Có| LUA["Lua INCR + PEXPIRE + PTTL nguyên tử"]
  LUA --> IP{"IP > 120/phút hoặc User nhạy cảm > 10/phút?"}
  IP -->|Có| L429["429 TOO_MANY_REQUESTS + Retry-After"]
  IP -->|Không| OK["Chuyển tiếp vào Authenticate"]
```
- **Lời thuyết trình:**
  "Ba điểm kỹ thuật khó ở tầng bảo mật của tôi là Rate Limiter, Token Family và Sổ cái bất biến. Thứ nhất, `rateLimiter.ts` thực thi `INCR`, `PEXPIRE`, `PTTL` trong một Lua script nguyên tử trên Redis để tránh race condition và tránh kẹt key vĩnh viễn; đặt `trust proxy = 1` để lấy `req.ip` thay vì tin `X-Forwarded-For` thô. Khi Redis gặp sự cố, các endpoint nhạy cảm như Auth, PIN, confirm hay rút tiền áp dụng Fail-Closed trả 503 để kẻ xấu không thể đánh sập Redis hòng dò PIN, trong khi route đọc áp dụng Fail-Open. Thứ hai, `auth-service` lưu Refresh Token dạng băm SHA-256 theo `familyId`; khi xoay vòng không xóa bản ghi cũ mà đánh dấu `revokedAt`, nên nếu token cũ bị đánh cắp gửi lại, hệ thống thu hồi tức thì toàn bộ `familyId` và trả `TOKEN_REUSE_DETECTED`. Thứ ba, ở hạ tầng PostgreSQL, `init-db.sql` và migration khóa sổ cái `LedgerEntry` bằng cả phân quyền `wallet_user` lẫn trigger chặn `UPDATE`/`DELETE`. Bây giờ mời Khoa trình bày lõi ví và điều phối thanh toán."
- **Nguồn:** `gateway/src/middlewares/rateLimiter.ts`, `services/auth-service/src/services/authService.ts`, `init-db.sql`, `services/wallet-service/prisma/migrations/20260912000000_convert_to_independent_wallet_ledger/migration.sql`, `docs/presentation/test-results.md` (mục 4.1)
- **Độ tin cậy:** `VERIFIED_RUN` *(41/41 `test:security` PASS cho rate limiter & whitelist; Token Family `VERIFIED_CODE`, lưu ý unit test mock S1 cần cập nhật sau PR #97)*

---

### Slide 6 — Sổ cái kép bất biến giữ tổng số dư bằng không
- **Người nói / Thời gian:** Khoa / 1,0 phút (Phần Khoa — Sơ đồ service)
- **Ý chính:**
  - Mọi giao dịch sinh cặp bút toán DEBIT/CREDIT chung `transactionId`.
  - Năm ví hệ thống: `CLEARING_TOPUP`, `SETTLEMENT`, `FEE`, `MAIN`, `PROMO`.
  - `LedgerEntry` chỉ ghi thêm, có khóa duy nhất `(walletId, referenceId)`.
  - Ví user không âm; tổng mọi ví luôn bằng không.
- **Hình minh họa:**
```mermaid
flowchart LR
  CT["SYSTEM: CLEARING_TOPUP (Âm khi nạp)"] -->|Nạp tiền +X| U1["USER Wallet A"]
  U1 -->|P2P / Mua hàng| U2["USER B / MERCHANT / SETTLEMENT"]
  PR["SYSTEM: PROMO (Trợ giá voucher)"] -->|Bù giảm giá +S| U2
  U1 -.->|Rút tiền| ST["SYSTEM: SETTLEMENT"]
  U1 & U2 & CT & ST & PR --> LED[("LedgerEntry (Append-only)\nSUM(DEBIT) = SUM(CREDIT)\nSUM(Wallet.balance) = 0")]
```
- **Lời thuyết trình:**
  "Cảm ơn Đạt. Tiếp nối lớp bảo mật, tôi xin trình bày hai dịch vụ lõi tiền tệ do tôi phụ trách là `wallet-service` và `payment-service`. Nguyên tắc sống còn của `wallet-service` là sổ cái bút toán kép chỉ ghi thêm trên bảng `LedgerEntry`: tiền không tự sinh ra và không tự mất đi. Hệ thống có năm mã ví `SYSTEM` là `CLEARING_TOPUP` đối ứng khi nạp tiền, `SETTLEMENT` đối ứng khi rút tiền hoặc thanh toán dịch vụ, `FEE`, `MAIN`, và mới nhất từ PR #104 là ví `PROMO` dùng hạch toán bù phần giảm giá voucher. Khi người dùng áp voucher giảm 20 nghìn trên đơn 100 nghìn, sổ cái ghi cân bằng 3 chân: trừ ví người dùng 80 nghìn, trừ ví `PROMO` 20 nghìn, và cộng đủ 100 nghìn cho `MERCHANT` hoặc `SETTLEMENT`, nên tổng toàn hệ thống vẫn luôn bằng không."
- **Nguồn:** `services/wallet-service/prisma/schema.prisma`, `services/wallet-service/src/services/ledger.service.ts`, `services/wallet-service/src/services/wallet-hold.service.ts`, `docs/presentation/test-results.md` (mục 4.8)
- **Độ tin cậy:** `VERIFIED_RUN` *(các bài test W2/W3 PROMO 3-leg double-entry và Limit Engine trong `wallet-service` 85/87 PASS)*

---

### Slide 7 — Luồng Hold–Capture tách khỏi transaction DB loại bỏ nghẽn kết nối
- **Người nói / Thời gian:** Khoa / 1,0 phút (Phần Khoa — Luồng nghiệp vụ)
- **Ý chính:**
  - Luồng ba bước: `quote` → `checkout` (Hold) → `confirm` (Capture).
  - Bắt buộc `Idempotency-Key` kèm `requestHash` SHA-256 chống bấm đúp.
  - Ba pha tách HTTP ví ra ngoài transaction, kèm lease 30 giây.
  - AST guard quét 58 file và 38 `$transaction` đạt 0 vi phạm.
- **Hình minh họa:**
```mermaid
sequenceDiagram
  autonumber
  participant C as Client
  participant P as payment-service
  participant A as auth-service
  participant W as wallet-service
  C->>P: POST /p2p/checkout (Idempotency-Key)
  Note over P: Pha 1: Tx ngắn ghi workflow=HOLD_CALLING + lease 30s
  P->>W: Pha 2 (ngoài Tx): POST /wallets/:id/hold (referenceId=holdId)
  W-->>P: Hold PENDING (tăng heldBalance, giữ hạn mức)
  Note over P: Pha 3: Tx ngắn chốt idempotencyStatus=COMPLETED
  C->>A: POST /auth/pin/verify (PIN, paymentId, amount)
  A-->>C: transactionToken (ES256, 60s, jti)
  C->>P: POST /payments/:id/confirm (X-Transaction-Token)
  Note over P: Lưu jti (UNIQUE) -> Gọi capture ngoài Tx -> Chốt SUCCESS + Outbox
  P->>W: POST /wallets/:id/capture (referenceId=holdId, subsidyAmount?)
  W-->>P: CAPTURED + 2 (hoặc 3) dòng LedgerEntry
```
- **Lời thuyết trình:**
  "Về luồng nghiệp vụ thanh toán P2P, Merchant QR hay Tiện ích, nhóm dùng mô hình `quote` rồi `checkout` tạo hold và `confirm` kèm `transactionToken` để capture. Ở bước `checkout`, `payment-service` tính `requestHash` SHA-256 trên số tiền, đích nhận và mã voucher: gửi trùng `Idempotency-Key` cùng payload sẽ trả `replayed: true`, còn đổi payload bị chặn ngay 422 `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD`. Điểm quan trọng nhất sau đợt refactor K16 là tách hoàn toàn mọi lời gọi HTTP sang `wallet-service` ra khỏi `prisma.$transaction` thành ba pha kèm lease 30 giây. Kết quả chạy kiểm tra tĩnh `guard:transactions` hôm nay trên 58 file TypeScript và 38 khối `$transaction` đạt 0 vi phạm, và bộ 35/35 bài test K16 chứng minh ngay cả khi mock ví chậm 2 giây, thời gian giữ transaction DB chỉ còn 8 đến 15 mili-giây."
- **Nguồn:** `services/payment-service/src/services/p2p.service.ts`, `services/payment-service/src/services/payment.service.ts`, `scripts/guard-p2p-transactions.cjs`, `docs/presentation/test-results.md` (mục 2, 4.9)
- **Độ tin cậy:** `VERIFIED_RUN` *(`guard:transactions` 0 vi phạm trên 58 file/38 khối; `npm run test:k16` 35/35 PASS)*

---

### Slide 8 — Khóa bi quan theo ID và hạn mức chặn double-spend
- **Người nói / Thời gian:** Khoa / 1,0 phút (Phần Khoa — Điểm kỹ thuật khó 1)
- **Ý chính:**
  - Khóa dòng ví bằng `FOR UPDATE` theo `walletId` tăng dần.
  - Thứ tự khóa cố định loại bỏ deadlock khi chuyển chéo.
  - Kiểm hạn mức ngày/tháng giờ Việt Nam (`UTC+7`) ngay lúc Hold.
  - Bảng `LimitPolicy` cấu hình động theo ba cấp KYC 0–2.
- **Hình minh họa:**
```mermaid
flowchart TD
  REQ["20 request song song × 60.000đ (ví 100.000đ)"] --> LOCK["lockAndFetchWalletsTx: SELECT ... ORDER BY id FOR UPDATE"]
  LOCK --> IDEM["Kiểm tra trùng (sourceWalletId, referenceId)"]
  IDEM --> LIM["LimitService.checkAndReserve (khóa UserDailyUsage UTC+7)"]
  LIM --> BAL{"balance - heldBalance >= amount?"}
  BAL -->|Đủ — Request 1| OK["heldBalance += 60k, tạo WalletHold PENDING"]
  BAL -->|Thiếu — 19 request sau| REJ["409 INSUFFICIENT_BALANCE (rollback usage)"]
```
- **Lời thuyết trình:**
  "Làm sao chặn double-spend khi người dùng bấm song song 20 lệnh chuyển 60 nghìn trên ví chỉ có 100 nghìn? Trong `ledger.service.ts` và `wallet-hold.service.ts`, mọi giao dịch đều đi qua `lockAndFetchWalletsTx`: khóa bi quan `SELECT ... FOR UPDATE` theo thứ tự `walletId` tăng dần. Nhờ thứ tự khóa nhất quán, hai giao dịch A chuyển B và B chuyển A cùng lúc không bao giờ bị deadlock. Ngay sau khi khóa ví, `LimitService.checkAndReserve` khóa dòng `UserDailyUsage` theo ngày giờ Việt Nam để kiểm tra hạn mức lần, ngày và tháng theo bảng `LimitPolicy` — với số liệu minh họa học tập cấp 0 là 200 nghìn/lần, cấp 1 là 10 triệu/lần, cấp 2 là 50 triệu/lần — rồi mới kiểm tra số dư khả dụng. Cả 10 vòng kiểm thử đồng thời K07 A1-Wallet và bài test K8 Limit Engine đều vượt qua."
- **Nguồn:** `services/wallet-service/src/services/ledger.service.ts`, `services/wallet-service/src/services/wallet-hold.service.ts`, `services/wallet-service/src/services/limit.service.ts`, `services/wallet-service/prisma/migrations/20261025143000_add_limit_policy_and_usage/migration.sql`, `docs/presentation/test-results.md` (mục 4.8)
- **Độ tin cậy:** `VERIFIED_RUN` *(K07 A1-Wallet 10/10 vòng và K8 Limit Engine PASS trong `wallet-service`)*

---

### Slide 9 — Refund Saga, hết hạn hold và đối soát xử lý lỗi mạng
- **Người nói / Thời gian:** Khoa / 1,0 phút (Phần Khoa — Điểm kỹ thuật khó 2)
- **Ý chính:**
  - Timeout không là thất bại: tra `lookupTransaction` trước khi retry.
  - Refund Saga dùng Outbox `SKIP LOCKED` và exponential backoff.
  - Scheduler quét hold quá hạn, giải phóng hạn mức đúng ngày.
  - Đối soát W1–W4 sửa cache `BALANCE_DRIFT`, giữ sổ cái bất biến.
- **Hình minh họa:**
```mermaid
stateDiagram-v2
  [*] --> PENDING
  PENDING --> PROCESSING: Confirm (lưu jti)
  PENDING --> EXPIRED: Hold quá hạn (Release + hoàn hạn mức)
  PENDING --> CANCELLED: Hủy (Release)
  PROCESSING --> SUCCESS: Capture thành công
  PROCESSING --> FAILED: Lỗi 4xx xác định
  SUCCESS --> REFUNDING: Yêu cầu hoàn tiền + Outbox
  REFUNDING --> REFUNDED: Refund Worker thành công / Lookup thấy đã hoàn
  REFUNDING --> REFUND_FAILED: Lỗi 4xx (needsAttention = true)
```
- **Lời thuyết trình:**
  "Trong hệ thống phân tán, lỗi khó nhất là timeout: ví có thể đã ghi bút toán nhưng gói tin trả về bị rớt. Vì vậy cả `P2pService.recover` và `RefundWorker` đều không tự chuyển `FAILED` khi gặp 5xx hay timeout, mà dùng `referenceId` bất biến để gọi `GET /api/wallets/transactions/lookup` xác minh trạng thái thật ở ví trước khi thử lại. Với hoàn tiền, `payment-service` chuyển trạng thái `REFUNDING` và ghi `OutboxEvent`; worker claim bằng `FOR UPDATE SKIP LOCKED`, thành công thì sang `REFUNDED`, gặp lỗi 4xx xác định như ví nhận không đủ tiền thì dừng ngay sang `REFUND_FAILED` và bật cờ `needsAttention`. Đồng thời, hold quá hạn được scheduler quét và hoàn lại hạn mức ngày; còn bộ đối soát W1–W4 giúp phát hiện lệch cache so với tổng sổ cái, chặn sửa nếu vướng hold đang giữ (`409 REPAIR_CONFLICTS_WITH_HOLDS`) và khôi phục cache mà không bao giờ sửa bảng `LedgerEntry`. Tiếp theo mời Hữu trình bày phần User, Merchant và Nạp/Rút."
- **Nguồn:** `services/payment-service/src/jobs/refund.worker.ts`, `services/wallet-service/src/jobs/wallet-hold.scheduler.ts`, `services/wallet-service/src/services/reconciliation.service.ts`, `docs/presentation/test-results.md` (mục 4.8, 4.9)
- **Độ tin cậy:** `VERIFIED_RUN` *(W4 reconciliation, K14 hold expiry, K16 crash recovery 35/35 PASS)*

---

### Slide 10 — User và Merchant tách dữ liệu, đồng bộ qua Outbox/Inbox
- **Người nói / Thời gian:** Hữu / 1,2 phút (Phần Hữu — Sơ đồ service)
- **Ý chính:**
  - `user-service` quản lý hồ sơ, KYC cấp 0–2 và tra cứu nhận.
  - `merchant-service` quản lý cửa hàng, outlet, QR và API key.
  - `ConsumedEvent` nhận `user.registered` tạo hồ sơ đúng một lần.
  - Duyệt KYC phát `user.kyc_updated` và `user.kyc_reviewed` qua Outbox.
- **Hình minh họa:**
```mermaid
flowchart LR
  AUTH["auth-service"] -->|user.registered| RMQ["RabbitMQ"]
  RMQ --> UCON["user-consumer (ConsumedEvent Inbox)"]
  UCON --> UDB[("user_service DB")]
  ADM["admin-service"] -->|Duyệt KYC / Đổi tier| USVC["user-service"]
  USVC -->|Cùng Tx| UOUT["user_outbox_events"]
  UOUT --> UPUB["user-publisher"]
  UPUB -->|user.kyc_updated + user.kyc_reviewed| RMQ
  RMQ --> WAL["wallet-service (WalletInbox)"]
  RMQ --> NOTI["notification-service"]
  ADM -->|Duyệt Merchant| MSVC["merchant-service"]
  MSVC -->|merchant.status_updated| RMQ
```
- **Lời thuyết trình:**
  "Cảm ơn Khoa. Tôi là Hữu, phụ trách `user-service`, `merchant-service` và module nạp/rút tiền (`funding`). Để tách rời các miền dữ liệu, khi người dùng đăng ký ở `auth-service`, sự kiện `user.registered` được bắn lên RabbitMQ; worker `user-consumer` lưu `eventId` vào bảng `consumed_events` để tạo hồ sơ đúng một lần, không bị lặp. Khi Admin duyệt KYC hoặc nâng cấp tier thông qua `admin-service`, `user-service` cập nhật phiên bản hồ sơ và ghi sự kiện `user.kyc_updated` cùng `user.kyc_reviewed` trong cùng một transaction vào `user_outbox_events`. Nhờ ràng buộc duy nhất `(aggregate_id, aggregate_version, event_type)`, một lần chuyển trạng thái có thể phát an toàn cả hai sự kiện để `wallet-service` tự cập nhật hạn mức và `notification-service` báo người dùng. Tương tự, khi Merchant được duyệt, `merchant-publisher` phát `merchant.status_updated` để `wallet-service` tự khởi tạo ví `MERCHANT`."
- **Nguồn:** `services/user-service/prisma/schema.prisma`, `services/user-service/src/services/kyc-tier.service.ts`, `services/merchant-service/prisma/schema.prisma`, `services/wallet-service/src/events/kyc.consumer.ts`, `docs/presentation/test-results.md` (mục 4.2, 4.3)
- **Độ tin cậy:** `VERIFIED_RUN` *(`user-service` 32/32 PASS, `merchant-service` 38/38 PASS)*

---

### Slide 11 — Ảnh KYC lưu MinIO riêng tư, QR ký HMAC chống giả
- **Người nói / Thời gian:** Hữu / 1,4 phút (Phần Hữu — Luồng nghiệp vụ)
- **Ý chính:**
  - Ảnh CCCD kiểm định JPEG/PNG tối đa 5 MiB bằng `sharp`.
  - Bucket MinIO riêng tư, cấp URL ký ngắn hạn kèm `no-store`.
  - Ghi `storage_cleanup` trước upload để dọn sạch ảnh mồ côi.
  - QR ký HMAC-SHA256; API key lưu SHA-256, hiện một lần.
- **Hình minh họa:**
```mermaid
sequenceDiagram
  autonumber
  participant U as User / Merchant
  participant US as user-service / merchant-service
  participant S3 as MinIO (Private Bucket)
  participant DB as PostgreSQL
  U->>US: POST /api/users/me/kyc (ảnh mặt trước & mặt sau)
  Note over US: sharp kiểm định JPEG/PNG <= 5MiB, loại EXIF
  US->>DB: INSERT storage_cleanup (ghi ý định dọn TRƯỚC upload)
  US->>S3: PutObject kyc/:profileId/:uuid.jpg
  US->>DB: BEGIN TX -> Optimistic lock (version) -> Xóa cleanup mới, xếp cleanup cũ -> COMMIT
  Note over U,S3: Admin xem ảnh qua Presigned URL (TTL 900s, Cache-Control: no-store)
```
- **Lời thuyết trình:**
  "Với dữ liệu nhạy cảm là ảnh giấy tờ KYC, `user-service` không bao giờ mở bucket công khai. Ảnh mặt trước và mặt sau bị kiểm tra định dạng thật, giới hạn 5 MiB và nén lại bằng `sharp` để lọc siêu dữ liệu. Một kỹ thuật phòng lỗi tinh tế trong `kyc.service.ts` là ghi khóa ảnh vào bảng `storage_cleanup` trước khi tải lên MinIO; nếu tiến trình chết giữa chừng thì job dọn rác tự xóa ảnh mồ côi, còn nếu commit PostgreSQL thành công với optimistic lock theo cột `version` thì mới gỡ khỏi hàng đợi dọn. Admin xem ảnh qua Presigned URL có `Cache-Control: no-store` và hết hạn sau 900 giây. Sang `merchant-service`, mỗi điểm bán sinh mã QR tĩnh ký HMAC-SHA256 so sánh bằng `timingSafeEqual`; khi khách quét thanh toán, `payment-service` buộc gọi `/api/merchants/qr/resolve` ở phía server chứ không tin `merchantId` từ trình duyệt, đồng thời ẩn `ownerId` với người dùng thường và chặn tự thanh toán cho chính mình. Riêng API key của merchant chỉ hiển thị bí mật đúng một lần lúc tạo và chỉ lưu mã băm SHA-256."
- **Nguồn:** `services/user-service/src/services/kyc.service.ts`, `services/user-service/src/services/storage.ts`, `services/merchant-service/src/services/qr.service.ts`, `services/merchant-service/src/services/merchant-api-key.service.ts`, `docs/k06-merchant-payment-contract.md`
- **Độ tin cậy:** `VERIFIED_RUN` *(M01–M07, K01–K08 unit tests PASS trong `user-service` 32/32 và `merchant-service` 38/38)*

---

### Slide 12 — Nạp IPN và rút hai bước an toàn khi mất mạng
- **Người nói / Thời gian:** Hữu / 1,4 phút (Phần Hữu — Điểm kỹ thuật khó)
- **Ý chính:**
  - Nạp tiền hỗ trợ VNPAY (HMAC-SHA512) và payOS (HMAC-SHA256).
  - IPN công khai đối chiếu chữ ký, tiền, lũy đẳng `topup.code`.
  - Rút hai bước: tạo lệnh, PIN, Hold, Payout rồi Capture/Release.
  - Ngân hàng `UNKNOWN`: gia hạn hold (`hold/extend`) chờ đối soát.
- **Hình minh họa:**
```mermaid
flowchart TD
  REQ["POST /api/funding/cash-out (Idempotency-Key)"] --> CONF["POST /:id/confirm (PIN transactionToken)"]
  CONF --> HOLD["Hold tiền ở wallet-service (holdRef = cashout_:id)"]
  HOLD --> BANK["Gọi Payout Provider (Mock / payOS)"]
  BANK -->|SUCCESS| CAP["Capture về ví SETTLEMENT -> SUCCEEDED"]
  BANK -->|FAILED xác định| REL["Release hold -> FAILED"]
  BANK -->|TIMEOUT / UNKNOWN| PEND["Giữ PAYOUT_PENDING (503 CASHOUT_PROCESSING)"]
  PEND --> REC["Job recoverCashouts: gọi /hold/extend rồi truy vấn trạng thái bank"]
  REC --> BANK
```
- **Lời thuyết trình:**
  "Điểm kỹ thuật khó nhất ở mảng nạp/rút là xử lý đồng thời và sự cố mạng với bên thứ ba. Với nạp tiền, `topup.service.ts` hỗ trợ cả VNPAY lẫn payOS VietQR; đường dẫn Return URL chỉ có quyền đọc, còn cộng tiền chỉ xảy ra qua IPN/Webhook sau khi xác minh chữ ký và khớp số tiền, dùng chung `topup.code` làm `referenceId` lũy đẳng để dù nhận 20 IPN trùng hay duyệt thủ công song song vẫn chỉ cộng ví đúng một lần từ `CLEARING_TOPUP`. Với rút tiền (`cashout.service.ts`), bài toán khó nhất là khi ngân hàng mô phỏng bị timeout (`UNKNOWN`): ta không được tự nhả hold vì ngân hàng có thể đã chuyển tiền thật. Do đó lệnh giữ nguyên `PAYOUT_PENDING`, và job `recoverCashouts` sẽ liên tục gọi `POST /wallets/:userId/hold/extend` đẩy hạn giữ tiền lên trước khi hỏi lại ngân hàng, đảm bảo tiền chỉ được capture đúng một lần khi xác nhận thành công hoặc release khi xác nhận thất bại. Tiếp theo mời Nguyên trình bày phần Notification, Utilities và Frontend."
- **Nguồn:** `services/payment-service/src/services/topup.service.ts`, `services/payment-service/src/funding/services/cashout.service.ts`, `services/wallet-service/src/services/wallet-hold.service.ts` (`extendHold`), `docs/week3-final-acceptance.md` (H11, H12 — 06/11/2026)
- **Độ tin cậy:** `VERIFIED_RUN` *(unit tests VNPAY, payOS, Cash-out state machine PASS trong `payment-service`)*

---

### Slide 13 — Notification dùng Inbox chống trùng và Socket.IO ticket đẩy tin
- **Người nói / Thời gian:** Nguyên / 1,2 phút (Phần Nguyên — Sơ đồ service)
- **Ý chính:**
  - Lắng nghe 13 sự kiện `finvault.events` kèm retry và DLQ.
  - `NotificationInbox` và `(eventId, userId)` chặn tạo thông báo trùng.
  - Socket.IO dùng ticket một lần (60s), không lộ JWT trên URL.
  - `UserDevice` quản lý thiết bị, chặn thiết bị đã bị thu hồi.
- **Hình minh họa:**
```mermaid
flowchart LR
  RMQ["RabbitMQ (finvault.events)"] --> CON["financeEventsConsumer (13 bindings + retry/DLQ)"]
  CON --> INB["NotificationInbox (PK eventId + payloadHash)"]
  INB -->|Trùng eventId| ACK["ACK & bỏ qua"]
  INB -->|Mới| DB[("Notification DB + unique(eventId, userId)")]
  DB --> SIO["Socket.IO Server (emit theo room userId)"]
  CLI["Web / Mobile"] -->|1. GET /api/notifications/socket-ticket| NAPI["notification-service"]
  NAPI -->|ticket 1 lần, 60s| CLI
  CLI -->|2. Handshake auth.ticket qua Gateway /socket.io| SIO
```
- **Lời thuyết trình:**
  "Cảm ơn Hữu. Tôi là Nguyên, phụ trách `notification-service`, gói `finvault-events`, Frontend Web/Mobile và phần tích hợp `utilities-service`. Trong kiến trúc hướng sự kiện, RabbitMQ đảm bảo giao hàng ít nhất một lần (at-least-once), nên thông điệp có thể đến trùng hoặc đến sau khi broker khôi phục. Vì vậy `notification-service` dùng `NotificationInbox` lưu `eventId` và `payloadHash` trong cùng transaction với việc ghi bảng `Notification`: nếu gặp sự kiện trùng thì ACK bỏ qua, còn nếu trùng `eventId` nhưng khác nội dung thì đẩy sang Dead-Letter Queue. Hiện consumer đã bind đầy đủ 13 loại sự kiện từ thanh toán, KYC, rút tiền đến tiện ích. Về đẩy tin thời gian thực, thay vì đặt JWT dài hạn trên query string dễ bị lộ trong log proxy, client gọi `GET /api/notifications/socket-ticket` xin vé dùng một lần sống 60 giây (giới hạn 10 vé/phút/user) rồi kết nối Socket.IO qua Gateway. Bộ 98/98 unit test chạy được của `notification-service` và 17/17 test của `finvault-events` đều PASS."
- **Nguồn:** `services/notification-service/src/services/financeEventsConsumer.ts`, `services/notification-service/src/socket.ts`, `services/notification-service/prisma/schema.prisma`, `packages/finvault-events/src/consumer.ts`, `docs/presentation/test-results.md` (mục 3, 4.4)
- **Độ tin cậy:** `VERIFIED_RUN` *(98/98 pass, 1 skip RabbitMQ live ở `notification-service`; 17/17 pass, 1 skip ở `finvault-events`)*

---

### Slide 14 — Utilities tính giá tại server, đặt vé và hoàn tiền tự động
- **Người nói / Thời gian:** Nguyên / 1,4 phút (Phần Nguyên — Luồng nghiệp vụ; `[CẦN XÁC NHẬN]` phân công `utilities-service` & `admin-service`)
- **Ý chính:**
  - Ba tiện ích: nạp điện thoại, hóa đơn định kỳ, đặt vé.
  - Giá vé, ghế trống và hóa đơn tính hoàn toàn tại server.
  - Voucher chuyển sang `payment-service`; đã bỏ chiết khấu 3% cứng.
  - Lỗi nhà cung cấp tự kích hoạt hoàn tiền, lưu lịch sử.
- **Hình minh họa:**
```mermaid
sequenceDiagram
  autonumber
  participant U as User
  participant UT as utilities-service
  participant P as payment-service
  participant PR as Mock Provider
  U->>UT: POST /api/utilities/topup | /bills/pay | /travel/bookings (Idempotency-Key, voucherCode?)
  Note over UT: Tính giá từ TravelSchedule / Bill DB, tạo đơn PENDING_PAYMENT
  UT->>P: POST /api/payments/checkout (kèm Gateway Token của user)
  P-->>UT: paymentId + finalAmount (đã áp voucher nếu có)
  Note over U,P: User nhập PIN -> POST /api/payments/:id/confirm
  P--)UT: Event payment.succeeded (qua RabbitMQ + UtilityInbox)
  UT->>PR: Cấp dịch vụ (idempotent theo orderId)
  alt Provider thành công
    UT->>UT: Chốt SUCCESS + UtilityOutbox (utility.order_succeeded)
  else Provider lỗi 4xx xác định
    UT->>P: POST /api/payments/:id/refund -> REFUND_REQUESTED -> REFUNDED
  end
```
- **Lời thuyết trình:**
  "Với `utilities-service` (hiện được phân tách độc lập ở cổng 3008), dịch vụ cung cấp nạp điện thoại, thanh toán hóa đơn sinh định kỳ theo chu kỳ chưa thanh toán (`bills`), và mới bổ sung ở PR #106 là đặt vé xe khách, tàu hỏa, xem phim (`TravelSchedule`, `TravelBooking`). Nguyên tắc an toàn là server làm nguồn sự thật duy nhất: giá vé và ghế còn trống được tính tại backend thay vì tin số tiền từ trình duyệt, đồng thời PR #105 đã loại bỏ chiết khấu 3% cứng để mọi ưu đãi đều đi qua hệ thống voucher thật của `payment-service`. Khi `payment.succeeded` về qua `UtilityInbox`, dịch vụ gọi nhà cung cấp mô phỏng; nếu nhà cung cấp timeout thì giữ `PROVIDER_PENDING` chờ `recoveryService` đối soát, còn nếu lỗi xác định thì tự động gọi hoàn tiền sang `payment-service` và phát sự kiện `utility.order_refunded` qua `UtilityOutbox`. Bên cạnh đó, `admin-service` (20/20 test PASS) cung cấp dashboard tổng hợp, duyệt KYC/Merchant kèm `AdminAuditLog` và luồng gọi đối soát ví. Toàn bộ 51/51 test của `utilities-service` trên PostgreSQL thật đều PASS."
- **Nguồn:** `services/utilities-service/src/services/orderService.ts`, `services/utilities-service/src/services/travelBookingService.ts`, `services/utilities-service/src/services/travelCatalogService.ts`, `services/admin-service/src/routes/adminRoute.ts`, `docs/presentation/test-results.md` (mục 4.5, 4.6)
- **Độ tin cậy:** `VERIFIED_RUN` *(`utilities-service` 51/51 PASS, `admin-service` 20/20 PASS trên PostgreSQL cô lập)*

---

### Slide 15 — Frontend dùng BigInt, lưu token RAM, đủ bốn trạng thái UI
- **Người nói / Thời gian:** Nguyên / 1,4 phút (Phần Nguyên — Điểm kỹ thuật khó)
- **Ý chính:**
  - Tiền là chuỗi VND nguyên, tính toán hoàn toàn bằng `BigInt`.
  - Access Token chỉ nằm trong RAM (Zustand), cấm `localStorage`.
  - Sinh `Idempotency-Key` mới khi đổi voucher; kiểm `_owner` khi refresh.
  - Hợp đồng OpenAPI dùng chung cho Web React 19 và Mobile Expo.
- **Hình minh họa:**
```mermaid
flowchart LR
  UI["Trang mỏng (24 page, 0 import axios trực tiếp)"] --> FEAT["Feature Hooks (TanStack Query: loading / empty / error / data)"]
  FEAT --> MONEY["lib/money.ts (String + BigInt, cấm Number())"]
  FEAT --> API["lib/axios.ts (Bearer từ RAM Zustand + Single-flight Refresh + check _owner)"]
  API -->|Cookie HttpOnly / Idempotency-Key| GW["API Gateway /api"]
  MOB["apps/mobile (Expo)"] -->|Refresh qua SecureStore| GW
  OAS["packages/api-contract/openapi.yaml (Redocly valid)"] -.-> FEAT & MOB
```
- **Lời thuyết trình:**
  "Ở tầng giao diện gồm Web React 19 và Mobile Expo, nhóm đặt ra bốn kỷ luật kỹ thuật bắt buộc cho ứng dụng tài chính. Thứ nhất, tuyệt đối không dùng kiểu `number` dấu phẩy động cho tiền tệ: `src/lib/money.ts` xử lý 100% bằng chuỗi và `BigInt`, kèm script `check:pages` kiểm tra tĩnh 24 trang đảm bảo không có trang nào gọi `axios` trực tiếp hay lạm dụng `Number()`. Thứ hai, trên Web, Access Token chỉ lưu trong RAM của `useAuthStore` để chống XSS; interceptor `axios.ts` gộp nhiều request 401 vào một promise refresh duy nhất và so khớp `_owner` để không bao giờ phát lại request của tài khoản cũ bằng token tài khoản mới. Trên Mobile, `sessionStore.ts` tuần tự hóa việc ghi/xóa Refresh Token trong `SecureStore`. Thứ ba, mọi màn hình chính đều xử lý đủ bốn trạng thái loading, empty, error và data, đặc biệt khi đổi hoặc bỏ chọn voucher phải sinh `Idempotency-Key` mới để khớp `requestHash` của backend. Thứ tư, cả Web và Mobile bám hợp đồng OpenAPI đã qua `redocly lint`, cùng 289/289 bài test Vitest PASS."
- **Nguồn:** `PTPMHDV_Frontend/src/lib/money.ts`, `PTPMHDV_Frontend/src/lib/axios.ts`, `PTPMHDV_Frontend/src/features/auth/stores/useAuthStore.ts`, `PTPMHDV_Frontend/apps/mobile/src/lib/sessionStore.ts`, `PTPMHDV_Frontend/scripts/check-thin-pages.mjs`, `docs/presentation/test-results.md` (mục 6)
- **Độ tin cậy:** `VERIFIED_RUN` *(`check:pages` 24/24 sạch, `typecheck` PASS, `build` PASS, Vitest 289/289 PASS, `contract:lint` PASS)*

---

### Slide 16 — Chất lượng thật: lõi xanh, bốn nhóm hồi quy cần đồng bộ
- **Người nói / Thời gian:** Nguyên / 0,8 phút (Tổng kết — Chất lượng thật)
- **Ý chính:**
  - Tĩnh Backend 12/12 PASS; AST guard 58 file / 38 `$transaction` sạch.
  - Sáu service và hai package lõi PASS trên DB cô lập.
  - Frontend Vitest 289/289, build, typecheck và OpenAPI đều PASS.
  - Bốn nhóm test đỏ do mock/harness cũ sau PR #97–#104.
- **Hình minh họa:** Bảng kết quả kiểm thử tổng hợp (trích từ `docs/presentation/test-results.md`, ngày chạy `2026-12-27`):

| Nhóm kiểm thử | Pass / Fail / Skip | Trạng thái & Nguồn |
|---|---:|---|
| Backend Static (`typecheck`/`build`/AST Guard) | 12 / 0 / 0 | **PASS** (`test-results.md` §2) |
| Packages (`internal-auth`, `finvault-events`) | 21 / 0 / 1 | **PASS** (`test-results.md` §3) |
| 6 Services xanh (`gateway`, `user`, `merchant`, `notification`, `admin`, `utilities`) | 291 / 0 / 1 | **PASS** (`test-results.md` §4.1–4.6) |
| `payment-service` K16 tuần tự (`test:k16`) | 35 / 0 / 0 | **PASS** (`test-results.md` §4.9) |
| `auth`, `wallet`, `payment` (toàn bộ `npm test`) | 249 / 16 / 2 | **FAIL** (10 mock cũ PR #97/#104, 6 môi trường/song song — §4.7–4.9) |
| K20 Framework & E2E Acceptance (`finvault-acceptance-*`) | 1 / 8 / 0 | **FAIL** (harness K20 chưa thêm `phone`/`@gmail.com` sau PR #97 — §5) |
| Frontend (`vitest` / `build` / `typecheck` / `contract:lint`) | 289 / 0 / 0 | **PASS** (`test-results.md` §6) |
| Frontend (`npm run check` lint Mobile & Node `tests/*.test.ts`) | 113 / 2 (test) + 8 lỗi lint | **FAIL** (8 lỗi ESLint `apps/mobile`, 2 test profile cũ PR #98 — §6) |
| Load test k6 (`Đ23` — *số liệu cũ 24/11/2026, chưa đo lại*) | 130/130 GD, 0% lỗi | **PASS** — p95 checkout **69,35 ms**, confirm **97,58 ms** (`tests/acceptance/README.md`) |

- **Lời thuyết trình:**
  "Nhóm muốn trình bày trung thực bức tranh chất lượng chạy thật vào ngày 27/12/2026 trên nhánh `origin/main` mới nhất. Các bộ kiểm tra tĩnh Backend 12/12 đều xanh, 6 service cùng 2 package dùng chung, bộ crash-test K16 35/35 và 289/289 bài test Vitest Frontend đều PASS. Số liệu tải k6 đo sẵn ngày 24/11/2026 với 50 người dùng ảo trong 5 phút đạt 130/130 giao dịch không lỗi, p95 checkout 69,35 ms và confirm 97,58 ms. Tuy nhiên, kiểm thử thật cũng chỉ ra bốn điểm đỏ cần khắc phục: harness K20 và mock của `auth-service` chưa đồng bộ sau PR #97 yêu cầu SĐT và Gmail; mock của `wallet` và `payment` thiếu hàm `PROMO` sau PR #104; 2 test hồ sơ Frontend cũ sau PR #98; và 8 lỗi ESLint trong `apps/mobile`. Toàn bộ đều là lỗi đồng bộ test/lint chứ không phải lỗi sai lệch số dư lõi."
- **Nguồn:** `docs/presentation/test-results.md` (toàn bộ §2–§9), `tests/acceptance/README.md` (24/11/2026)
- **Độ tin cậy:** `VERIFIED_RUN` *(riêng dòng k6 là `DOC_ONLY` — số liệu đo ngày 24/11/2026, chưa đo lại)*

---

### Slide 17 — Bài học tích hợp, giới hạn mô phỏng và hướng phát triển
- **Người nói / Thời gian:** Khoa / 0,7 phút (Tổng kết — Bài học & Hướng phát triển)
- **Ý chính:**
  - Bài học K16/K22: cấm gọi HTTP ví trong DB transaction.
  - Mở rộng tính năng cuối kỳ buộc cập nhật kèm mock/harness.
  - Giới hạn: chưa có public IPN sandbox; Access Token dùng HS256.
  - Hướng tới: CI chặn merge, Access Token JWKS, OpenTelemetry tracing.
- **Hình minh họa:** Bảng 2 cột "Sự cố thật đã xử lý / còn mở" (K16 giữ lock >2s → 8–23ms; W4 thiếu check `heldBalance` → chặn 409; whitelist `/api/funding/*` quá rộng → thu hẹp Đ16; lệch mock sau PR #97/#104) và "Lộ trình tiếp theo".
- **Lời thuyết trình:**
  "Qua đồ án này, nhóm rút ra ba bài học lớn từ sự cố thật trong quá trình tích hợp. Thứ nhất, ở đợt review K21/K22, việc tách lời gọi ví ra ngoài `prisma.$transaction` và khóa tĩnh bằng AST guard đã hạ thời gian giữ khóa DB từ hơn 2 giây xuống còn 8 đến 23 mili-giây. Thứ hai, các sự cố như lỗ hổng whitelist `/api/funding/*` ở Tuần 3, lỗi bỏ sót ví chưa có ledger ở đối soát W4, hay việc PR cuối làm hỏng mock test cho thấy hợp đồng API và CI tự động trên mọi PR là bắt buộc. Về giới hạn, đồ án hiện vẫn mô phỏng ngân hàng/nhà mạng, chưa có tên miền HTTPS công khai để nghiệm thu VNPAY sandbox thật (`H20`), và Access Token vẫn dùng khóa đối xứng HS256 dùng chung giữa Auth và Gateway. Hướng phát triển tiếp theo là chuyển Access Token sang ký bất đối xứng với JWKS xoay khóa theo `kid`, bật CI chạy đủ test trên mọi PR và bổ sung OpenTelemetry giám sát phân tán."
- **Nguồn:** `docs/k21-review-report.md`, `docs/k22-review-report.md`, `docs/week3-final-acceptance.md`, `tests/acceptance/README.md`, `docs/presentation/test-results.md` (§8)
- **Độ tin cậy:** `VERIFIED_CODE`

---

### Slide 18 — Kịch bản demo ba luồng chính và chuyển sang hỏi đáp
- **Người nói / Thời gian:** Đạt / 0,5 phút (Tổng kết & Chuyển sang Demo / Q&A)
- **Ý chính:**
  - Demo 1: Đăng nhập QR từ Mobile sang Web, xem số dư.
  - Demo 2: Chuyển P2P có PIN, nhận thông báo Socket.IO tức thời.
  - Demo 3: Mua tiện ích áp voucher `PROMO` và Admin đối soát.
  - Dự phòng: video diễn tập kỹ thuật quay sẵn nếu mất mạng.
- **Hình minh họa:** Sơ đồ 3 chặng demo nối tiếp nhau trên cùng 1 phiên làm việc (QR Login → P2P + Socket.IO → Voucher/Utilities + Admin Reconciliation) kèm huy hiệu "Dự phòng: video quay sẵn".
- **Lời thuyết trình:**
  "Để khép lại phần trình bày, nhóm xin giới thiệu nhanh kịch bản demo trực tiếp gồm ba luồng tiêu biểu: một là quét mã QR đăng nhập từ Mobile sang Web; hai là chuyển tiền P2P kèm nhập PIN để thấy số dư hai ví cập nhật, sổ cái kép khớp từng đồng và chuông thông báo Socket.IO nhảy tức thì; ba là mua dịch vụ tiện ích có áp mã voucher trợ giá từ ví `PROMO` và mở cổng Admin chạy đối soát cân bằng toàn hệ thống. Trong trường hợp mạng phòng trình chiếu không ổn định, nhóm đã chuẩn bị sẵn video quay màn hình làm phương án dự phòng. Xin cảm ơn thầy cô và các bạn đã lắng nghe, nhóm rất mong nhận được câu hỏi và góp ý ạ!"
- **Nguồn:** `tests/acceptance/README.md` (mục Đ24), Mục 4 (Kịch bản Demo bên dưới)
- **Độ tin cậy:** `NOT_VERIFIED` *(kịch bản dựa trên code đã đọc, chưa chạy diễn tập trực tiếp trên revision `836a29e`)*

---

## 4. Kịch bản Demo Trực tiếp (`NOT_RUN` trên `836a29e`)

> **Trạng thái thực thi:** `NOT_RUN` trong phiên này (chưa bấm demo trực tiếp qua trình duyệt trên revision `836a29e`; các bước và kết quả kỳ vọng được viết trực tiếp từ mã nguồn thực tế, không bịa kết quả).  
> **Quy tắc dữ liệu:** Chỉ dùng tài khoản tổng hợp (`demo.an@gmail.com`, `demo.binh@gmail.com`, SĐT tổng hợp `0900000001`, mật khẩu/PIN thử nghiệm sinh riêng trên cụm demo cô lập), tuyệt đối không dùng thông tin cá nhân hay CCCD thật.

### 4.1. Chuẩn bị trước giờ trình bày
1. Khởi chạy cụm Docker Compose cô lập riêng cho buổi demo (`docker compose -p finvault-demo up -d --build --wait`), xác nhận `GET /health` trả `{"status":"ok","service":"api-gateway"}`.
2. Đảm bảo đã có 2 tài khoản người dùng tổng hợp (An — KYC cấp 2, số dư 1.250.000đ; Bình — KYC cấp 1, số dư 300.000đ), 1 tài khoản Admin, và 1 chiến dịch voucher `ACTIVE` (ví dụ `NAPTHE5K` từ `npm run seed:vouchers`).
3. Bật Frontend Web (`VITE_API_BASE_URL=/api`, `VITE_USE_MOCK=false`) ở chế độ live, không dùng MSW mock.

### 4.2. Các bước bấm & Kết quả kỳ vọng (3–4 phút nếu trình chiếu live)

| Bước | Thao tác bấm trên UI | Dữ liệu mẫu tổng hợp | API / Cơ chế chạy ngầm | Kết quả mong đợi (dựa trên code) |
|---:|---|---|---|---|
| 1 | Mở trang Đăng nhập Web → chọn tab **QR Login**; dùng Mobile (hoặc script xác nhận QR) quét và bấm **Xác nhận** | Tài khoản tổng hợp `demo.an@gmail.com` | `POST /api/auth/qr-login/init` → `confirm` (Lua Redis) → `GET /:id/status` | Web tự chuyển vào Trang chủ, set HttpOnly Cookie `refreshToken`, hiển thị số dư `1.250.000 ₫` và hạn mức KYC cấp 2; gọi lại `/status` lần 2 trả `410 QR_EXPIRED`. |
| 2 | Vào **Chuyển tiền P2P** → tìm người nhận theo SĐT/email → nhập số tiền → bấm **Tiếp tục** → nhập PIN 6 số | Người nhận `demo.binh@gmail.com`, số tiền `50000` (50.000đ), PIN thử nghiệm | `GET /api/users/lookup` → `POST /api/payments/p2p/checkout` (`Idempotency-Key`) → `POST /api/auth/pin/verify` → `POST /api/payments/:id/confirm` | Trạng thái `SUCCESS`; ví An còn `1.200.000 ₫`, ví Bình tăng `350.000 ₫`; `GET /api/wallets/me/ledger` có dòng `DEBIT 50.000 ₫` của An và `CREDIT 50.000 ₫` của Bình chung `transactionId`; chuông thông báo Socket.IO của hai phía nhận tin mới. |
| 3 | Vào **Tiện ích** → chọn Nạp điện thoại hoặc Đặt vé → chọn mã Voucher hợp lệ → bấm **Thanh toán** → nhập PIN | Mệnh giá `50000`, voucher giảm `5000` (`finalAmount = 45000`) | `POST /api/vouchers/preview` → `POST /api/utilities/topup` (hoặc `/travel/bookings`) → `POST /api/payments/:id/confirm` | Trừ ví An đúng `45.000 ₫`, ví hệ thống `PROMO` hạch toán bù `5.000 ₫`, ví `SETTLEMENT` nhận đủ `50.000 ₫`; trạng thái voucher chuyển `USED`; đơn tiện ích về `SUCCESS`. |
| 4 | Đăng xuất → đăng nhập **Admin** → mở **Đối soát ví** → bấm **Chạy đối soát (FULL)** | Tài khoản Admin tổng hợp | `POST /api/admin/reconciliation/run?mode=full` | Báo cáo trả về `isBalanced: true`, `anomaliesFound: 0`, `systemBalanceActual: "0.00"`. |

### 4.3. Phương án dự phòng
- **Dự phòng 1 (Video quay sẵn):** Dùng video diễn tập kỹ thuật có sẵn tại `PTPMHDV_Frontend/TaiLieu/week4-demo/rehearsal-1.webm` và `rehearsal-2.webm` (310 giây, kiểm chứng 16/16 hạng mục trong `tests/acceptance/README.md` ngày 24/11/2026) — lưu ý nói rõ đây là video quay từ mốc Tuần 4 trước khi thêm voucher/đặt vé.
- **Dự phòng 2 (Ảnh chụp mới):** Trước buổi bảo vệ, Nguyên chụp sẵn 5 ảnh màn hình sắc nét từ bản chạy thực tế (QR Login, P2P + sổ cái kép, Chọn Voucher & Vé, Thông báo realtime, Báo cáo đối soát Admin `isBalanced=true`), che mọi thông tin nhạy cảm.

---

## 5. Ngân hàng Câu hỏi & Trả lời Chuẩn bị Hỏi Đáp (Q&A)

### 5.1. Dành cho Đạt (Gateway, Bảo mật Zero-Trust, Auth, Hạ tầng — 6 câu)

1. **Hỏi: Nếu Access Token (JWT) của người dùng bị đánh cắp thì hệ thống giảm thiểu thiệt hại ra sao?**
   - *Trả lời:* Access Token chỉ sống 15 phút (`authService.ts`) và trên Web chỉ nằm trong RAM (`useAuthStore.ts`), không lưu `localStorage`. Dù kẻ tấn công có Access Token, họ cũng không thể chuyển tiền hay rút tiền vì mọi thao tác tiền tệ bắt buộc bước xác thực thứ hai bằng PIN để lấy `transactionToken` (sống 60 giây, gắn cứng `paymentId` + `amount` + `jti` dùng một lần). Nếu Refresh Token bị đánh cắp và dùng lại sau khi đã xoay vòng, cơ chế Token Family tự động thu hồi toàn bộ chuỗi phiên (`TOKEN_REUSE_DETECTED`). *(Nguồn: `services/auth-service/src/services/authService.ts`, `pinService.ts`)*
2. **Hỏi: API Gateway là điểm vào duy nhất (Single Entrypoint) — vậy nếu Gateway bị sập thì sao?**
   - *Trả lời:* Đây là đánh đổi có chủ đích của mô hình Single Entrypoint để tập trung bảo mật và rate limiting. Vì Gateway của FinVault hoàn toàn stateless (trạng thái đếm rate limit nằm trên Redis, khóa ký nạp từ Docker secret), trong môi trường thực tế có thể chạy nhiều bản sao (replica) Gateway phía sau một Load Balancer (L4/L7) kèm health check `/health` để loại bỏ điểm lỗi đơn (SPOF). *(Nguồn: `gateway/src/app.ts`, `gateway/src/middlewares/rateLimiter.ts`)*
3. **Hỏi: Tại sao khi Redis chết, một số API trả 503 còn một số API vẫn cho qua?**
   - *Trả lời:* Đó là chính sách tách biệt Fail-Closed và Fail-Open trong `gateway/src/middlewares/rateLimiter.ts`. Nếu Redis sập mà cho qua các route Auth, PIN, confirm hay rút tiền, kẻ tấn công có thể lợi dụng để brute-force mật khẩu/PIN không giới hạn — nên buộc Fail-Closed (`503 SERVICE_UNAVAILABLE`). Ngược lại, các route đọc thông thường áp dụng Fail-Open kèm log cảnh báo để không làm tê liệt toàn hệ thống.
4. **Hỏi: Vì sao dùng thêm `x-gateway-token` (ES256, 60s) thay vì để mỗi service tự verify Access Token của client?**
   - *Trả lời:* Thứ nhất, theo nguyên tắc đặc quyền tối thiểu, các service nghiệp vụ không cần biết `ACCESS_TOKEN_SECRET` — chỉ cần public key của Gateway trong `finvault-internal-auth` để xác minh chữ ký bất đối xứng ES256. Thứ hai, nếu lộ khóa ở một service con, kẻ tấn công vẫn không thể tự ký giả token để gọi service khác. Thứ ba, loại bỏ cờ tĩnh `x-gateway-verified` dễ bị giả mạo header. *(Nguồn: `packages/finvault-internal-auth/src/index.ts`, `gateway/src/middlewares/sanitizeHeaders.ts`)*
5. **Hỏi: Tại sao Access Token hiện vẫn ký HS256 dùng chung giữa Auth và Gateway thay vì RS256/ES256?**
   - *Trả lời:* Nhóm thừa nhận đây là giới hạn kỹ thuật hiện tại (đã ghi rõ trong `FinVault_Tai_Lieu_Ky_Thuat_v2.docx` trang 9): chỉ Auth và Gateway dùng chung `ACCESS_TOKEN_SECRET` qua Docker secret, trong khi toàn bộ giao tiếp nội bộ đã dùng ES256 bất đối xứng. Hướng nâng cấp rõ ràng là chuyển Access Token sang ES256/RS256 và phát hành public key qua JWKS kèm `kid` để xoay khóa không gián đoạn.
6. **Hỏi: QR Login tránh việc hai điện thoại cùng quét một mã QR hoặc bị cướp phiên bằng cách nào?**
   - *Trả lời:* Khởi tạo lưu `nonce` (dành cho Mobile quét) tách biệt với `pollSecret` (chỉ trình duyệt Web giữ) trong Redis với TTL 120 giây. Khi Mobile xác nhận, Redis chạy một Lua script nguyên tử kiểm tra `status === 'PENDING'` và khớp `nonce`, nên chỉ thiết bị đầu tiên thành công, thiết bị thứ hai nhận `409 QR_ALREADY_PROCESSED`. Khi Web lấy được token qua `pollSecret`, key bị xóa ngay lập tức (`DEL`). *(Nguồn: `services/auth-service/src/services/qrLoginService.ts`)*

### 5.2. Dành cho Khoa (Wallet, Payment, Sổ cái, Saga, Đối soát — 6 câu)

1. **Hỏi: Vì sao FinVault không dùng giao dịch phân tán 2PC (Two-Phase Commit) giữa `payment-service` và `wallet-service`?**
   - *Trả lời:* 2PC yêu cầu điều phối viên giữ khóa DB trên nhiều cơ sở dữ liệu độc lập suốt thời gian gọi mạng, dễ gây nghẽn connection pool, suy giảm độ sẵn sàng khi một node chậm/rớt mạng và vi phạm tính lỏng lẻo của Microservices. Thay vào đó, FinVault dùng mô hình **Hold–Capture** (bước nghiệp vụ ngay trong `wallet-service`), **tách 3 pha ngoài DB transaction** (K16), **Idempotency** theo `referenceId` bất biến và **Transactional Outbox + Saga** để đạt nhất quán cuối cùng mà vẫn bảo toàn tiền 100%. *(Nguồn: `services/payment-service/src/services/p2p.service.ts`, `docs/k22-review-report.md`)*
2. **Hỏi: Nếu `wallet-service` sập ngay sau khi đã Hold tiền (hoặc sập khi đang Capture) thì tiền của người dùng có bị kẹt vĩnh viễn không?**
   - *Trả lời:* Không. Nếu sập ở bước Hold, `payment-service` giữ trạng thái `HOLD_CALLING` (không tự chuyển `FAILED`), sau khi hết lease 30 giây worker `recover()` gọi lại `createHold` với đúng `payment.holdId` lũy đẳng. Nếu sập ở bước Capture, worker `recover()` gọi `GET /api/wallets/transactions/lookup?referenceId=<holdId>`: nếu ví đã capture thì chốt `SUCCESS` mà không trừ lần 2, nếu ví chưa capture thì mới gọi lại. Nếu giao dịch không bao giờ được xác nhận, `wallet-hold.scheduler.ts` tự quét nhả hold khi quá `expiresAt` và hoàn lại hạn mức ngày. *(Nguồn: `services/payment-service/src/services/p2p.service.ts`, `services/wallet-service/src/jobs/wallet-hold.scheduler.ts`)*
3. **Hỏi: Cơ chế chống double-spend hoạt động thế nào khi gửi 20 yêu cầu song song?**
   - *Trả lời:* Có ba lớp bảo vệ: (1) ở `payment-service`, khóa duy nhất `(userId, idempotencyKey)` chặn tạo trùng đơn nếu bấm đúp; (2) ở `wallet-service`, `lockAndFetchWalletsTx` khóa bi quan `SELECT ... FOR UPDATE` theo `walletId` tăng dần để tuần tự hóa mọi lệnh rút/hold trên cùng ví và tránh deadlock; (3) ràng buộc DB kiểm tra số dư khả dụng `balance - heldBalance >= amount` và `CHECK` không âm với ví người dùng. Bài test K07 A1-Wallet (10/10 vòng × 20 luồng) đã chứng minh chỉ đúng 1/20 lệnh thành công. *(Nguồn: `services/wallet-service/src/services/ledger.service.ts`, `wallet-hold.service.ts`, `test-results.md` §4.8)*
4. **Hỏi: Vì sao bảng `LedgerEntry` phải là append-only (chỉ ghi thêm) mà không cho UPDATE/DELETE?**
   - *Trả lời:* Sổ cái là nguồn sự thật kiểm toán tài chính. Nếu cho phép sửa/xóa dòng cũ, khi xảy ra lệch số dư sẽ mất dấu vết ai chuyển, lúc nào, và có thể bị can thiệp gian lận. FinVault bảo vệ hai tầng: tước quyền `UPDATE/DELETE/TRUNCATE` của `wallet_user` (`init-db.sql`) và gắn trigger `prevent_ledger_mutation()` chặn ở nhân PostgreSQL. Mọi hoàn tiền đều ghi bút toán đảo mới với `transferType = REFUND`. *(Nguồn: `init-db.sql`, `services/wallet-service/prisma/migrations/20260912000000_convert_to_independent_wallet_ledger/migration.sql`)*
5. **Hỏi: Khi người dùng áp voucher giảm giá (hoặc giảm 100%), tiền ở đâu ra để tổng số dư hệ thống vẫn bằng không?**
   - *Trả lời:* Từ PR #104, `wallet-service` bổ sung ví hệ thống `PROMO` (`SystemWalletCode.PROMO`). Khi capture có `subsidyAmount > 0`, `moveMoneyWithSubsidyTxInternal` ghi đồng thời 3 chân bút toán trong cùng 1 `transactionId`: `DEBIT` ví người dùng phần `finalAmount`, `DEBIT` ví `PROMO` phần `subsidyAmount`, và `CREDIT` đủ `originalAmount` cho ví đích (`MERCHANT`/`SETTLEMENT`). Nếu giảm 100% (`finalAmount = 0`), hệ thống gọi `settlePromoOnly` chuyển 100% từ `PROMO` sang ví đích nên tổng hệ thống vẫn bằng không. *(Nguồn: `services/wallet-service/src/services/wallet-hold.service.ts`, `services/payment-service/src/services/payment.service.ts`)*
6. **Hỏi: Trong đối soát W4, tại sao khi phát hiện `BALANCE_DRIFT` hệ thống chọn sửa cache `Wallet.balance` thay vì ghi thêm bút toán đảo?**
   - *Trả lời:* Giả sử sổ cái đúng là 200.000đ nhưng cột cache `Wallet.balance` bị lỗi lệch thành 205.000đ. Nếu ghi thêm bút toán DEBIT 5.000đ vào sổ cái vốn đang đúng thì tổng sổ cái lại bị sai đi thành 195.000đ. Do đó W4 khóa anomaly và ví bằng `FOR UPDATE`, tính lại tổng sổ cái thật, kiểm tra đảm bảo số dư sổ cái vẫn đủ phủ `heldBalance` (nếu không trả `409 REPAIR_CONFLICTS_WITH_HOLDS`), rồi đồng bộ `Wallet.balance` về đúng tổng sổ cái với `transactionId = null` và lưu kiểm toán vào `AnomalyAdjustment`. *(Nguồn: `services/wallet-service/src/services/reconciliation.service.ts`, `TaiLieu/FinVault_Tai_Lieu_Ky_Thuat_v2.docx` trang 1–2)*

### 5.3. Dành cho Hữu (User, KYC, Merchant, Funding — 5 câu)

1. **Hỏi: Làm sao đảm bảo ảnh CCCD của người dùng không bị rò rỉ ra ngoài hoặc để lại file rác trên MinIO?**
   - *Trả lời:* Bucket `finvault-kyc` là private (không cho đọc ẩn danh). Mọi ảnh upload đều được `sharp` xác thực định dạng thật và nén lại thành JPEG sạch EXIF (tối đa 5 MiB). Để tránh file mồ côi khi crash giữa chừng, `kyc.service.ts` chèn bản ghi vào `storage_cleanup` *trước* khi gọi `PutObject`; chỉ khi DB commit thành công bằng optimistic lock `version` mới xóa khóa mới khỏi `storage_cleanup` và xếp ảnh cũ vào hàng đợi xóa. Khi xem ảnh, chỉ cấp Presigned URL có `Cache-Control: no-store`, TTL 900 giây và ghi audit log mỗi lượt Admin xem. *(Nguồn: `services/user-service/src/services/kyc.service.ts`, `storage.ts`)*
2. **Hỏi: Nếu VNPAY (hoặc payOS) gọi IPN trùng 20 lần cùng lúc cho một lệnh nạp tiền thì ví có bị cộng 20 lần không?**
   - *Trả lời:* Không. `TopupService` kiểm tra chữ ký HMAC-SHA512 (VNPAY) hoặc HMAC-SHA256 (payOS) và đối chiếu số tiền trước, sau đó dùng khóa duy nhất và cập nhật nguyên tử chuyển `PENDING -> PROCESSING -> APPROVED`. Phía `wallet-service` cũng nhận `topup.code` làm `referenceId` lũy đẳng (`@@unique([walletId, referenceId])`), nên dù gọi đồng thời hay duyệt thủ công đè lên IPN thì ví cũng chỉ cộng đúng một lần, các lần sau VNPAY nhận `RspCode: 02` (đã xác nhận). *(Nguồn: `services/payment-service/src/services/topup.service.ts`, `docs/week3-final-acceptance.md` V02/V03)*
3. **Hỏi: Khi rút tiền (`cash-out`) gọi sang ngân hàng bị timeout (`UNKNOWN`), tại sao không trả lại tiền ngay cho người dùng?**
   - *Trả lời:* Vì timeout không có nghĩa là ngân hàng chưa chuyển tiền; nếu tự release hold ngay thì người dùng vừa nhận tiền ở ngân hàng vừa tiêu tiếp tiền trong ví (thất thoát thật). Thay vào đó, `cashout.service.ts` giữ trạng thái `PAYOUT_PENDING`, trả `503 CASHOUT_PROCESSING`, và job `recoverCashouts` định kỳ gọi `POST /wallets/:userId/hold/extend` gia hạn hold rồi truy vấn lại kết quả từ nhà cung cấp bằng cùng `providerRef` bất biến. *(Nguồn: `services/payment-service/src/funding/services/cashout.service.ts`, `docs/week3-final-acceptance.md` C03/C13)*
4. **Hỏi: Làm sao ngăn kẻ gian sửa mã QR của cửa hàng A để tiền chuyển vào ví của mình?**
   - *Trả lời:* Payload QR gồm `version|merchantId|outletId|outletCode|issuedAt` được ký HMAC-SHA256 bằng secret nội bộ `MERCHANT_QR_SECRET` và kiểm tra bằng `timingSafeEqual` tại `merchant-service/src/services/qr.service.ts`. Khi khách hàng checkout tại `POST /api/payments/merchant/checkout`, `payment-service` từ chối mọi trường `merchantId` hay `destinationUserId` gửi tay từ client mà bắt buộc gọi nội bộ `POST /api/merchants/qr/resolve` để lấy đích nhận đã xác minh, đồng thời kiểm tra `active === true` và chặn tự thanh toán (`ownerId === userId`). *(Nguồn: `services/merchant-service/src/services/qr.service.ts`, `docs/k06-merchant-payment-contract.md`)*
5. **Hỏi: Nếu Merchant đang ở trạng thái `PENDING` hoặc vừa bị Admin từ chối (`REJECTED`) thì có nhận thanh toán hay tạo API key được không?**
   - *Trả lời:* Không. `merchant-service` chặn tạo outlet, sinh QR và cấp API key với `409 MERCHANT_NOT_APPROVED` nếu merchant chưa `APPROVED`. Lúc khách bấm `confirm` thanh toán QR, `payment-service` kiểm tra lại `GET /api/merchants/:id/active` bên ngoài DB transaction trước khi capture: nếu merchant đã bị `REJECTED` thì nhả hold và trả `409 MERCHANT_NOT_ACTIVE`. API key khi bị thu hồi (`revokedAt`) không còn xác thực được. *(Nguồn: `services/merchant-service/src/services/merchant-api-key.service.ts`, `docs/k06-merchant-payment-contract.md`)*

### 5.4. Dành cho Nguyên (Notification, Utilities, Frontend Web/Mobile — 6 câu)

1. **Hỏi: Nếu RabbitMQ gửi trùng cùng một thông điệp (redelivery) hoặc mất kết nối broker thì `notification-service` xử lý thế nào?**
   - *Trả lời:* Gói `finvault-events` và `notification-service` áp dụng Inbox Pattern: trước khi tạo thông báo, consumer chèn `(eventId, payloadHash)` vào bảng `NotificationInbox` trong cùng transaction DB. Nếu trùng `eventId` và khớp hash thì ACK bỏ qua, kết hợp ràng buộc `@@unique([eventId, userId])` trên `Notification` để đảm bảo không tạo thông báo thứ hai và không bắn trùng Socket.IO. Nếu broker tắt, các publisher giữ dòng Outbox ở `PENDING`, tự retry khi broker bật lại mà không mất sự kiện. *(Nguồn: `services/notification-service/src/services/financeEventsConsumer.ts`, `packages/finvault-events/src/consumer.ts`)*
2. **Hỏi: Vì sao Socket.IO không truyền thẳng Access Token JWT vào URL query mà phải xin `socket-ticket`?**
   - *Trả lời:* Query string dễ bị ghi lại nguyên văn trong log của reverse proxy, trình duyệt hoặc lịch sử mạng; nếu lộ JWT sống 15 phút, kẻ tấn công có thể gọi cả các API REST khác. Cơ chế `GET /api/notifications/socket-ticket` cấp chuỗi ngẫu nhiên 32 byte dùng đúng **một lần** (xóa ngay khi `consumeSocketTicket`), sống 60 giây, giới hạn 10 vé/phút/user và kiểm tra lại trạng thái thiết bị (`findActiveDevice`) trước khi cho vào room `userId`. *(Nguồn: `services/notification-service/src/socket.ts`)*
3. **Hỏi: Tại sao Frontend cấm dùng kiểu `number` của JavaScript cho số tiền?**
   - *Trả lời:* Kiểu `number` (IEEE 754 float 64-bit) gây sai số dấu phẩy động và mất độ chính xác vượt quá $2^{53}-1$, đồng thời dễ sinh bug ẩn khi ghép chuỗi/parse. Vì vậy từ hợp đồng OpenAPI đến `src/lib/money.ts`, toàn bộ số tiền VND đi qua JSON dưới dạng chuỗi (`"50000.00"`), mọi phép cộng/trừ/so sánh và định dạng hiển thị đều thực hiện trực tiếp bằng `BigInt` kèm `Intl.NumberFormat`, và được script tĩnh `check:pages` kiểm tra trên 24 trang. *(Nguồn: `PTPMHDV_Frontend/src/lib/money.ts`, `scripts/check-thin-pages.mjs`)*
4. **Hỏi: Khi người dùng chọn rồi đổi sang mã voucher khác ngay trước lúc bấm Thanh toán, Frontend xử lý Idempotency thế nào?**
   - *Trả lời:* Vì backend tính `requestHash` bao gồm cả `voucherCode`, nếu giữ nguyên `Idempotency-Key` cũ mà đổi mã voucher thì backend sẽ từ chối `422 IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD`. Do đó Frontend chỉ giữ nguyên key khi retry cùng payload (lỗi mạng không rõ kết quả), và tự sinh UUID `Idempotency-Key` mới mỗi khi người dùng chọn, đổi hoặc bỏ chọn voucher. *(Nguồn: `docs/voucher-api-contract.md` §2.4, `PTPMHDV_Frontend/src/test/voucher-checkout.test.tsx`)*
5. **Hỏi: Với tính năng đặt vé tàu/xe/phim mới (PR #106), làm sao chống người dùng sửa giá vé từ trình duyệt?**
   - *Trả lời:* `utilities-service` không nhận trường giá tiền từ client. `travelBookingService.ts` tra cứu lịch trình thật trong bảng `TravelSchedule` theo `(routeCode, kind, departDate)`, kiểm tra ghế trống từ các booking đang hoạt động, tự nhân đơn giá với số ghế trên server rồi mới gửi `amount` sang `payment-service` tạo thanh toán. *(Nguồn: `services/utilities-service/src/services/travelBookingService.ts`, `travelCatalogService.ts`)*
6. **Hỏi: Nếu nhà cung cấp nạp điện thoại mô phỏng báo lỗi sau khi ví đã trừ tiền thì tiền của khách có bị mất không?**
   - *Trả lời:* Không. Sau khi nhận `payment.succeeded`, `utilities-service` gọi nhà cung cấp bằng `orderId` lũy đẳng. Nếu gặp lỗi mạng/timeout thì giữ trạng thái `PROVIDER_PENDING` để `recoveryService` hỏi lại trạng thái (không tự hoàn tiền sớm). Nếu nhà cung cấp xác nhận lỗi 4xx vĩnh viễn, `utilities-service` chuyển đơn sang `REFUND_REQUESTED`, gọi `POST /api/payments/:id/refund` kích hoạt Refund Saga của Khoa, và khi nhận lại sự kiện `payment.refunded` thì chốt `REFUNDED` rồi bắn thông báo `utility.order_refunded`. *(Nguồn: `services/utilities-service/src/services/orderService.ts`, `fulfillmentService.ts`, `docs/presentation/test-results.md` §4.6)*

### 5.5. Câu hỏi chung cho cả nhóm (5 câu)

1. **Hỏi: Những bài kiểm thử nào đã FAIL trong lần chạy mới nhất và nguyên nhân là gì?**
   - *Trả lời:* Trong lần chạy ngày 27/12/2026 trên `origin/main` (`836a29e` / `a41f83e`), nhóm ghi nhận trung thực 4 nhóm FAIL đều do thiếu đồng bộ test/lint sau các PR cuối kỳ chứ không phải lỗi sai lệch số dư: (1) Harness K20 (`k20-shared.mjs`) và mock `refreshTokenFamily.test.ts` của `auth-service` chưa cập nhật sau PR #97 (bắt buộc `phone` và `@gmail.com` khi signup, đổi `findUnique` thành `findFirst`); (2) 2 test mock ở `wallet-route-ownership.test.ts` và `voucher-lifecycle.integration.test.ts` thiếu hàm `promoSettle`/`settlePromoOnly` mới thêm ở PR #104; (3) `npm run check` Frontend vướng 8 lỗi ESLint trong `apps/mobile/` và 2 test cũ ở `tests/contracts.test.ts` chưa cập nhật chuẩn hóa họ tên in hoa không dấu sau PR #98; (4) một số bài test DB chạy song song không bật `--test-concurrency=1` gây nhiễu phép kiểm tổng số dư toàn cục. *(Nguồn: `docs/presentation/test-results.md` §4–§8)*
2. **Hỏi: FinVault có kết nối ngân hàng thật hay đạt chuẩn pháp lý/bảo mật tài chính (NHNN, PCI DSS) không?**
   - *Trả lời:* Không. FinVault là đồ án học tập mô phỏng ví điện tử. Các cơ chế lõi về kiến trúc phân tán (sổ cái kép, khóa bi quan, Hold–Capture, Outbox/Inbox, Saga hoàn tiền, ES256 Gateway Token, Rate Limit Redis, MinIO private signed URL) là chạy thật trên Docker/PostgreSQL/RabbitMQ/Redis; còn ngân hàng rút tiền, nhà mạng, lịch tàu/xe/phim, duyệt KYC thủ công và chữ ký IPN thử nghiệm là mô phỏng/sandbox nội bộ. Hạn mức KYC 0/1/2 chỉ là con số minh họa học tập. *(Nguồn: `TaiLieu/FinVault_Tai_Lieu_Ky_Thuat_v2.docx` trang 6–7, 15)*
3. **Hỏi: Tại sao nhóm dùng một container PostgreSQL nhưng tách 8 database và 8 role thay vì 8 container PostgreSQL riêng?**
   - *Trả lời:* Để tối ưu RAM/CPU khi chạy toàn bộ 16 container trên máy cá nhân bằng một lệnh `docker compose up`, trong khi vẫn thực thi nghiêm kỷ luật **Database-per-Service** và **Least Privilege** ở mức logic: `init-db.sql` tạo 8 database độc lập, 8 user riêng (`auth_user`, `wallet_user`...) và `REVOKE CONNECT` chéo nhau. Khi triển khai production, chỉ cần đổi biến `DATABASE_URL` để tách từng service sang cụm PostgreSQL vật lý riêng mà không sửa code nghiệp vụ. *(Nguồn: `init-db.sql`, `docker-compose.yml`)*
4. **Hỏi: Hệ thống hiện mở rộng ngang (horizontal scaling) được đến đâu và còn điểm nghẽn nào?**
   - *Trả lời:* API Gateway, các service REST và các worker Outbox/Refund (dùng `FOR UPDATE SKIP LOCKED` và lease) đều sẵn sàng chạy nhiều instance. Tuy nhiên vẫn còn hai giới hạn cục bộ cần nâng cấp nếu chạy đa instance thật: (1) bộ lưu `issuedTickets`/`usedTickets` của `notification-service/src/socket.ts` và `qrResolveBuckets` của `merchant-service/src/routes/merchantRoute.ts` đang nằm trong `Map` bộ nhớ RAM (cần chuyển lên Redis + Socket.IO Redis Adapter); (2) toàn bộ 8 DB đang dùng chung một máy chủ PostgreSQL. *(Nguồn: `services/notification-service/src/socket.ts`, `services/merchant-service/src/routes/merchantRoute.ts`)*
5. **Hỏi: Nếu có thêm 2 tuần hoàn thiện trước khi bàn giao production-like, nhóm sẽ ưu tiên làm gì trước?**
   - *Trả lời:* Ưu tiên theo đúng thứ tự rủi ro: (1) Đồng bộ lại 4 nhóm test/lint bị đỏ (harness K20, mock PR #97/#104, 8 lỗi lint Mobile, gắn `--test-concurrency=1` cho test DB) và bật GitHub Actions CI chặn merge khi đỏ; (2) Cấu hình URL HTTPS công khai để nghiệm thu `H20` VNPAY/payOS sandbox thật; (3) Chuyển Access Token sang bất đối xứng có JWKS/`kid` và đưa Socket.IO ticket lên Redis.

---

## 6. Bảng "Lệch giữa tài liệu và code" (Mục F)

| # | Chủ đề | Tài liệu nói (file) | Code thực tế (file) | Dùng trong slide | Ghi chú |
|---:|---|---|---|---|---|
| 1 | Phạm vi tuần & số lượng service trong README | `README.md` (Backend): tiêu đề "(Tuần 1 - Tuần 3)", ghi "Cụm gồm 8 API (Gateway và 7 service)", liệt kê thiếu `utilities-service`. | `docker-compose.yml` & `init-db.sql`: có **Gateway + 8 microservice** (`auth`, `user`, `merchant`, `wallet`, `payment`, `notification`, `admin`, `utilities`), đã qua Tuần 4–6+ (voucher, PROMO, payOS, đặt vé). | **Dùng code** (Gateway + 8 service). | README Backend đã cũ so với `origin/main` (`836a29e`). |
| 2 | Proxy `/api/utilities` tại Gateway | `README.md` (§12): ghi proxy `/api/utilities` chuyển tiếp sang **`payment-service`**. | `gateway/src/app.ts:98`: `createServiceProxy('/api/utilities', env.services.utilities)` → chuyển sang **`utilities-service:3008`**. | **Dùng code** (`utilities-service:3008`). | Lệch kiến trúc lớn nếu đọc README mà không kiểm tra code. |
| 3 | Claim `kycTier` trong Gateway Token (M17) | `README.md` (§6, §12) và comment trong `gateway/src/middlewares/authenticate.ts`: ghi đã bỏ claim `kycTier` khỏi Gateway Token. | `gateway/src/utils/gatewayToken.ts:62` vẫn ký mặc định `kycTier: 0` và `packages/finvault-internal-auth/src/index.ts:44` vẫn bắt buộc kiểm tra `kycTier` trong `[0..2]`; tuy nhiên `wallet-service/src/controllers/wallet.controller.ts:43` đã đọc `wallet.kycTier` từ DB (không tin token). | **Dùng code** (nói rõ `Wallet.kycTier` là nguồn sự thật, token vẫn giữ `kycTier=0` để tương thích verifier). | Tránh khẳng định sai là đã xóa hoàn toàn claim khỏi JWT. |
| 4 | Ví hệ thống (`SystemWalletCode`) | `docs/week3-final-acceptance.md` và `FinVault_Tai_Lieu_Ky_Thuat_v2.docx` (trang 28): chỉ nêu 4 mã `MAIN`, `FEE`, `CLEARING_TOPUP`, `SETTLEMENT`. | `services/wallet-service/prisma/schema.prisma:42` và migration `20261226100000` (PR #104): có **5 mã**, bổ sung **`PROMO`** kèm cột `WalletHold.subsidyAmount` và route `/system/promo-settle`, `/system/promo-refund`. | **Dùng code** (đủ 5 ví hệ thống gồm `PROMO`). | Thay đổi lớn sau tài liệu Tuần 4. |
| 5 | Chiết khấu 3% nạp điện thoại & đặt vé tàu/xe/phim | `FinVault_Tai_Lieu_Ky_Thuat_v2.docx` (trang 7, 29): ghi "chiết khấu 3% là số giả lập", chưa có tính năng đặt vé tàu/xe/phim. | PR #105 (`0901832`) **đã bỏ chiết khấu 3%** mặc định (mọi giảm giá qua Voucher); PR #106 (`836a29e`) bổ sung đặt vé Bus/Train/Movie tính giá trên server (`TravelSchedule`, `TravelBooking`, `services/utilities-service/src/routes/utilityRoute.ts`). | **Dùng code** (bỏ chiết khấu 3%, thêm đặt vé tính giá server). | Đã kiểm chứng trên `utilities-service` 51/51 test PASS. |
| 6 | Kênh nạp/rút tiền (`funding`) | `FinVault_Tai_Lieu_Ky_Thuat_v2.docx` (trang 7, 25): chỉ nêu VNPAY và Mock Payout Bank. | PR #100 (`3845fd8`) bổ sung **payOS** VietQR top-up (`POST /api/funding/payos/webhook`) và `payos-payout.client.ts` trong `services/payment-service/src/funding/`. | **Dùng code** (VNPAY + payOS + Mock Payout). | `gateway/src/middlewares/authenticate.ts:39` đã whitelist `/api/funding/payos/webhook`. |
| 7 | Danh sách endpoint Auth, User, Merchant | `FinVault_Tai_Lieu_Ky_Thuat_v2.docx` (Bảng 8, trang 25): ghi `/api/auth/sign-up`, `/api/auth/sign-in`, `PATCH /api/users/me`, `POST /api/merchants`, `GET /api/merchants/:id/qr`. | Code thực tế: `/api/auth/signup`, `/api/auth/signin` (không gạch nối); `userRoute.ts` không có `PATCH /api/users/me` (dùng `PUT /api/users/:id` hoặc `PUT /api/users/by-auth/:authUserId`); `merchantRoute.ts` dùng `POST /api/merchants/register` và `GET /api/merchants/:id/outlets/:outletId/qr`. | **Dùng code** (đúng đường dẫn thực tế). | Cũng không chép bất kỳ lỗi chính tả tài liệu cũ nào (`/api/paymenst`, `BLANCE_DRIFT`, `user.kyc_update`, `wallet.event.notificatio`). |
| 8 | Endpoint Admin Voucher | `docs/voucher-api-contract.md` (§4.2): đặc tả 5 endpoint (`GET /`, `POST /`, `PATCH /:id/status`, `PATCH /:id`, `GET /:id`). | `services/payment-service/src/routes/admin-voucher.routes.ts`: hiện triển khai **3 endpoint** (`POST /`, `GET /`, `PATCH /:id/status`). | **Dùng code** (không hứa hẹn 2 endpoint chưa cài). | Contract viết trước Đợt 3, chưa cập nhật lại sau triển khai. |
| 9 | Định dạng Error Envelope & Mã lỗi Idempotency | `FinVault_Tai_Lieu_Ky_Thuat_v2.docx`: trang 26 ghi `{ code, message, traceId }`; trang 14 ghi trùng key khác payload trả `409 IDEMPOTENCY_KEY_REUSED`. | Code thực tế (`gateway`, `payment-service`, `finvault-internal-auth`): trả `{ success: false, error: { code, message }, requestId }`; trùng `Idempotency-Key` khác payload trả **`422 IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD`**. | **Dùng code** (`422` và envelope chuẩn `{ success, error, requestId }`). | Khớp với `packages/api-contract/openapi.yaml` của Frontend. |
| 10 | Sự kiện RabbitMQ & Trạng thái binding | `FinVault_Tai_Lieu_Ky_Thuat_v2.docx` (Bảng 9, trang 27) và `docs/week3-final-acceptance.md` (06/11): ghi `payment.refunded`, `utility.order_*`, `user.kyc_reviewed`, `funding.cashout_*` chưa có schema hoặc chưa được bind. | `packages/finvault-events/src/schemas.ts` đã đăng ký đủ **14 sự kiện** (gồm cả `payment.refunded`, `utility.order_succeeded/failed/refunded`, `user.kyc_reviewed`, `funding.cashout_completed/failed`) và `notification-service/src/services/financeEventsConsumer.ts:20-34` đã bind đủ 13 sự kiện (cộng `wallet.limit_exceeded` trong schema). | **Dùng code** (14 schema đăng ký, 13 binding ở notification). | Sự kiện đã được hoàn thiện sau mốc 06/11. |
| 11 | Tên database & Trigger sổ cái | `FinVault_Tai_Lieu_Ky_Thuat_v2.docx` (trang 8–9) ghi `auth_db`, `wallet_db`...; `README.md` (§4) và `init-db.sql` ghi trigger `prevent_ledger_modification()`. | `init-db.sql` và `docker-compose.yml` dùng tên `auth_service`, `wallet_service`... (`*_service`); migration tạo bảng `LedgerEntry` (`20260912000000`) cài hàm trigger tên **`prevent_ledger_mutation()`** (trigger `LedgerEntry_append_only`). | **Dùng code** (`*_service`, `prevent_ledger_mutation()`). | `init-db.sql` chạy trước Prisma migrate nên nhánh `IF EXISTS LedgerEntry` không gắn trigger lúc khởi tạo DB rỗng. |
| 12 | `AdminDashboardCache` và tổng hợp Admin | `FinVault_Tai_Lieu_Ky_Thuat_v2.docx` (trang 29): ghi `AdminDashboardCache` cộng dồn từ sự kiện. | `services/admin-service/src/services/dashboardService.ts`: không có bảng cache sự kiện; truy vấn trực tiếp HTTP sang `user-service` và `merchant-service` kèm `AuditService.getStats()`. | **Dùng code** (truy vấn HTTP tổng hợp trực tiếp). | Khớp với `admin-service` 20/20 test PASS. |
| 13 | Enum trạng thái Payment & Reconciliation Anomaly | Một số tài liệu cũ chỉ nhắc 4–5 trạng thái Payment hoặc chỉ nhắc `BALANCE_DRIFT`. | `payment-service/prisma/schema.prisma`: **9 `PaymentStatus`** (`PENDING`, `PROCESSING`, `SUCCESS`, `FAILED`, `REFUNDED`, `REFUNDING`, `REFUND_FAILED`, `CANCELLED`, `EXPIRED`); `wallet-service/prisma/schema.prisma`: DB lưu `BALANCE_DRIFT_QUICK` / `BALANCE_DRIFT_FULL`, tầng API `formatAnomaly` chuẩn hóa thành `type: "BALANCE_DRIFT"` kèm `detail.mode`. | **Dùng code** (đủ 9 `PaymentStatus`, chuẩn hóa `BALANCE_DRIFT`). | Khớp với `docs/k01-wire-contract-wallet-payment.md`. |
| 14 | Hạn mức KYC (`LimitPolicy`) | `FinVault_Tai_Lieu_Ky_Thuat_v2.docx` (trang 15): Cấp 0 (`200k/500k/2M`), Cấp 1 (`10M/20M/100M`), Cấp 2 (`50M/100M/500M`), ghi rõ là minh họa học tập. | `services/wallet-service/prisma/migrations/20261025143000_add_limit_policy_and_usage/migration.sql`: **Khớp hoàn toàn** ba mức trên; `wallet.routes.ts:22` vẫn còn comment `TODO(kycTier)` cũ dù `LimitService` đã chạy thật. | **Dùng code** (khớp số liệu minh họa học tập; không gán mác quy định NHNN). | Chỉ ra comment `TODO` cũ ở `wallet.routes.ts` đã lỗi thời. |

---

## 7. Rủi ro cần nói thật khi hỏi đáp (từ test FAIL & NOT_RUN)

1. **K20 E2E Acceptance & Framework (`npm run test:framework`, `npm run acceptance -- all`) đang FAIL trên `origin/main` (`836a29e`):** Do `tests/acceptance/k20/k20-shared.mjs` vẫn đăng ký tài khoản seed bằng `@demo.vn` không có `phone`, bị từ chối bởi validation mới từ PR #97 (`c3a1169`), dẫn đến sai lệch fixture `-1.650.000 VND`.
2. **Mock unit/integration test lỗi thời sau PR #97, #98 và #104:**
   - `auth-service`: 8/26 test FAIL (`refreshTokenFamily.test.ts` mock `findUnique` thay vì `findFirst`; `gateway.test.ts` gặp Fail-Closed 503 khi không mock Redis ready).
   - `wallet-service`: 1 test FAIL (`wallet-route-ownership.test.ts` thiếu mock `promoSettle`/`promoRefund`).
   - `payment-service`: 1 test FAIL (`voucher-lifecycle.integration.test.ts` đơn 0đ thiếu mock `settlePromoOnly`).
   - `PTPMHDV_Frontend`: 2/115 Node test FAIL (`tests/contracts.test.ts` kỳ vọng họ tên có dấu/thường và trường `address` cũ).
3. **Frontend `npm run check` FAIL ở bước ESLint của `apps/mobile/`:** 8 lỗi lint nằm toàn bộ trong `apps/mobile/` (`metro.config.js`, `MobileNavigator.tsx`, `AdminScreen.tsx`, `MerchantScreen.tsx`, `UtilitiesScreen.tsx`); riêng Web (`src/`) không có lỗi lint, `check:pages`/`typecheck`/`build`/Vitest 289/289 đều PASS.
4. **Thiếu cô lập chạy tuần tự và server ví ngoài ở một số bài test Backend:** `wallet-service` và `payment-service` chạy `tsx --test tests/*.test.ts` song song trên cùng DB nên 2 bài kiểm tổng số dư toàn hệ thống (`K07 K17`, `K13-11`) bị nhiễu bởi file test chạy cùng lúc; 4 bài `k07-regression-a2-a4-refund.test.ts` cần tiến trình `wallet-service` ngoài trên cổng 3104.
5. **Hạng mục `NOT_RUN` / chưa nghiệm thu thực tế:** Chưa chạy VNPAY/payOS sandbox thật với public HTTPS IPN (`H20`), chưa chạy lại load test k6 trên `836a29e` (trích số liệu 24/11/2026), chưa chạy diễn tập demo live trên `836a29e`, và 2 bài integration test cần broker RabbitMQ live bị `skip` trong bộ unit test (`finvault-events`, `notification-service`).

---

## 8. Bảng thuật ngữ kỹ thuật (15 mục)

| # | Thuật ngữ | Giải thích ngắn gọn trong ngữ cảnh FinVault |
|---:|---|---|
| 1 | **Database-per-Service** | Mỗi microservice sở hữu cơ sở dữ liệu và tài khoản DB riêng (`8 DB + 8 role`), cấm truy vấn chéo bảng giữa các dịch vụ. |
| 2 | **Zero-Trust Internal Network** | Mạng nội bộ không mặc định tin tưởng request; mỗi service phải tự xác minh chữ ký ES256 (`x-gateway-token`) hoặc khóa nội bộ (`x-internal-key`). |
| 3 | **Single Entrypoint (API Gateway)** | Mọi truy cập từ bên ngoài buộc đi qua một cổng duy nhất (`:3000`) để gom xác thực, làm sạch header, rate limit và định tuyến. |
| 4 | **Double-Entry Append-Only Ledger** | Sổ cái bút toán kép chỉ ghi thêm (`LedgerEntry`): mỗi giao dịch tạo cặp DEBIT/CREDIT bằng nhau, cấm `UPDATE`/`DELETE` bằng quyền DB và trigger. |
| 5 | **Hold – Capture – Release** | Tách giao dịch thành tạm giữ hạn mức khả dụng (`heldBalance`), trừ tiền thật (`capture`), hoặc giải tỏa tiền (`release`) khi hủy/hết hạn. |
| 6 | **Pessimistic Locking (`SELECT ... FOR UPDATE`)** | Khóa hàng DB theo thứ tự `walletId` tăng dần suốt transaction để tuần tự hóa thao tác trên cùng ví, chặn double-spend và deadlock. |
| 7 | **Idempotency (`Idempotency-Key` + `requestHash`)** | Gọi lại cùng yêu cầu nhiều lần chỉ tác động một lần (`replayed: true`); dùng lại cùng key nhưng đổi dữ liệu bị từ chối `422`. |
| 8 | **Transactional Outbox** | Ghi dữ liệu nghiệp vụ và bản ghi sự kiện (`OutboxEvent`) trong cùng một transaction DB, worker riêng sẽ đọc và phát lên RabbitMQ. |
| 9 | **Inbox Pattern (Idempotent Consumer)** | Bên nhận lưu `eventId` + `payloadHash` vào bảng Inbox (`UNIQUE`) trong cùng transaction xử lý để triệt tiêu thông điệp gửi trùng từ broker. |
| 10 | **Orchestrated Saga (Refund Saga)** | Chuỗi bước bù trừ không khóa phân tán: chuyển `REFUNDING` → ghi Outbox → worker gọi ví hoàn tiền → chốt `REFUNDED` hoặc `REFUND_FAILED`. |
| 11 | **Eventual Consistency** | Dữ liệu giữa các service không đồng bộ tức thì trong một khóa DB chung mà hội tụ về trạng thái nhất quán sau khi sự kiện/worker xử lý xong. |
| 12 | **Step-up Authentication (`transactionToken`)** | Yêu cầu xác thực cấp hai (PIN 6 số) ngay trước thao tác tiền tệ để cấp token ES256 sống 60s gắn cứng `paymentId`, `amount` và `jti` dùng một lần. |
| 13 | **Refresh Token Family** | Gắn các Refresh Token xoay vòng vào cùng `familyId`; nếu token đã thu hồi bị dùng lại, hệ thống thu hồi cả gia đình phiên để chặn đánh cắp. |
| 14 | **Fail-Closed vs. Fail-Open** | Khi Redis rate limiter gặp sự cố: chặn yêu cầu nhạy cảm (`503` — Fail-Closed) để chống brute-force, nhưng vẫn cho qua yêu cầu đọc (Fail-Open). |
| 15 | **Keyset (Cursor) Pagination** | Phân trang sổ cái bằng con trỏ mã hóa `base64url({ createdAt, id })` giúp tốc độ ổn định và không bị nhảy/trùng dòng khi có bút toán mới. |

---

## 9. Kết quả Tự kiểm trước khi Commit (Mục G)

### G.1. Xác minh lại 12 khẳng định kỹ thuật ngẫu nhiên (3 khẳng định/thành viên) trực tiếp trên mã nguồn `origin/main`

| # | Thành viên | Khẳng định kỹ thuật trên slide | Nguồn mã nguồn mở lại kiểm chứng | Kết quả |
|---:|---|---|---|---|
| 1 | Đạt | Rate limiter Lua giới hạn 120 req/phút/IP, 10 req/phút/user nhạy cảm và Fail-Closed `503` với Auth/PIN khi Redis lỗi | `gateway/src/middlewares/rateLimiter.ts:30,101-102,116` | **ĐÚNG** |
| 2 | Đạt | `PinService.verifyPin` khóa dòng `UserPin` bằng `SELECT ... FOR UPDATE`, sai 5 lần khóa 30 phút | `services/auth-service/src/services/pinService.ts:8-9,66` | **ĐÚNG** |
| 3 | Đạt | QR Login đặt Redis TTL 120 giây và xóa key (`DEL`) ngay khi Web poll nhận trạng thái `APPROVED` | `services/auth-service/src/services/qrLoginService.ts:9,50,94,132` | **ĐÚNG** |
| 4 | Khoa | `wallet-service` có 5 mã ví `SYSTEM`: `SETTLEMENT`, `FEE`, `CLEARING_TOPUP`, `MAIN`, `PROMO` | `services/wallet-service/prisma/schema.prisma:42-48` | **ĐÚNG** |
| 5 | Khoa | `P2pService` cấp `workerLeaseUntil` 30 giây và trả `422 IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD` khi lệch `requestHash` | `services/payment-service/src/services/p2p.service.ts:71,106,280` | **ĐÚNG** |
| 6 | Khoa | Đối soát W4 chặn sửa cache với `409 REPAIR_CONFLICTS_WITH_HOLDS` nếu số dư sổ cái nhỏ hơn `heldBalance` | `services/wallet-service/src/services/reconciliation.service.ts:539-541` | **ĐÚNG** |
| 7 | Hữu | `kyc.service.ts` kiểm định ảnh tối đa 5 MiB bằng `sharp` và ghi `storageCleanup.createMany` trước khi gọi `storage.put` | `services/user-service/src/services/kyc.service.ts:13,31,34` | **ĐÚNG** |
| 8 | Hữu | `merchant-api-key.service.ts` chỉ lưu mã băm SHA-256 + prefix 8 ký tự và xác minh bằng `timingSafeEqual` | `services/merchant-service/src/services/merchant-api-key.service.ts:6,24,49` | **ĐÚNG** |
| 9 | Hữu | `CashOutService` tạo `holdRef = cashout_${id}`, giữ `PAYOUT_PENDING` khi bank không rõ và gọi `wallet.extendHold` khi recover | `services/payment-service/src/funding/services/cashout.service.ts:30,282,295,305` | **ĐÚNG** |
| 10 | Nguyên | `financeEventsConsumer.ts` bind 13 loại sự kiện trên `finvault.events`; `socket.ts` giới hạn 10 ticket/phút/user, TTL 60 giây | `services/notification-service/src/services/financeEventsConsumer.ts:21-35`, `socket.ts:16,18,54,71` | **ĐÚNG** |
| 11 | Nguyên | `travelBookingService.ts` tính giá từ bảng `TravelSchedule` trên server bằng `BigInt(route.price) * BigInt(effectiveSeatCount)` | `services/utilities-service/src/services/travelBookingService.ts:152,178,187` | **ĐÚNG** |
| 12 | Nguyên | Frontend `axios.ts` đọc `accessToken` từ `useAuthStore` (RAM) và kiểm `original._owner !== before.user?.id` trước khi replay 401 | `PTPMHDV_Frontend/src/lib/axios.ts:2,23-27,50-52` | **ĐÚNG** |

### G.2. Đối chiếu mọi con số trên slide với `test-results.md` và tài liệu nguồn
- **Backend static:** `12/12 PASS` (`11 build/typecheck` + `1 AST guard:transactions` quét `58` file `.ts`, `38` khối `prisma.$transaction`, `0` vi phạm) → khớp `test-results.md` §2.
- **Packages:** `finvault-internal-auth` `4/0/0`, `finvault-events` `17/0/1` (tổng `21/0/1`) → khớp `test-results.md` §3.
- **6 services xanh:** `gateway` `52` + `user` `32` + `merchant` `38` + `notification` `98` (1 skip) + `admin` `20` + `utilities` `51` = **`291` pass / `0` fail / `1` skip** → khớp `test-results.md` §4.1–§4.6.
- **`payment-service` K16 tuần tự:** `35/0/0` PASS; `DB transaction` `8–15 ms` (log thực tế) và `8–23 ms` (`docs/k22-review-report.md` 16/11/2026) → khớp `test-results.md` §4.9 & §7.
- **3 services có FAIL:** `auth` (`18/8/0`) + `wallet` (`85/2/0`) + `payment` (`146/6/2`) = **`249` pass / `16` fail / `2` skip** → khớp `test-results.md` §4.7–§4.9.
- **K20 Framework & E2E:** `test:framework` `1/3/0` + `acceptance -- all` `0/5/0` = `1/8/0` → khớp `test-results.md` §5.
- **Frontend:** `check:pages` `24` file (`0` lỗi), `typecheck` PASS, `build` `1.90s` PASS, Vitest `289/289` (`36/36` file) PASS, `contract:lint` valid (`203` warnings), `lint` `8` errors Mobile + `16` warnings, Node tests `113/2/0` → khớp `test-results.md` §6.
- **Load test k6 (số liệu cũ `24/11/2026`, chưa đo lại):** `50 VU / 5 phút`, `390` HTTP req, `130/130` GD, `0%` lỗi, `0` mã `429`, p95 checkout `69,35 ms`, p95 confirm `97,58 ms` → khớp `tests/acceptance/README.md` và `test-results.md` §7.

### G.3. Quét bí mật / dữ liệu nhạy cảm
- Đã quét cả `PTPMHDV-slides-content.md` và `test-results.md` với các từ khóa `password`, `secret`, `token=`, `Bearer `, `PIN`, `.env`, `DATABASE_URL`, `VNP_`, `PAYOS_` cùng regex JWT/PEM/URI.
- **Kết quả:** `0` giá trị bí mật thật, `0` JWT thật, `0` chuỗi kết nối DB/Redis/RabbitMQ thật, `0` khóa VNPAY/payOS thật. Các lần xuất hiện của `secret`, `Bearer `, `PIN`, `DATABASE_URL` chỉ là tên biến/thuật ngữ kỹ thuật trong mô tả cơ chế.

### G.4. Kiểm tra thời lượng, cấu trúc 7 trường, độ dài chữ & Mermaid
- **Tổng thời lượng:** `18` slide, tổng đúng **`20,0 phút`** (`<= 20 phút`).
- **Đủ 7 trường mỗi slide:** `18/18` slide đều đủ tiêu đề, người nói/thời gian, ý chính (4 gạch đầu dòng), hình minh họa, lời thuyết trình, nguồn, độ tin cậy.
- **Độ dài tiêu đề & ý chính (≤ 12 từ):** Đã phát hiện ở lần rà soát đầu có 61 dòng vượt 12 từ → **đã rút gọn và kiểm lại bằng script đạt `0` vi phạm**.
- **Mermaid:** `14` sơ đồ dùng đúng các loại được hỗ trợ (`flowchart LR/TD`, `sequenceDiagram`, `stateDiagram-v2`), các nhãn có ký tự đặc biệt đã bọc dấu ngoặc kép; công cụ CLI `mmdc` không cài trên máy → kiểm dựng hình bằng `mmdc`: **`NOT_RUN`**.

### G.5. Kiểm tra `git status` hai repo
- Xác nhận trước Commit 2: `PTPMHDV_Frontend` sạch hoàn toàn (`git status --short` rỗng); `PTPMHDV_Backend` chỉ có thư mục `docs/presentation/` (`test-results.md` đã commit lần 1, `PTPMHDV-slides-content.md` cho commit lần 2), không sửa bất kỳ file code/test/config/migration/`.env`/`secrets/` nào và đã gỡ bỏ `git worktree` tạm.
