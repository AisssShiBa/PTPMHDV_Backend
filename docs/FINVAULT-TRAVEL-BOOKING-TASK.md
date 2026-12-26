# TASK: FINVAULT-TRAVEL-BOOKING — Đặt vé Tàu hỏa, Xe buýt & Xem phim (Server-Driven + PIN + Voucher)

- **Mã Task:** `FINVAULT-TRAVEL-BOOKING`
- **Ngày lập:** 2026-12-27
- **Phạm vi Repo:**
  - **Backend:** `PTPMHDV_Backend` (`services/utilities-service`) — **không cần sửa** `payment-service`, `wallet-service`, `gateway`
  - **Frontend:** `PTPMHDV_Frontend` (`src/features/utilities/` — thêm Tab thứ 3 **"Đặt vé (Tàu / Xe / Phim)"** trong `/app/utilities`)
- **Loại vé hỗ trợ:** **Vé tàu hỏa (`TRAIN` → `TRAIN_TICKET`)**, **Vé xe buýt / xe khách (`BUS` → `BUS_TICKET`)** và **Vé xem phim (`MOVIE` → `MOVIE_TICKET`)** *(loại bỏ `FLIGHT` / máy bay)*.
- **Trạng thái:** Kế hoạch đã chốt — Sẵn sàng triển khai (`READY`)

---

## 1. Bối cảnh & Mâu thuẫn hiện tại cần khắc phục

1. **Lệch enum giữa 2 service:**
   - `payment-service` đã có sẵn `PaymentType.BUS_TICKET`, `PaymentType.TRAIN_TICKET` và `PaymentType.MOVIE_TICKET` (và Voucher đã hỗ trợ cả 3 loại này trong `VOUCHER_APPLICABLE_PAYMENT_TYPES`).
   - Trong khi đó, `utilities-service/src/controllers/travelController.ts` hiện lại chỉ nhận `kind: z.enum(['BUS', 'FLIGHT'])` (**thiếu `TRAIN` và `MOVIE`**, dư `FLIGHT`).
2. **Lỗ hổng bảo mật & nghiệp vụ ở `POST /api/utilities/travel/bookings`:**
   - Hiện endpoint chỉ nhận JSON từ client (`paymentId`, `bookingCode`, `amount`...) rồi lưu thẳng vào bảng `travel_bookings` mà **không gọi `payment-service`**, **không kiểm tra `paymentId` có thật và đã `SUCCESS` chưa**, **không có giá vé phía server**, **không có `Idempotency-Key`**, **không có trạng thái đơn vé**, và **không hỗ trợ voucher**.
3. **Frontend Web chưa có màn hình đặt vé:**
   - `/app/utilities` mới có 2 tab (*Nạp điện thoại di động* và *Thanh toán hóa đơn*). Chưa có giao diện đặt vé tàu/xe/phim và danh sách *"Vé của tôi"*.

---

## 2. Kiến trúc Luồng nghiệp vụ chuẩn (Server-Driven)

```text
[1. User chọn loại vé (Tàu hỏa / Xe buýt / Xem phim) + bộ lọc tuyến/rạp/ngày]
        │
        ▼  GET /api/utilities/travel/routes?kind=TRAIN|BUS|MOVIE&from=...&to=...&departDate=...
[2. utilities-service trả danh sách chuyến / suất chiếu + giá vé gốc chuẩn server]
        │
        ▼  User chọn chuyến/suất chiếu, nhập thông tin người đặt, chọn ghế/số vé, chọn Voucher (tùy chọn)
           POST /api/utilities/travel/bookings  (Header: Idempotency-Key)
[3. utilities-service]
        ├─ Tự tính originalAmount từ catalog phía server (không tin giá từ client)
        ├─ Tạo bản ghi travel_bookings ở trạng thái PENDING_PAYMENT + sinh bookingCode
        └─ Gọi payment-service POST /api/payments/checkout (ngoài DB tx)
             type = BUS_TICKET | TRAIN_TICKET | MOVIE_TICKET, amount = originalAmount, voucherCode
        │
        ▼  Trả { bookingId, paymentId, bookingCode, status: PENDING_PAYMENT, originalAmount, discountAmount, finalAmount }
[4. Frontend mở PinModal → User nhập PIN → gọi confirm payment]
        │
        ▼  payment-service captureHold (+ bù từ ví SYSTEM/PROMO nếu có voucher)
           → bắn RabbitMQ event `payment.succeeded` / `payment.failed` / `payment.expired`
[5. utilities-service (utilityEventsConsumer.ts)]
        ├─ Nhận `payment.succeeded` → cập nhật travel_bookings.status = CONFIRMED (xuất mã vé)
        └─ Nhận `payment.failed` / `payment.expired` → cập nhật status = FAILED / EXPIRED
        │
        ▼  Frontend polling GET /api/utilities/travel/bookings/:id tới trạng thái cuối
[6. Hiển thị Vé điện tử (mô phỏng) & cập nhật danh sách "Vé của tôi"]
```

