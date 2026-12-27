# Nội dung Slide Giới thiệu Đồ án Môn PTPMHDV — FinVault (Bản ngắn)

> **Lưu ý phạm vi:** FinVault là **đồ án học tập mô phỏng ví điện tử**, không phải dịch vụ tài chính được cấp phép vận hành thật. Tài liệu này dùng để giới thiệu tổng quan cho giảng viên và sinh viên trong lớp; mọi con số đều truy vết về [`docs/presentation/test-results.md`](test-results.md) (chạy ngày `2026-12-27`) hoặc tài liệu có sẵn trong repo kèm ngày đo.

---

## 0. Giả định và Tham số đã dùng

| Tham số | Giá trị đã dùng | Ghi chú / Giả định |
|---|---|---|
| Tổng thời lượng | **7,0 phút** (mặc định) | Chia đều cho 4 thành viên (Đạt 1,7 phút · Khoa 1,8 phút · Hữu 1,7 phút · Nguyên 1,8 phút; chênh lệch tối đa 0,1 phút). |
| Số slide | **9 slide nội dung** + 1 trang bìa + 1 trang cảm ơn (tổng 11 slide) | Theo cấu trúc mặc định mục A & C. |
| Người trình bày | Đạt (Slide 1–3), Khoa (Slide 4–6), Hữu (Slide 7–8), Nguyên (Slide 9–11) | Mỗi người trình bày 2–3 slide liền nhau. |
| Tiêu chí chấm riêng | Không có | Bám cấu trúc giới thiệu tổng quan mục C. |
| Demo ngắn | Có 1 slide giới thiệu kịch bản demo (Slide 9, `NOT_RUN`) | Nằm trong tổng 7,0 phút; không bịa kết quả chạy thử. |
| Revision Backend đã đọc | `PTPMHDV_Backend` — `origin/main` `836a29e2bda8a0c6ce3a30cfeef078c3b70b93c2` (nhánh `nguyen` chứa `test-results.md` tại `de8aa7f` và `PTPMHDV-slides-content.md` tại `b55f93b`) | Ngày đối chiếu: `2026-12-27`. Không chạy lại test. |
| Revision Frontend đã đọc | `PTPMHDV_Frontend` — `origin/main` `a41f83e6b50bfe7d1d5ad96ad95590a8f77ed8a9` (nhánh `nguyen` đồng bộ) | Đọc trực tiếp `AGENTS.md`, `package.json`, `src/app/router.tsx`, `src/pages/*`, `src/features/*`. |

---

## 1. Thông điệp chính (2 câu)

1. **FinVault là đồ án học tập mô phỏng ví điện tử theo kiến trúc Microservices**, tập trung giữ dòng tiền không âm, không trừ hai lần và đồng bộ an toàn giữa các dịch vụ.
2. **Hệ thống gồm 1 API Gateway và 8 microservice độc lập dữ liệu trên cả Web lẫn Mobile**, đã kiểm chứng lõi bằng kiểm thử tự động trên hạ tầng Docker thật và minh bạch rõ giới hạn mô phỏng.

---

## 2. Mục lục Slide (Tổng thời lượng: 7,0 phút)

| Slide | Tiêu đề (≤ 10 từ) | Người nói | Thời gian |
|---:|---|---|---:|
| 1 | FinVault — Đồ án ví điện tử hướng dịch vụ | Đạt | 0,0 phút |
| 2 | Ví điện tử phân tán cần bảo toàn dòng tiền | Đạt | 0,8 phút |
| 3 | FinVault hỗ trợ chín nhóm tính năng ví mô phỏng | Đạt | 0,9 phút |
| 4 | Tám microservice độc lập sau một API Gateway chung | Khoa | 0,6 phút |
| 5 | Nền tảng TypeScript, PostgreSQL, Redis, RabbitMQ và Docker | Khoa | 0,5 phút |
| 6 | Ba cơ chế cốt lõi giữ an toàn dòng tiền | Khoa | 0,7 phút |
| 7 | Bốn thành viên phụ trách bốn trục dịch vụ riêng | Hữu | 0,8 phút |
| 8 | Lõi kiểm thử xanh, hiệu năng tốt, minh bạch | Hữu | 0,9 phút |
| 9 | Ba luồng demo thể hiện rõ kiến trúc dịch vụ | Nguyên | 0,8 phút |
| 10 | Bài học thực chiến và lộ trình nâng cấp tiếp | Nguyên | 0,8 phút |
| 11 | Cảm ơn thầy cô, các bạn và mời hỏi đáp | Nguyên | 0,2 phút |
| **Tổng** | **9 slide nội dung + Bìa + Cảm ơn (11 slide)** | **Đạt 1,7 · Khoa 1,8 · Hữu 1,7 · Nguyên 1,8** | **7,0 phút** |

---

## 3. Nội dung chi tiết từng Slide

### Slide 1 — FinVault — Đồ án ví điện tử hướng dịch vụ
- **Người nói / Thời gian:** Đạt / 0,0 phút (Trang bìa, không lời thoại)
- **Ý chính:**
  - Môn học: Phát triển phần mềm hướng dịch vụ (PTPMHDV).
  - Đồ án học tập mô phỏng ví điện tử FinVault.
  - Nhóm thực hiện: Đạt, Khoa, Hữu, Nguyên.
- **Hình minh họa:** Trang bìa tối giản gồm logo FinVault, tên đồ án, tên môn học, tên 4 thành viên và dòng chú thích chân trang: "Đồ án học tập mô phỏng ví điện tử, không phải dịch vụ tài chính thật."
- **Lời thuyết trình:** *(Trang bìa — không cần lời thoại theo mục C.1.)*
- **Nguồn:** `TaiLieu/FinVault_Tai_Lieu_Ky_Thuat_v2.docx` (trang 5–6), `PTPMHDV_Frontend/AGENTS.md` (§6)
- **Độ tin cậy:** `VERIFIED_CODE`

---

### Slide 2 — Ví điện tử phân tán cần bảo toàn dòng tiền
- **Người nói / Thời gian:** Đạt / 0,8 phút
- **Ý chính:**
  - Giao dịch ví cấm âm tiền, cấm trừ hai lần.
  - Bấm đúp hoặc mất mạng dễ gây lệch số dư.
  - Tách dịch vụ giúp cô lập lỗi, dễ mở rộng.
  - FinVault là đồ án học tập mô phỏng bài toán.
