ALTER TABLE "travel_bookings"
  ALTER COLUMN "payment_id" DROP NOT NULL;

ALTER TABLE "travel_bookings"
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'CONFIRMED',
  ADD COLUMN IF NOT EXISTS "seat_count" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "discount_amount" DECIMAL(20,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "final_amount" DECIMAL(20,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "voucher_code" TEXT,
  ADD COLUMN IF NOT EXISTS "idempotency_key" TEXT,
  ADD COLUMN IF NOT EXISTS "payload_hash" TEXT,
  ADD COLUMN IF NOT EXISTS "failure_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "travel_bookings"
SET "final_amount" = "amount"
WHERE "final_amount" = 0 AND "amount" > 0;

ALTER TABLE "travel_bookings"
  ALTER COLUMN "status" SET DEFAULT 'PENDING_PAYMENT';

CREATE UNIQUE INDEX IF NOT EXISTS "travel_bookings_user_id_idempotency_key_key"
  ON "travel_bookings"("user_id", "idempotency_key");
