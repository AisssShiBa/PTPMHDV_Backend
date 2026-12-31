-- Add T+1 auto-settlement config columns to merchants
ALTER TABLE "merchants"
  ADD COLUMN IF NOT EXISTS "auto_settle_enabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "auto_settle_hour" INTEGER NOT NULL DEFAULT 23,
  ADD COLUMN IF NOT EXISTS "mdr_rate_bps" INTEGER NOT NULL DEFAULT 0;

-- Create Settlement enums (idempotent)
DO $$ BEGIN
  CREATE TYPE "SettlementMode" AS ENUM ('INSTANT_WALLET', 'INSTANT_BANK', 'AUTO_T_PLUS_1');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "SettlementStatus" AS ENUM ('COMPLETED', 'FAILED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Create merchant_settlements table
CREATE TABLE IF NOT EXISTS "merchant_settlements" (
  "id" TEXT NOT NULL,
  "merchant_id" TEXT NOT NULL,
  "owner_id" TEXT NOT NULL,
  "mode" "SettlementMode" NOT NULL,
  "gross_amount" TEXT NOT NULL,
  "fee_amount" TEXT NOT NULL DEFAULT '0',
  "net_amount" TEXT NOT NULL,
  "destination" TEXT NOT NULL,
  "status" "SettlementStatus" NOT NULL DEFAULT 'COMPLETED',
  "wallet_transaction_id" TEXT,
  "reference_id" TEXT NOT NULL,
  "note" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "merchant_settlements_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "merchant_settlements_reference_id_key" ON "merchant_settlements"("reference_id");
CREATE INDEX IF NOT EXISTS "merchant_settlements_merchant_id_created_at_idx" ON "merchant_settlements"("merchant_id", "created_at");
CREATE INDEX IF NOT EXISTS "merchant_settlements_owner_id_created_at_idx" ON "merchant_settlements"("owner_id", "created_at");

DO $$ BEGIN
  ALTER TABLE "merchant_settlements"
    ADD CONSTRAINT "merchant_settlements_merchant_id_fkey"
    FOREIGN KEY ("merchant_id") REFERENCES "merchants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
