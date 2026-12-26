-- CreateEnum
CREATE TYPE "VoucherDiscountType" AS ENUM ('FIXED', 'PERCENT');

-- CreateEnum
CREATE TYPE "VoucherStatus" AS ENUM ('ACTIVE', 'PAUSED');

-- CreateEnum
CREATE TYPE "UserVoucherStatus" AS ENUM ('CLAIMED', 'RESERVED', 'USED', 'EXPIRED');

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "discountAmount" DECIMAL(20,2),
ADD COLUMN     "originalAmount" DECIMAL(20,2),
ADD COLUMN     "userVoucherId" UUID,
ADD COLUMN     "voucherCode" VARCHAR(50);

-- CreateTable
CREATE TABLE "Voucher" (
    "id" UUID NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "discountType" "VoucherDiscountType" NOT NULL,
    "discountValue" DECIMAL(20,2) NOT NULL,
    "maxDiscountAmount" DECIMAL(20,2),
    "minOrderAmount" DECIMAL(20,2) NOT NULL DEFAULT 0,
    "applicableTypes" TEXT[],
    "totalQuota" INTEGER NOT NULL,
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "perUserLimit" INTEGER NOT NULL DEFAULT 1,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "status" "VoucherStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Voucher_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserVoucher" (
    "id" UUID NOT NULL,
    "userId" VARCHAR(50) NOT NULL,
    "voucherId" UUID NOT NULL,
    "status" "UserVoucherStatus" NOT NULL DEFAULT 'CLAIMED',
    "paymentId" UUID,
    "claimedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserVoucher_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Voucher_code_key" ON "Voucher"("code");

-- CreateIndex
CREATE INDEX "Voucher_status_startAt_endAt_idx" ON "Voucher"("status", "startAt", "endAt");

-- CreateIndex
CREATE INDEX "UserVoucher_userId_status_idx" ON "UserVoucher"("userId", "status");

-- CreateIndex
CREATE INDEX "UserVoucher_voucherId_userId_idx" ON "UserVoucher"("voucherId", "userId");

-- CreateIndex
CREATE INDEX "UserVoucher_paymentId_idx" ON "UserVoucher"("paymentId");

-- CreateIndex
CREATE INDEX "Payment_userVoucherId_idx" ON "Payment"("userVoucherId");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_userVoucherId_fkey" FOREIGN KEY ("userVoucherId") REFERENCES "UserVoucher"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserVoucher" ADD CONSTRAINT "UserVoucher_voucherId_fkey" FOREIGN KEY ("voucherId") REFERENCES "Voucher"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