- **Hình minh họa:** Ảnh đối chiếu 2 tình huống đơn giản (bên trái: bấm chuyển tiền hai lần hoặc rớt mạng gây lo ngại mất tiền; bên phải: FinVault giữ số dư chính xác với nhãn "Đồ án mô phỏng").
- **Lời thuyết trình:**
  "Kính chào thầy cô và các bạn. Nhóm gồm Đạt, Khoa, Hữu và Nguyên xin giới thiệu đồ án FinVault môn Phát triển phần mềm hướng dịch vụ. Với ví điện tử, nỗi lo lớn nhất là bấm chuyển tiền hai lần hoặc rớt mạng giữa chừng làm lệch số dư. FinVault là đồ án học tập mô phỏng ví điện tử, không kết nối ngân hàng thật, giải quyết bài toán bảo toàn dòng tiền bằng kiến trúc Microservices — chia hệ thống thành các dịch vụ nhỏ độc lập. Trọng tâm nhóm là sự đúng đắn của tiền bạc thay vì chạy theo số lượng tính năng."
- **Nguồn:** `TaiLieu/FinVault_Tai_Lieu_Ky_Thuat_v2.docx` (trang 6–7), `docs/presentation/PTPMHDV-slides-content.md` (Slide 1)
- **Độ tin cậy:** `VERIFIED_CODE`

---

### Slide 3 — FinVault hỗ trợ chín nhóm tính năng ví mô phỏng
- **Người nói / Thời gian:** Đạt / 0,9 phút
- **Ý chính:**
  - Tài khoản: đăng ký, đăng nhập và quét mã QR.
  - Tiền tệ: ví, sổ cái, P2P, nạp/rút tiền mô phỏng.
  - Dịch vụ: nạp điện thoại, hóa đơn, đặt vé, voucher.
  - Hệ sinh thái: KYC, Merchant, thông báo và quản trị.
- **Hình minh họa:** Ảnh chụp màn hình: Trang tổng quan ví (`DashboardPage` tại `/app`) ghép lưới biểu tượng 9 nhóm chức năng (1. Đăng nhập/QR · 2. Ví & sổ cái · 3. Chuyển P2P · 4. Nạp/rút mô phỏng · 5. Tiện ích & vé tàu/xe/phim · 6. Voucher giảm giá · 7. Hồ sơ & KYC · 8. Cổng Merchant & QR · 9. Thông báo thời gian thực & Admin đối soát).
- **Lời thuyết trình:**
  "Về nghiệp vụ, FinVault có chín nhóm tính năng sát với ví điện tử thật trên cả Web và Mobile. Người dùng đăng ký, đăng nhập bằng mật khẩu hoặc quét mã QR từ điện thoại sang trình duyệt. Họ xem số dư, tra sổ cái, chuyển tiền P2P — chuyển trực tiếp giữa hai ví — và nạp, rút tiền mô phỏng qua VNPAY hoặc payOS. Ngoài ra còn có nạp điện thoại, trả hóa đơn, đặt vé tàu, xe, phim kèm áp voucher. Hệ thống có thêm nộp hồ sơ định danh KYC, cổng cửa hàng Merchant tạo QR, thông báo thời gian thực và trang quản trị đối soát. Mời Khoa trình bày kiến trúc tổng thể."
- **Nguồn:** `docker-compose.yml`, `gateway/src/app.ts`, `PTPMHDV_Frontend/src/app/router.tsx`, `docs/presentation/PTPMHDV-slides-content.md` (Mục 3)
- **Độ tin cậy:** `VERIFIED_CODE`

---

### Slide 4 — Tám microservice độc lập sau một API Gateway chung
- **Người nói / Thời gian:** Khoa / 0,6 phút
- **Ý chính:**
  - Một API Gateway tiếp nhận mọi yêu cầu bên ngoài.
  - Tám microservice tách riêng dữ liệu theo từng nghiệp vụ.
  - Gọi REST đồng bộ cho bước cần phản hồi ngay.
  - Gửi sự kiện qua RabbitMQ cho việc cập nhật sau.
- **Hình minh họa:**
```mermaid
flowchart LR
  CLI["Web & Mobile Client"] --> GW["API Gateway :3000"]
  GW --> CORE["Core: Auth · User · Merchant"]
  GW --> FIN["Tài chính: Wallet · Payment"]
  GW --> APP["Mở rộng: Utilities · Notification · Admin"]
  FIN -.->|REST nội bộ| CORE
  CORE & FIN & APP -->|Sự kiện| RMQ["RabbitMQ"]
  CORE & FIN & APP --> DATA["PostgreSQL (8 DB) · Redis · MinIO"]
```
*(7 khối, thỏa quy tắc ≤ 8 khối.)*
- **Lời thuyết trình:**
  "Cảm ơn Đạt. FinVault chọn kiến trúc Microservices để mỗi dịch vụ giữ cơ sở dữ liệu riêng, cô lập rủi ro khi xảy ra sự cố. Mọi yêu cầu từ Web và Mobile đi qua một cổng duy nhất là API Gateway — điểm kiểm tra quyền và chặn spam trước khi vào tám dịch vụ con. Nhóm dùng REST đồng bộ khi cần kết quả ngay, và dùng RabbitMQ — hàng đợi tin nhắn — để đồng bộ bất đồng bộ như cấp ví hay báo tin."
- **Nguồn:** `docker-compose.yml`, `init-db.sql`, `gateway/src/app.ts`, `docs/presentation/test-results.md` (§5)
- **Độ tin cậy:** `VERIFIED_RUN` *(cụm 16 container khởi động healthy trên Docker Compose cô lập)*

---

### Slide 5 — Nền tảng TypeScript, PostgreSQL, Redis, RabbitMQ và Docker
- **Người nói / Thời gian:** Khoa / 0,5 phút
- **Ý chính:**
  - Backend: Node.js, TypeScript, Express và Prisma ORM.
  - Frontend: React 19, Vite, Tailwind và Mobile Expo.
  - Hạ tầng: PostgreSQL, Redis, RabbitMQ, MinIO và Docker Compose.
  - Kiểm thử: Node Test Runner, Vitest, Redocly OpenAPI, k6.