> **Ghi chú về Sổ kép & Voucher:**
> Vì thanh toán đi qua `payment-service` với `type = BUS_TICKET | TRAIN_TICKET | MOVIE_TICKET`, toàn bộ tiền vé sẽ tự động đi qua `wallet-service` (`DEBIT USER finalAmount` + `DEBIT SYSTEM/PROMO discountAmount` = `CREDIT SETTLEMENT originalAmount`), không cần sửa `payment-service` hay `wallet-service`.

---

## 3. Phân rã công việc Backend (`D:\PTPMHDV_Backend\services\utilities-service\`)

### BE-01. Prisma Schema & Migration (`prisma/schema.prisma`)
- Nâng cấp model `TravelBooking` (`travel_bookings`):
  - Chuẩn hóa `kind`: chỉ `'BUS'` | `'TRAIN'` | `'MOVIE'` (bỏ `'FLIGHT'`).
  - Thêm các cột:
    - `status`: `'PENDING_PAYMENT' | 'CONFIRMED' | 'FAILED' | 'EXPIRED' | 'REFUNDED'` (mặc định `'PENDING_PAYMENT'`).
    - `idempotencyKey` (`idempotency_key`, unique theo `[userId, idempotencyKey]`).
    - `payloadHash` (`payload_hash`).
    - `seatCount` (`seat_count`, `Int @default(1)`).
    - `originalAmount` (`original_amount`, `Decimal(20,2)` — giá gốc trước voucher).
    - `discountAmount` (`discount_amount`, `Decimal(20,2) @default(0)`).
    - `finalAmount` (`final_amount`, `Decimal(20,2)`).
    - `voucherCode` (`voucher_code`, `String?`).
    - `updatedAt` (`updated_at`, `DateTime @updatedAt`).
  - Cho phép `paymentId` (`payment_id`) là `String? @unique` (gán ngay sau khi `paymentClient.checkout` trả về).
- Tạo migration SQL an toàn cho bảng `travel_bookings` hiện có (thêm cột mới có giá trị default hợp lý để không gãy dữ liệu cũ).

### BE-02. Danh mục chuyến đi & suất chiếu mô phỏng (`src/services/travelCatalogService.ts`)
- Định nghĩa catalog cố định (mô phỏng) cho **3 loại vé**:
  - **Tàu hỏa (`TRAIN`):** các tuyến phổ biến (TP.HCM ↔ Hà Nội, TP.HCM ↔ Đà Nẵng, TP.HCM ↔ Nha Trang, Hà Nội ↔ Hải Phòng...) với mác tàu (`SE1`, `SE3`, `SE7`, `HP1`...), giờ chạy, hạng ghế (`Ngồi mềm điều hòa`, `Giường nằm khoang 6`, `Giường nằm khoang 4`) và đơn giá VND chuỗi số nguyên.
  - **Xe buýt / Xe khách (`BUS`):** các tuyến phổ biến (TP.HCM ↔ Đà Lạt, TP.HCM ↔ Vũng Tàu, TP.HCM ↔ Cần Thơ, Hà Nội ↔ Ninh Bình...) với nhà xe mô phỏng (`FinBus Express`, `Phương Trang (Mô phỏng)`, `Limousine Tuyến Xanh`...), giờ chạy, loại xe và đơn giá VND.
  - **Xem phim (`MOVIE`):** các suất chiếu phim mô phỏng (`FinCinema Quận 1`, `FinCinema Landmark`, `FinCinema Cầu Giấy`...) gồm tên phim (`operator`), cụm rạp (`fromLocation`), phòng chiếu/định dạng (`toLocation`, ví dụ `Phòng 03 - 2D Phụ đề`), giờ bắt đầu – kết thúc (`departTime` – `arriveTime`), loại ghế (`Ghế Thường`, `Ghế VIP`, `Ghế Đôi`) và đơn giá VND chuỗi số nguyên.
