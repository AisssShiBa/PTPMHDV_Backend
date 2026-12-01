-- K06: Add nullable merchant metadata columns on Payment for QR checkout & receipt display
ALTER TABLE "Payment"
  ADD COLUMN IF NOT EXISTS "merchantOutletId" VARCHAR(100),
  ADD COLUMN IF NOT EXISTS "merchantBusinessName" VARCHAR(255);