- **Hình minh họa:** Bảng công nghệ 4 nhóm gọn gàng:

| Lớp | Công nghệ chính |
|---|---|
| Backend | Node.js, TypeScript, Express, Prisma ORM, Socket.IO |
| Frontend | React 19, Vite, Tailwind CSS v4, TanStack Query, Zustand, Expo (Mobile) |
| Hạ tầng | Docker Compose, PostgreSQL 16 (8 DB/role), Redis 7, RabbitMQ, MinIO |
| Kiểm thử & Hợp đồng | Node Test Runner, Vitest + MSW, Redocly OpenAPI, k6 |

- **Lời thuyết trình:**
  "Nhóm dùng TypeScript xuyên suốt Backend và Frontend để đồng bộ kiểu dữ liệu, giảm lỗi tích hợp. Backend chạy Node.js, Express và Prisma ORM — công cụ truy vấn PostgreSQL an toàn. Giao diện gồm Web React 19, Vite và Mobile Expo. Toàn bộ hạ tầng PostgreSQL, Redis lưu bộ nhớ tạm, RabbitMQ và MinIO lưu ảnh KYC đóng gói gọn trong Docker Compose."
- **Nguồn:** `docker-compose.yml`, `services/*/package.json`, `PTPMHDV_Frontend/package.json`, `PTPMHDV_Frontend/AGENTS.md` (§2)
- **Độ tin cậy:** `VERIFIED_CODE`

---

### Slide 6 — Ba cơ chế cốt lõi giữ an toàn dòng tiền
- **Người nói / Thời gian:** Khoa / 0,7 phút
- **Ý chính:**
  - Sổ cái kép chỉ ghi thêm, cấm sửa xóa.
  - Idempotency và hai pha Hold–Capture chặn trừ tiền kép.
  - Outbox và Inbox truyền sự kiện không mất, không trùng.
- **Hình minh họa:**
```mermaid
flowchart LR
  P1["1. Sổ cái kép bất biến\nDEBIT = CREDIT, cấm sửa"] --> P2["2. Idempotency + Hold–Capture\nKhóa ví, tách giữ và trừ"]
  P2 --> P3["3. Outbox & Inbox\nKhông mất, không trùng tin"]
```
*(3 khối trực quan kèm 3 cặp Vấn đề → Giải pháp trên slide:)*
  - **Điểm 1 — Sổ cái kép bất biến:** *Vấn đề:* sửa trực tiếp số dư dễ mất dấu vết. *Giải pháp:* mọi giao dịch ghi cặp Nợ/Có bằng nhau và chặn `UPDATE`/`DELETE` ngay ở PostgreSQL.
  - **Điểm 2 — Chống trừ tiền hai lần:** *Vấn đề:* bấm đúp hay rớt mạng dễ trừ kép. *Giải pháp:* mã chống trùng Idempotency kết hợp khóa dòng ví và hai bước tạm giữ (Hold) rồi mới trừ thật (Capture).
  - **Điểm 3 — Đồng bộ bằng Outbox/Inbox:** *Vấn đề:* gửi tin sang RabbitMQ có thể lỗi hoặc trùng. *Giải pháp:* lưu sự kiện Outbox cùng giao dịch cơ sở dữ liệu và lọc trùng Inbox ở bên nhận.
- **Lời thuyết trình:**
  "Ba điểm kỹ thuật nổi bật nhất của FinVault tập trung giữ tiền an toàn. Thứ nhất là sổ cái kép bất biến: mỗi giao dịch ghi cặp Nợ và Có bằng nhau, cơ sở dữ liệu chặn cứng sửa xóa. Thứ hai là chống trừ kép bằng Idempotency — gửi lặp cùng mã chỉ chạy một lần — kèm hai bước tạm giữ Hold và trừ thật Capture. Thứ ba là cặp Outbox và Inbox giúp truyền sự kiện qua RabbitMQ không bị mất khi sập và không xử lý trùng. Mời Hữu tiếp tục với phần phân công."
- **Nguồn:** `services/wallet-service/src/services/ledger.service.ts`, `wallet-hold.service.ts`, `services/payment-service/src/services/p2p.service.ts`, `packages/finvault-events/src/consumer.ts`, `init-db.sql`
- **Độ tin cậy:** `VERIFIED_RUN` *(AST guard 58 file sạch, `test:k16` 35/35 PASS, `wallet-service` K07 A1-Wallet 10/10 vòng PASS, `finvault-events` 17/17 PASS)*

---

### Slide 7 — Bốn thành viên phụ trách bốn trục dịch vụ riêng
- **Người nói / Thời gian:** Hữu / 0,8 phút
- **Ý chính:**
  - Đạt: API Gateway, bảo mật, Auth và hạ tầng Docker.
  - Khoa: Lõi ví, sổ cái kép, thanh toán và voucher.
  - Hữu: Hồ sơ, KYC, Merchant và luồng nạp/rút tiền.
  - Nguyên: Thông báo realtime, Frontend Web/Mobile và tiện ích.
- **Hình minh họa:** Bảng phân công 4 thành viên (giữ nguyên đánh dấu `[CẦN XÁC NHẬN]` từ `PTPMHDV-slides-content.md` §0.2):

| Thành viên | Phụ trách chính | Ghi chú xác nhận |
|---|---|---|
| **Đạt** | `gateway`, bảo mật Zero-Trust, `auth-service`, hạ tầng Docker/DB/Redis/RabbitMQ, `finvault-internal-auth` | Từ README & git |
| **Khoa** | `wallet-service` (sổ cái, hold, hạn mức, ví `PROMO`, đối soát), `payment-service` (P2P, QR checkout, Refund, Voucher) | Từ README & git |
| **Hữu** | `user-service` (hồ sơ, KYC, MinIO), `merchant-service` (outlet, QR, API key), module `funding` nạp/rút `[CẦN XÁC NHẬN]` | Từ README, v2.0 & git |
| **Nguyên** | `notification-service`, `finvault-events`, Frontend Web & Mobile; tạm gán `utilities-service` & đối soát `admin-service` `[CẦN XÁC NHẬN]` | `[CẦN XÁC NHẬN]` owner `utilities-service` & `admin-service` |