- Hàm `searchTravelRoutes({ kind, from?, to?, departDate? })` và `findTravelRoute(routeCode, kind)` để server tự tính `originalAmount = BigInt(unitPrice) * BigInt(seatCount)`.

### BE-03. Service đặt vé an toàn (`src/services/travelBookingService.ts`)
- **`createTravelBooking(input, paymentClient)`:**
  - Validate input: `kind ('BUS' | 'TRAIN' | 'MOVIE')`, `routeCode`, `departDate` (không ở quá khứ), `passengerName`, `passengerPhone` (chuẩn SĐT VN), `seatOrClass`, `seatCount` (1..4), `voucherCode?`, bắt buộc `Idempotency-Key`.
  - Xử lý Idempotency giống `orderService.ts`:
    - Cùng `(userId, idempotencyKey)` + cùng `payloadHash` → trả về booking cũ (`replayed: true`).
    - Cùng `(userId, idempotencyKey)` + khác `payloadHash` → trả `422 IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD`.
  - Server tự tra `route` từ `travelCatalogService` → tính `originalAmount` (tuyệt đối không tin `amount` từ client).
  - Sinh `bookingCode` duy nhất phía server (`FV-TRN-XXXXXX` / `FV-BUS-XXXXXX` / `FV-MOV-XXXXXX`).
  - Tạo record `travel_bookings` ở trạng thái `PENDING_PAYMENT` trong DB transaction.
  - **Ngoài DB transaction**, gọi `paymentClient.checkout`:
    - `type`: `kind === 'TRAIN' ? 'TRAIN_TICKET' : kind === 'MOVIE' ? 'MOVIE_TICKET' : 'BUS_TICKET'`
    - `amount`: `originalAmount`
    - `referenceId`: `booking.id`
    - `idempotencyKey`: `travel-${booking.id}`
    - `voucherCode`: nếu có
  - Lưu `paymentId`, `discountAmount`, `finalAmount`, `voucherCode` vào `travel_bookings`.
  - Nếu `payment-service` trả lỗi 4xx chắc chắn (ví dụ `VOUCHER_*`, `INSUFFICIENT_BALANCE`) → chuyển `booking.status = 'FAILED'` và truyền nguyên mã lỗi về client.

### BE-04. Cập nhật Event Consumer (`src/services/utilityEventsConsumer.ts`)
- Trong `handleUtilityEvent`:
  - Nếu `paymentId` không khớp `utilityOrder`, tra tiếp `transaction.prisma.travelBooking.findUnique({ where: { paymentId } })`.
  - Xử lý chuyển trạng thái nguyên tử (idempotent):
    - `payment.succeeded`: `PENDING_PAYMENT` → `CONFIRMED`.
    - `payment.failed`: `PENDING_PAYMENT` → `FAILED`.
    - `payment.expired`: `PENDING_PAYMENT` → `EXPIRED`.
    - `payment.refunded`: `CONFIRMED | PENDING_PAYMENT` → `REFUNDED`.

### BE-05. Controller & Routes (`src/controllers/travelController.ts`, `src/routes/utilityRoute.ts`)
- `GET /api/utilities/travel/routes` — Tra cứu danh sách chuyến tàu/xe theo `kind`, `from`, `to`, `departDate`.
- `POST /api/utilities/travel/bookings` — Tạo đơn đặt vé `PENDING_PAYMENT` + khởi tạo thanh toán (yêu cầu header `Idempotency-Key`).
- `GET /api/utilities/travel/bookings` — Lấy danh sách vé của user hiện tại (hỗ trợ lọc `kind`, `status`, giới hạn 20–50 vé gần nhất).
- `GET /api/utilities/travel/bookings/:id` — Lấy chi tiết 1 vé của user hiện tại (phục vụ polling trạng thái sau khi xác nhận PIN; kiểm tra `booking.userId === req.auth.userId`).

### BE-06. Mở rộng `PaymentClient` & Types (`src/types/utility.ts`, `src/services/paymentClient.ts`)
- Mở rộng kiểu `CheckoutRequest.type` từ `'PHONE_TOPUP' | 'BILL_PAYMENT'` thành `'PHONE_TOPUP' | 'BILL_PAYMENT' | 'BUS_TICKET' | 'TRAIN_TICKET' | 'MOVIE_TICKET'`.

---

## 4. Phân rã công việc Frontend (`d:\PTPMHDV_Frontend\`)

