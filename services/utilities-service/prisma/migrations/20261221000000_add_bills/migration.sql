CREATE TYPE "BillStatus" AS ENUM ('UNPAID', 'PAID');

CREATE TABLE "bills" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "customer_code" TEXT NOT NULL,
    "customer_name" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "amount" DECIMAL(20,2) NOT NULL,
    "status" "BillStatus" NOT NULL DEFAULT 'UNPAID',
    "utility_order_id" TEXT,
    "provider_ref" TEXT,
    "paid_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bills_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "bills_utility_order_id_key" ON "bills"("utility_order_id");
CREATE UNIQUE INDEX "bills_provider_customer_code_period_key" ON "bills"("provider", "customer_code", "period");
CREATE INDEX "bills_provider_customer_code_status_idx" ON "bills"("provider", "customer_code", "status");