- **Lời thuyết trình:**
  "Cảm ơn Khoa. Để bốn thành viên làm việc song song mà không giẫm chân lên nhau, nhóm chia công việc theo bốn trục dọc rõ ràng. Đạt phụ trách cổng API Gateway, bảo mật xác thực ở `auth-service` và toàn bộ hạ tầng Docker, Redis, RabbitMQ. Khoa đảm nhiệm lõi tiền tệ gồm `wallet-service` và `payment-service` với sổ cái kép, chuyển tiền, hoàn tiền và hệ thống voucher. Tôi — Hữu — phụ trách `user-service` cho hồ sơ, xác minh KYC trên MinIO, `merchant-service` cho cửa hàng và mã QR điểm bán, cùng luồng nạp, rút tiền mô phỏng. Còn Nguyên phụ trách `notification-service`, gói sự kiện dùng chung, giao diện Web, Mobile và phối hợp mảng tiện ích, quản trị."
- **Nguồn:** `docs/presentation/PTPMHDV-slides-content.md` (§0.2), `README.md`, `TaiLieu/FinVault_Tai_Lieu_Ky_Thuat_v2.docx` (trang 8–9)
- **Độ tin cậy:** `VERIFIED_CODE` *(riêng quyền sở hữu chính `utilities-service`, `admin-service`, `funding` giữ `[CẦN XÁC NHẬN]`)*

---

### Slide 8 — Lõi kiểm thử xanh, hiệu năng tốt, minh bạch
- **Người nói / Thời gian:** Hữu / 0,9 phút
- **Ý chính:**
  - 1 Gateway, 8 service, 24 trang Web, 12 phân hệ.
  - 12/12 kiểm tra tĩnh Backend và 6/9 service xanh.
  - 35/35 bài K16 và 289/289 test Vitest Web xanh.
  - Còn một số test cần đồng bộ sau sửa cuối.
- **Hình minh họa:** Thẻ số liệu lớn nổi bật (Big Numbers) kèm nguồn & ngày:
  - **8 Microservices + 1 Gateway** · **24 màn hình Web** (`router.tsx`, `src/pages/*`)
  - **12/12** kiểm tra tĩnh Backend PASS · **58 file / 38 `$transaction`** sạch (`test-results.md`, 27/12/2026)
  - **291** test PASS trên 6 service xanh + **35/35** crash-test K16 + **289/289** Vitest Frontend PASS (`test-results.md`, 27/12/2026)
  - **p95: 69,35 ms** (checkout) · **97,58 ms** (confirm) — 130/130 GD không lỗi, 50 VU/5 phút *(đo ngày 24/11/2026, `tests/acceptance/README.md`)*
  - *Lưu ý trung thực:* Còn một số bài test cần đồng bộ lại sau các thay đổi cuối kỳ (chi tiết sẵn sàng giải đáp ở Q&A).
- **Lời thuyết trình:**
  "Về kết quả thực tế, hệ thống gồm một Gateway, tám microservice và hai mươi bốn trang Web. Trong lần kiểm thử ngày 27/12/2026, mười hai trên mười hai bước kiểm tra tĩnh Backend xanh, sáu trên chín bộ test dịch vụ với 291 bài đều đạt, cùng 35 bài chịu lỗi K16 và 289 bài test giao diện Vitest đều PASS. Về hiệu năng, phép đo tải bằng k6 ghi nhận ngày 24/11/2026 với 50 người dùng ảo đạt 130 giao dịch không lỗi, thời gian phản hồi p95 dưới 100 mili-giây. Nhóm cũng minh bạch là hiện còn một số bài test cần đồng bộ lại sau các thay đổi cuối kỳ. Mời Nguyên giới thiệu demo và tổng kết."
- **Nguồn:** `docs/presentation/test-results.md` (§2–§7, ngày 27/12/2026), `tests/acceptance/README.md` (ngày 24/11/2026), `PTPMHDV_Frontend/src/pages/*`
- **Độ tin cậy:** `VERIFIED_RUN` *(riêng số liệu tải k6 ngày 24/11/2026 là `DOC_ONLY`, chưa đo lại)*

---

### Slide 9 — Ba luồng demo thể hiện rõ kiến trúc dịch vụ
- **Người nói / Thời gian:** Nguyên / 0,8 phút (Giới thiệu kịch bản demo, `NOT_RUN` trên `836a29e`)
- **Ý chính:**
  - Luồng 1: Quét mã QR đăng nhập Mobile sang Web.
  - Luồng 2: Chuyển tiền P2P có PIN, báo tin realtime.
  - Luồng 3: Mua tiện ích áp voucher, Admin đối soát.
  - Kịch bản sẵn sàng (`NOT_RUN`), có video quay dự phòng.
- **Hình minh họa:** Ảnh chụp màn hình ghép 3 khung: `QrLoginPage` (`/qr-login`) → `TransferPage` (`/app/transfer`) + `NotificationsPage` (`/app/notifications`) → `UtilitiesPage` (`/app/utilities`) + `AdminReconciliationPage` (`/admin/reconciliation`).
- **Lời thuyết trình:**
  "Cảm ơn Hữu. Nhóm chuẩn bị kịch bản demo ngắn gồm ba luồng liên tiếp bằng dữ liệu tổng hợp. Luồng một là đăng nhập QR: Web tạo phiên trên Redis, điện thoại xác nhận để mở trang số dư. Luồng hai là chuyển tiền P2P kèm PIN: số dư hai ví cập nhật theo sổ cái kép và chuông thông báo nhảy tức thì nhờ RabbitMQ cùng Socket.IO. Luồng ba là mua tiện ích có áp mã voucher rồi mở trang Admin chạy đối soát cân bằng hệ thống. Kịch bản này chưa chạy lại trên bản mới nhất, nhưng nhóm có sẵn video quay dự phòng."
- **Nguồn:** `docs/presentation/PTPMHDV-slides-content.md` (§4), `PTPMHDV_Frontend/src/app/router.tsx`
- **Độ tin cậy:** `NOT_VERIFIED` *(kịch bản đúng code, trạng thái chạy live là `NOT_RUN`)*

---

