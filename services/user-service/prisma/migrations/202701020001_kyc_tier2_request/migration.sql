ALTER TABLE "users"
ADD COLUMN IF NOT EXISTS "tier2_request_status" TEXT,
ADD COLUMN IF NOT EXISTS "tier2_request_reason" TEXT,
ADD COLUMN IF NOT EXISTS "tier2_requested_at" TIMESTAMP(3);