> Tuân thủ tuyệt đối `AGENTS.md`:
> - **Trang mỏng (`pages/UtilitiesPage.tsx`):** không gọi axios hay `*.api.ts`.
> - **Nhãn bắt buộc:** ghi rõ nhãn **"mô phỏng"** trên giao diện đặt vé Tàu hỏa / Xe buýt / Xem phim.
> - **Tiền tệ:** kiểu `string`, cộng/nhân/so sánh bằng `BigInt` và hiển thị qua `formatVnd` (`lib/format.ts`).
> - **Idempotency:** gửi header `Idempotency-Key` bằng `crypto.randomUUID()`, khóa nút thanh toán khi đang xử lý.
> - **4 trạng thái UI:** dùng `QueryBoundary` đầy đủ Loading (skeleton), Error (nút thử lại), Empty, Success.
> - **Thông báo lỗi:** map theo mã `code` qua `errorMessage()` / `utilitiesErrorMessage()`, không hiện lỗi thô tiếng Anh.

### FE-01. Types, Schemas, API & Queries (`src/features/utilities/`)
- **`types.ts`:** Thêm `TravelKind = 'BUS' | 'TRAIN' | 'MOVIE'`, `TravelBookingStatus`, `TravelRoute`, `CreateTravelBookingPayload`, `TravelBooking`.
- **`schemas.ts`:** Thêm Zod schema cho form đặt vé (người đặt/hành khách, SĐT VN, ngày đi/ngày chiếu, số lượng vé 1–4) và `travelBookingIntent()` phục vụ `resolveIdempotencyKey`.
- **`api.ts`:** Bổ sung `utilitiesApi.getTravelRoutes`, `utilitiesApi.createTravelBooking` (kèm `Idempotency-Key`), `utilitiesApi.listTravelBookings`, `utilitiesApi.getTravelBooking`.
- **`queries.ts`:** Thêm factory keys trong `utilitiesKeys` (`travelRoutes`, `travelBookings`, `travelBookingDetail`) và hooks:
  - `useTravelRoutes(params)`
  - `useTravelBookings()`
  - `useTravelBooking(id)` (polling mỗi 2s cho tới trạng thái cuối `CONFIRMED | FAILED | EXPIRED | REFUNDED`)
  - `useCreateTravelBooking()` (invalidate `travelBookings` và `walletKeys` khi hoàn tất).

### FE-02. Components đặt vé (`src/features/utilities/components/`)
- **`TravelBookingForm.tsx`:**
  - Badge **"Đặt vé mô phỏng"** rõ ràng ở đầu form.
  - Bộ chọn loại vé: **Vé tàu hỏa (`TRAIN`)** | **Vé xe buýt / xe khách (`BUS`)** | **Vé xem phim (`MOVIE`)**.
  - Bộ lọc tương ứng (Điểm đi / Điểm đến / Ngày đi với Tàu & Xe; Cụm rạp / Ngày chiếu với Phim) → danh sách thẻ chuyến / suất chiếu (`TravelRoute`) hiển thị tên hãng/mác tàu/tên phim, giờ đi–giờ đến (hoặc khung giờ chiếu), hạng ghế và giá vé.
  - Form người đặt: Họ tên, SĐT liên hệ, Số lượng vé (1–4) / Hạng ghế.
- **`TravelBookingStatusPanel.tsx`:**
  - Hiển thị trạng thái vé sau khi bấm thanh toán (`Chờ thanh toán` → `Đã xuất vé` / `Thất bại` / `Đã hoàn tiền`), mã đặt chỗ `bookingCode`, thông tin chuyến/suất chiếu, giá gốc – giảm giá voucher – thực trả.
- **`TravelMyTickets.tsx`:**
  - Danh sách **"Vé của tôi"** dùng `QueryBoundary` (đủ 4 trạng thái Loading/Error/Empty/Success), lọc được theo loại vé (Tất cả / Tàu hỏa / Xe buýt / Xem phim), hiển thị mã vé, thông tin chuyến/suất chiếu và trạng thái.