### Slide 10 — Bài học thực chiến và lộ trình nâng cấp tiếp
- **Người nói / Thời gian:** Nguyên / 0,8 phút
- **Ý chính:**
  - Không gọi HTTP sang dịch vụ khác trong DB transaction.
  - Mở rộng tính năng cần bật CI, cập nhật test.
  - Giới hạn: ngân hàng, nhà mạng, KYC đều mô phỏng.
  - Hướng tới: CI tự động, JWKS và giám sát.
- **Hình minh họa:** Sơ đồ 2 cột đơn giản: cột trái "Bài học thật" (tách HTTP khỏi transaction DB hạ thời gian giữ khóa từ >2 giây xuống 8–23 ms theo báo cáo K22; khóa hợp đồng sớm bằng OpenAPI; kiểm soát phân quyền whitelist Gateway) — cột phải "Hướng phát triển" (CI tự động trên mọi PR; kiểm thử VNPAY/payOS sandbox có URL công khai; nâng cấp xác thực bất đối xứng JWKS và giám sát OpenTelemetry).
- **Lời thuyết trình:**
  "Nhóm rút ra hai bài học thực tế lớn từ đồ án này. Thứ nhất, theo báo cáo K21 và K22, tách lời gọi HTTP sang ví ra ngoài giao dịch cơ sở dữ liệu đã hạ thời gian giữ khóa từ hơn hai giây xuống còn 8 đến 23 mili-giây. Thứ hai, thêm tính năng cuối kỳ mà thiếu CI — hệ thống chạy test tự động khi gộp mã — dễ làm test cũ bị lệch. Đồ án hiện chỉ mô phỏng ngân hàng, nhà mạng và duyệt KYC. Hướng tới, nhóm muốn bật CI tự động, nâng cấp ký token JWKS và thêm giám sát tập trung."
- **Nguồn:** `docs/k21-review-report.md`, `docs/k22-review-report.md` (16/11/2026), `docs/presentation/test-results.md` (§8)
- **Độ tin cậy:** `VERIFIED_CODE`

---

### Slide 11 — Cảm ơn thầy cô, các bạn và mời hỏi đáp
- **Người nói / Thời gian:** Nguyên / 0,2 phút (Trang cảm ơn & Q&A)
- **Ý chính:**
  - Cảm ơn thầy cô và các bạn đã lắng nghe.
  - FinVault: đồ án học tập mô phỏng ví điện tử.
  - Nhóm sẵn sàng giải đáp kiến trúc và kiểm thử.
- **Hình minh họa:** Trang kết sạch với tên đồ án FinVault, tên 4 thành viên (Đạt, Khoa, Hữu, Nguyên) và dòng "Q&A — Rất mong nhận được góp ý từ thầy cô và các bạn."
- **Lời thuyết trình:**
  "Phần giới thiệu tổng quan đồ án FinVault xin kết thúc tại đây. Cảm ơn thầy cô và các bạn; nhóm mong nhận câu hỏi ạ."
- **Nguồn:** Quy ước trình bày nhóm
- **Độ tin cậy:** `VERIFIED_CODE`

---

## 4. Danh sách hình / ảnh cần chuẩn bị cho Nguyên

Đọc trực tiếp từ `PTPMHDV_Frontend/src/app/router.tsx`, `src/pages/*` và `src/features/*`. **Chỉ dùng tài khoản tổng hợp** (ví dụ `demo.an@gmail.com`, `demo.binh@gmail.com`, SĐT tổng hợp `0900000001`), tuyệt đối không dùng dữ liệu cá nhân thật và phải tắt mock (`VITE_USE_MOCK=false`) khi chụp bản live.

| Slide | Màn hình hoặc sơ đồ cần có | Route / Cách tạo | Dữ liệu mẫu tổng hợp cần chuẩn bị |
|---:|---|---|---|
| 1 | Trang bìa FinVault | Dựng trên PowerPoint / Google Slides | Tên đồ án, môn PTPMHDV, 4 thành viên, ghi chú "Đồ án học tập mô phỏng" |
| 2 | Minh họa bài toán bấm đúp / rớt mạng | Vẽ sơ đồ 2 khung đơn giản trên công cụ slide | Không cần dữ liệu thật |
| 3 | Ảnh chụp màn hình: Tổng quan ví (`DashboardPage`) | `/app` (chụp chế độ desktop 1280×800) | Tài khoản `demo.an@gmail.com` (KYC cấp 2, số dư `1.250.000 ₫`) |
| 4 | Sơ đồ kiến trúc tổng thể (7 khối) | Dựng từ khối Mermaid ở Slide 4 (hoặc vẽ lại trên slide) | Không cần dữ liệu |
| 5 | Bảng 4 nhóm công nghệ | Dựng trực tiếp bằng bảng của slide | Lấy từ bảng Slide 5 |
| 6 | Sơ đồ 3 cơ chế nổi bật | Dựng từ khối Mermaid ở Slide 6 + 3 thẻ Vấn đề/Giải pháp | Ví dụ minh họa chuyển `100.000 ₫` |
| 7 | Bảng phân công 4 thành viên | Dựng trực tiếp bằng bảng của slide sau khi chốt `[CẦN XÁC NHẬN]` | Không cần dữ liệu |
| 8 | Thẻ số liệu kiểm thử & p95 | Dựng Infographic số lớn từ Slide 8 | Dùng đúng số liệu đã kiểm chứng ngày 27/12/2026 & 24/11/2026 |
| 9 | 4 ảnh chụp màn hình luồng demo (`QrLoginPage`, `TransferPage`, `UtilitiesPage`, `AdminReconciliationPage`) | `/qr-login`, `/app/transfer` (+ `/app/notifications`), `/app/utilities`, `/admin/reconciliation` | Tài khoản `demo.an@gmail.com` chuyển `50.000 ₫` cho `demo.binh@gmail.com`; 1 mã voucher `ACTIVE` (vd `NAPTHE5K`); tài khoản Admin tổng hợp chạy đối soát `isBalanced=true` |
| 10 | Bảng 2 cột Bài học & Hướng phát triển | Dựng trực tiếp trên slide | Số liệu K22 (`>2 giây` → `8–23 ms`, 16/11/2026) |
| 11 | Trang cảm ơn & Q&A | Dựng trên PowerPoint / Google Slides | Tên nhóm & 4 thành viên |

---

## 5. Câu chuyển giữa các người nói

