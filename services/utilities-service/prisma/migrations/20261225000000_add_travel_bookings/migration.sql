CREATE TABLE "travel_bookings" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "payment_id" TEXT NOT NULL,
    "booking_code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "operator" TEXT NOT NULL,
    "route_code" TEXT NOT NULL,
    "from_location" TEXT NOT NULL,
    "to_location" TEXT NOT NULL,
    "depart_date" TEXT NOT NULL,
    "depart_time" TEXT NOT NULL,
    "arrive_time" TEXT NOT NULL,
    "passenger_name" TEXT NOT NULL,
    "passenger_phone" TEXT NOT NULL,
    "seat_or_class" TEXT NOT NULL,
    "amount" DECIMAL(20,2) NOT NULL,
    "booked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "travel_bookings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "travel_bookings_payment_id_key" ON "travel_bookings"("payment_id");
CREATE UNIQUE INDEX "travel_bookings_booking_code_key" ON "travel_bookings"("booking_code");
CREATE INDEX "travel_bookings_user_id_created_at_idx" ON "travel_bookings"("user_id", "created_at");