### FE-03. Tích hợp Tab thứ 3 trong `UtilitiesWorkspace.tsx`
- Mở rộng tab của [`UtilitiesWorkspace.tsx`](file:///d:/PTPMHDV_Frontend/src/features/utilities/components/UtilitiesWorkspace.tsx) thành 3 tab:
  1. **Nạp điện thoại di động** (`TOPUP`)
  2. **Thanh toán hóa đơn** (`BILLS`)
  3. **Đặt vé (Tàu / Xe / Phim)** (`TRAVEL`)
- Kết nối Tab `TRAVEL` với:
  - `PaymentSummary` + **`VoucherPickerModal`** (truyền `paymentType = kind === 'TRAIN' ? 'TRAIN_TICKET' : kind === 'MOVIE' ? 'MOVIE_TICKET' : 'BUS_TICKET'` → tự động lọc và preview voucher hợp lệ).
  - **`PinModal`** → xác nhận thanh toán bằng mã PIN (`transactionToken`) → polling `useTravelBooking(bookingId)` đến `CONFIRMED` → tự động `invalidateQueries` làm mới số dư ví và danh sách *"Vé của tôi"*.

---

## 5. Hợp đồng API (`/api/utilities/travel/*`)

| Method | Endpoint | Mô tả | Header / Query / Body chính |
| :---: | :--- | :--- | :--- |
| `GET` | `/api/utilities/travel/routes` | Danh sách chuyến tàu/xe & suất chiếu phim mô phỏng | Query: `kind=BUS\|TRAIN\|MOVIE`, `from?`, `to?`, `departDate?` |
| `POST` | `/api/utilities/travel/bookings` | Tạo đơn đặt vé & khởi tạo thanh toán | Header: `Idempotency-Key`<br>Body: `{ kind, routeCode, departDate, passengerName, passengerPhone, seatOrClass, seatCount, voucherCode? }` |
| `GET` | `/api/utilities/travel/bookings` | Danh sách vé của user hiện tại | Query: `kind?`, `status?` |
| `GET` | `/api/utilities/travel/bookings/:id` | Chi tiết & trạng thái 1 vé (polling) | Path: `id` |

---

## 6. Bộ Test Cases & Tiêu chí Nghiệm thu (Definition of Done)

### Backend (`utilities-service`)
- [ ] **TC-BE-01:** `GET /api/utilities/travel/routes` với `kind=TRAIN`, `kind=BUS`, `kind=MOVIE` trả về danh sách chuyến/suất chiếu đúng định dạng; từ chối `kind=FLIGHT` (`400`).
- [ ] **TC-BE-02:** `POST /api/utilities/travel/bookings` tự tính giá theo catalog phía server, tạo trạng thái `PENDING_PAYMENT`, gọi `payment-service` với `TRAIN_TICKET` / `BUS_TICKET` / `MOVIE_TICKET` và truyền `voucherCode` (nếu có).
- [ ] **TC-BE-03:** Idempotency: gửi trùng `Idempotency-Key` cùng payload trả `200` (`replayed: true`); đổi `routeCode` / `seatCount` / `voucherCode` cùng key trả `422`.
- [ ] **TC-BE-04:** Nhận event `payment.succeeded` → chuyển `PENDING_PAYMENT` → `CONFIRMED`; nhận `payment.failed` / `payment.expired` → `FAILED` / `EXPIRED`; nhận lặp event là idempotent.
- [ ] **TC-BE-05:** `GET /api/utilities/travel/bookings/:id` chặn truy cập vé của người dùng khác (`403` / `404`).
- [ ] **TC-BE-06:** `npm run build` và toàn bộ test trong `utilities-service` pass.

### Frontend (`PTPMHDV_Frontend`)
- [ ] **TC-FE-01:** Tab **Đặt vé (Tàu / Xe / Phim)** hiển thị đầy đủ nhãn *"mô phỏng"*, chuyển đổi mượt giữa Tàu hỏa, Xe buýt & Xem phim, chọn chuyến/suất chiếu và nhập thông tin người đặt.
- [ ] **TC-FE-02:** Chọn voucher qua `VoucherPickerModal` gọi đúng `paymentType` (`TRAIN_TICKET` / `BUS_TICKET` / `MOVIE_TICKET`), hiển thị giảm giá & thực trả bằng `BigInt`/`formatVnd`.
- [ ] **TC-FE-03:** Bấm thanh toán → gửi kèm `Idempotency-Key`, khóa nút khi đang xử lý → mở `PinModal` → xác nhận PIN → polling tới `CONFIRMED` và hiển thị vé trong *"Vé của tôi"*.
- [ ] **TC-FE-04:** Đủ 4 trạng thái Loading / Error / Empty / Success qua `QueryBoundary`.
- [ ] **TC-FE-05:** `npm run check:pages`, `npm run typecheck`, `npm run build`, `eslint` trên các file mới/sửa và Vitest đều pass.