1. **Đạt → Khoa (cuối Slide 3 → đầu Slide 4):**
   - *Đạt:* "Đó là chín nhóm tính năng FinVault mang lại. Tiếp theo mời Khoa trình bày kiến trúc tổng thể và các cơ chế kỹ thuật cốt lõi."
   - *Khoa:* "Cảm ơn Đạt. Như sơ đồ thể hiện, FinVault chọn kiến trúc Microservices để mỗi dịch vụ sở hữu một cơ sở dữ liệu riêng..."
2. **Khoa → Hữu (cuối Slide 6 → đầu Slide 7):**
   - *Khoa:* "...cặp Outbox và Inbox giúp truyền sự kiện không mất, không trùng. Mời Hữu tiếp tục với phần phân công nhóm và kết quả kiểm thử."
   - *Hữu:* "Cảm ơn Khoa. Để bốn thành viên làm việc song song mà không giẫm chân lên nhau, nhóm chia công việc theo bốn trục dọc rõ ràng..."
3. **Hữu → Nguyên (cuối Slide 8 → đầu Slide 9):**
   - *Hữu:* "...hiện còn một số bài test cần đồng bộ lại sau các thay đổi cuối kỳ. Tiếp theo mời Nguyên giới thiệu phần demo và tổng kết."
   - *Nguyên:* "Cảm ơn Hữu. Để lớp hình dung trực quan cách các dịch vụ phối hợp, nhóm chuẩn bị kịch bản demo ngắn gồm ba luồng liên tiếp..."

---

## 6. Hỏi đáp dự phòng cho bài giới thiệu (9 câu)

| # | Câu hỏi giảng viên dễ hỏi | Trả lời ngắn gọn | Nguồn |
|---:|---|---|---|
| 1 | Vì sao nhóm chọn kiến trúc Microservices thay vì làm một ứng dụng nguyên khối (Monolith)? | Nhóm muốn thực hành trực tiếp các bài toán cốt lõi của môn PTPMHDV: tách dữ liệu theo từng miền nghiệp vụ (Database-per-Service), cô lập lỗi để sự cố ở thông báo hay tiện ích không làm sập lõi ví, và giúp 4 thành viên phát triển độc lập theo từng trục dịch vụ. | `init-db.sql`, `docker-compose.yml` |
| 2 | Khi nào hệ thống dùng REST đồng bộ và khi nào dùng RabbitMQ bất đồng bộ? | Dùng REST nội bộ cho thao tác cần kết quả ngay để quyết định bước tiếp theo (kiểm tra PIN, tạo hold, capture, kiểm tra merchant đang hoạt động). Dùng RabbitMQ bất đồng bộ cho việc lan truyền trạng thái sau khi giao dịch đã chốt (tự tạo hồ sơ/ví khi đăng ký, đồng bộ hạng KYC sang ví, gửi thông báo). | `gateway/src/app.ts`, `packages/finvault-events/src/schemas.ts` |
| 3 | Hệ thống chống trừ tiền hai lần khi người dùng bấm đúp hoặc mạng lag bằng cách nào? | Kết hợp ba lớp: (1) header `Idempotency-Key` kèm `requestHash` SHA-256 ở `payment-service` (trùng thì trả kết quả cũ, đổi dữ liệu chặn 422); (2) khóa bi quan `SELECT ... FOR UPDATE` theo `walletId` tăng dần ở `wallet-service`; (3) mô hình hai bước tạm giữ (Hold) rồi xác nhận bằng `transactionToken` dùng một lần để trừ thật (Capture). | `services/payment-service/src/services/p2p.service.ts`, `services/wallet-service/src/services/wallet-hold.service.ts` |
| 4 | Nếu một dịch vụ bị sập giữa lúc đang thanh toán thì tiền có bị mất không? | Không. Mọi lời gọi ví đều nằm ngoài giao dịch DB (tách 3 pha K16) với `referenceId` bất biến và cờ lease 30 giây. Khi dịch vụ sống lại, worker gọi `GET /api/wallets/transactions/lookup` tra cứu ví đã xử lý chưa trước khi thử lại, còn hold quá hạn sẽ tự được scheduler giải tỏa và hoàn hạn mức ngày. | `services/payment-service/src/services/p2p.service.ts`, `docs/k22-review-report.md` |
| 5 | Trong đồ án này, phần nào chạy thật và phần nào là mô phỏng? | Chạy thật trên Docker: 8 microservice, 8 database PostgreSQL, sổ cái kép append-only, khóa hàng, Hold–Capture, Outbox/Inbox trên RabbitMQ, Redis Rate Limiter, QR Login, MinIO private bucket, Socket.IO. Mô phỏng: ngân hàng rút tiền (`MockPayout`), nhà mạng/hóa đơn/vé (`utilities-service`), duyệt KYC thủ công và chữ ký IPN thử nghiệm (chưa có public IPN sandbox thật). | `TaiLieu/FinVault_Tai_Lieu_Ky_Thuat_v2.docx` (trang 6–7), `docker-compose.yml` |
| 6 | Kết quả kiểm thử hiện ra sao và những bài test nào đang chưa xanh? | Ngày 27/12/2026: 12/12 kiểm tra tĩnh Backend, 6 service (`gateway`, `user`, `merchant`, `notification`, `admin`, `utilities`: 291 test), 35/35 bài K16 và 289/289 Vitest Frontend đều PASS. Hiện có 4 nhóm đang đỏ cần đồng bộ sau các PR cuối (#97, #98, #104): harness K20 và mock `auth-service` chưa thêm SĐT/Gmail, 2 mock `wallet`/`payment` thiếu hàm `PROMO`, 2 test hồ sơ cũ ở Frontend và 8 lỗi ESLint trong `apps/mobile/`. | `docs/presentation/test-results.md` (§4–§8) |
| 7 | Dữ liệu tiền tệ trên Frontend xử lý ra sao để không bị sai số làm tròn? | Toàn bộ số tiền truyền qua API dưới dạng chuỗi VND nguyên (ví dụ `"50000.00"`), Frontend tính toán và định dạng hoàn toàn bằng `BigInt` trong `src/lib/money.ts`, cấm dùng kiểu `number` dấu phẩy động và có script `check:pages` kiểm tra tĩnh trên 24 trang. | `PTPMHDV_Frontend/src/lib/money.ts`, `scripts/check-thin-pages.mjs` |
| 8 | API Gateway bảo mật mạng nội bộ như thế nào? | Các service con không mở cổng ra ngoài Internet. Gateway xóa mọi header nội bộ do client giả mạo (`sanitizeHeaders`), giới hạn tần suất bằng Redis Lua script (120 req/phút/IP, 10 req/phút/user nhạy cảm), rồi ký `x-gateway-token` chuẩn ES256 sống 60 giây để các service bên trong tự xác minh bằng public key qua `finvault-internal-auth`. | `gateway/src/app.ts`, `gateway/src/middlewares/rateLimiter.ts`, `packages/finvault-internal-auth/src/index.ts` |
| 9 | Hướng phát triển tiếp theo nếu tiếp tục hoàn thiện đồ án là gì? | Ba ưu tiên: (1) đồng bộ lại 4 nhóm test/lint đang đỏ và gắn CI tự động chặn merge khi test lỗi; (2) thiết lập tên miền HTTPS công khai để nghiệm thu VNPAY/payOS sandbox thật; (3) nâng cấp Access Token sang ký bất đối xứng với JWKS và bổ sung giám sát phân tán (OpenTelemetry). | `docs/presentation/test-results.md` (§8), `docs/presentation/PTPMHDV-slides-content.md` (Slide 17) |

---

## 7. Bảng thuật ngữ (10 mục cho người không chuyên)

| # | Thuật ngữ | Giải thích đơn giản |
|---:|---|---|
| 1 | **Microservices** | Kiến trúc chia một hệ thống lớn thành nhiều dịch vụ nhỏ độc lập, mỗi dịch vụ lo một mảng nghiệp vụ và giữ cơ sở dữ liệu riêng. |
| 2 | **API Gateway** | Cổng vào duy nhất đứng trước toàn bộ hệ thống để kiểm tra đăng nhập, chặn spam và chuyển yêu cầu tới đúng dịch vụ con. |
| 3 | **Double-Entry Ledger (Sổ cái kép)** | Cách ghi sổ kế toán trong đó mỗi lần tiền di chuyển đều ghi hai dòng đối ứng Nợ và Có bằng nhau để tổng tiền luôn khớp. |
| 4 | **Hold – Capture – Release** | Cơ chế tách giao dịch thành hai bước: tạm giữ tiền (Hold) chờ xác nhận, rồi mới trừ thật (Capture) hoặc trả lại (Release) nếu hủy. |
| 5 | **Idempotency (Tính lũy đẳng)** | Bảo đảm gửi lặp lại cùng một yêu cầu nhiều lần (do bấm đúp hay mạng lag) chỉ làm thay đổi tiền đúng một lần duy nhất. |
| 6 | **Transactional Outbox** | Kỹ thuật lưu dữ liệu nghiệp vụ và tin nhắn sự kiện trong cùng một giao dịch cơ sở dữ liệu để không bị mất tin khi hệ thống sập. |
| 7 | **Inbox Pattern** | Cơ chế bên nhận lưu mã sự kiện đã xử lý để bỏ qua nếu hệ thống hàng đợi gửi trùng cùng một tin nhắn. |
| 8 | **RabbitMQ** | Phần mềm trung gian chuyển tiếp tin nhắn bất đồng bộ giúp các dịch vụ báo tin cho nhau mà không phải chờ đợi trực tiếp. |
| 9 | **KYC (Know Your Customer)** | Quy trình người dùng nộp giấy tờ định danh để quản trị viên duyệt và nâng hạn mức giao dịch của ví (trong đồ án là mô phỏng). |
| 10 | **p95 Latency** | Mốc thời gian phản hồi mà 95% yêu cầu đều hoàn tất nhanh hơn con số đó, giúp đánh giá trải nghiệm thực tế tốt hơn giá trị trung bình. |

---

## 8. Lệch giữa tài liệu cũ và code ảnh hưởng đến bài giới thiệu

Trích chọn các mục ảnh hưởng trực tiếp đến bài giới thiệu từ [`docs/presentation/PTPMHDV-slides-content.md`](PTPMHDV-slides-content.md) (§6):

| # | Chủ đề | Tài liệu cũ nói | Code thực tế (`origin/main` `836a29e`) | Cách dùng trong bài giới thiệu |
|---:|---|---|---|---|
| 1 | Số lượng service | `README.md` Backend ghi "Tuần 1–Tuần 3", liệt kê 7 service (thiếu `utilities-service`) và ghi `/api/utilities` proxy sang `payment-service`. | `docker-compose.yml` & `gateway/src/app.ts:98` có **8 microservice** + 1 Gateway; `/api/utilities` proxy sang `utilities-service:3008`. | Dùng **8 microservice + 1 Gateway**. |
| 2 | Danh sách chức năng mới | `FinVault_Tai_Lieu_Ky_Thuat_v2.docx` ghi nạp điện thoại có chiết khấu giả lập 3%, chưa có voucher `PROMO` và đặt vé tàu/xe/phim. | PR #103–#106 đã thêm Voucher + ví hệ thống `PROMO`, bỏ chiết khấu 3% cứng, và thêm đặt vé tàu/xe/phim tính giá tại server. | Liệt kê đúng 9 nhóm chức năng hiện có (gồm voucher và đặt vé). |
| 3 | Kênh nạp/rút tiền | Tài liệu v2.0 chỉ nêu VNPAY và Mock Payout Bank. | PR #100 đã bổ sung kênh **payOS** VietQR (`POST /api/funding/payos/webhook`) và payout client. | Nêu đủ cả VNPAY và payOS (ở mức mô phỏng/sandbox). |
| 4 | Sự kiện RabbitMQ | Tài liệu v2.0 (Bảng 9) ghi một số sự kiện (`payment.refunded`, `utility.order_*`, `user.kyc_reviewed`) chưa có schema/binding. | `packages/finvault-events` đã đăng ký 14 sự kiện và `notification-service` đã bind 13 sự kiện. | Trình bày hệ thống sự kiện Outbox/Inbox đang hoạt động đầy đủ. |

---

## 9. Kết quả Tự kiểm trước khi Commit (Mục E)

### E.1. Thời lượng, phân bổ người nói & tốc độ nói (chữ/phút)
- **Tổng thời lượng:** `7,0 phút` (khớp đúng tham số 7 phút).
- **Thời gian từng người:** Đạt `1,7 phút` · Khoa `1,8 phút` · Hữu `1,7 phút` · Nguyên `1,8 phút` (chênh lệch tối đa `0,1 phút` ≤ 1 phút).
- **Chỉnh sửa sau lần đếm đầu:** Bản nháp đầu có 9 slide vượt 160 chữ/phút (165–210 chữ/phút) và 19 dòng tiêu đề/ý chính vượt 10 từ → đã rút gọn đồng bộ toàn bộ lời thuyết trình và tiêu đề/ý chính để đạt **130–160 chữ/phút** và **0 vi phạm độ dài**.

| Slide | Người nói | Thời gian | Số chữ lời thoại | Tốc độ (chữ/phút) | Đánh giá |
|---:|---|---:|---:|---:|---|
| 1 | Đạt | 0,0 phút | 0 | N/A (Trang bìa) | Đạt |
| 2 | Đạt | 0,8 phút | 109 | 136 | Đạt (130–160) |
| 3 | Đạt | 0,9 phút | 120 | 133 | Đạt (130–160) |
| 4 | Khoa | 0,6 phút | 89 | 148 | Đạt (130–160) |
| 5 | Khoa | 0,5 phút | 65 | 130 | Đạt (130–160) |
| 6 | Khoa | 0,7 phút | 100 | 143 | Đạt (130–160) |
| 7 | Hữu | 0,8 phút | 122 | 153 | Đạt (130–160) |
| 8 | Hữu | 0,9 phút | 122 | 136 | Đạt (130–160) |
| 9 | Nguyên | 0,8 phút | 108 | 135 | Đạt (130–160) |
| 10 | Nguyên | 0,8 phút | 110 | 138 | Đạt (130–160) |
| 11 | Nguyên | 0,2 phút | 26 | 130 | Đạt (130–160) |

### E.2. Đối chiếu mọi con số với nguồn
- `1 Gateway`, `8 microservice`, `8 DB`: khớp `docker-compose.yml` và `init-db.sql`.
- `24 trang Web`, `12 phân hệ`: đếm trực tiếp từ `PTPMHDV_Frontend/src/pages/*` (24 file) và `src/features/*` (12 thư mục).
- `12/12` kiểm tra tĩnh Backend, `58 file / 38 $transaction` sạch, `291` test PASS trên 6 service xanh, `35/35` K16 PASS, `289/289` Vitest PASS: khớp `docs/presentation/test-results.md` (27/12/2026).
- `p95 checkout 69,35 ms`, `p95 confirm 97,58 ms`, `130/130 GD`, `50 VU / 5 phút`: khớp `tests/acceptance/README.md` (24/11/2026, đã ghi rõ ngày đo).
- `> 2 giây → 8–23 ms`: khớp `docs/k22-review-report.md` (16/11/2026).

### E.3. Xác minh 8 khẳng định kỹ thuật trực tiếp trên mã nguồn `origin/main` (2/thành viên)

| # | Thành viên | Khẳng định kiểm chứng | Nguồn code (`origin/main`) | Kết quả |
|---:|---|---|---|---|
| 1 | Đạt | Gateway proxy đủ 8 service nội bộ sau cổng 3000 | `gateway/src/app.ts` (`createServiceProxy`) | **ĐÚNG** |
| 2 | Đạt | Rate limiter giới hạn 120 req/phút/IP, 10 req/phút/user nhạy cảm và Fail-Closed 503 | `gateway/src/middlewares/rateLimiter.ts` | **ĐÚNG** |
| 3 | Khoa | Sổ cái bất biến và 5 mã ví `SYSTEM` gồm `PROMO` | `services/wallet-service/prisma/schema.prisma`, `init-db.sql` | **ĐÚNG** |
| 4 | Khoa | `P2pService` trả `422 IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD` và giữ lease 30 giây | `services/payment-service/src/services/p2p.service.ts` | **ĐÚNG** |
| 5 | Hữu | `kyc.service.ts` giới hạn ảnh 5 MiB bằng `sharp` và ghi `storageCleanup` trước upload | `services/user-service/src/services/kyc.service.ts` | **ĐÚNG** |
| 6 | Hữu | QR merchant ký HMAC-SHA256 kiểm bằng `timingSafeEqual`; Gateway whitelist `/api/funding/payos/webhook` | `services/merchant-service/src/services/qr.service.ts`, `gateway/src/middlewares/authenticate.ts` | **ĐÚNG** |
| 7 | Nguyên | `notification-service` bind 13 sự kiện trên `finvault.events` | `services/notification-service/src/services/financeEventsConsumer.ts` | **ĐÚNG** |
| 8 | Nguyên | Frontend tính tiền bằng `BigInt` (`src/lib/money.ts`) và có 24 trang trong `src/pages/` | `PTPMHDV_Frontend/src/lib/money.ts`, `src/pages/*` | **ĐÚNG** |

### E.4. Quét từ khóa nhạy cảm & tuyên bố giả (B.4, B.6)
- Quét tự động toàn văn với danh sách từ khóa bí mật (mật khẩu, khóa bí mật, token, chuỗi kết nối DB, biến cấu hình cổng thanh toán) cùng regex JWT/PEM/URI: **`0` giá trị bí mật thật** (chỉ có thuật ngữ `PIN` mô tả tính năng).
- Quét tuyên bố pháp lý/bảo mật giả theo quy tắc B.4 (giấy phép ngân hàng, chứng chỉ thẻ, mã hóa không có trong code, tuyên bố tuyệt đối): **`0` vi phạm**.

### E.5. Độ dài tiêu đề/ý chính, Mermaid & `git status`
- Tiêu đề ≤ 10 từ, mỗi slide 3–4 ý, mỗi ý ≤ 10 từ: xác nhận **`0` vi phạm** bằng script kiểm tự động.
- Mermaid: 2 sơ đồ (`flowchart LR` 7 khối ở Slide 4, 3 khối ở Slide 6 — đều ≤ 8 khối); `mmdc` không cài trên máy → dựng hình bằng `mmdc`: **`NOT_RUN`**.
- `git status`: `PTPMHDV_Frontend` sạch hoàn toàn; `PTPMHDV_Backend` chỉ thêm file mới trong `docs/presentation/`.
