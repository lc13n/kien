-- DropIndex
DROP INDEX "order_checks_buyer_id_idx";

-- AlterTable
ALTER TABLE "order_checks" ADD COLUMN     "address_hash" VARCHAR(64),
ADD COLUMN     "completed_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "delivery_failed_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "device_hash" VARCHAR(64),
ADD COLUMN     "high_risk" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "phone_hash" VARCHAR(64),
ADD COLUMN     "returned_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "risk_score" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "voucher_code" VARCHAR(20);

-- CreateIndex
CREATE INDEX "order_checks_buyer_id_created_at_idx" ON "order_checks"("buyer_id", "created_at");

-- CreateIndex
CREATE INDEX "order_checks_phone_hash_idx" ON "order_checks"("phone_hash");

-- CreateIndex
CREATE INDEX "order_checks_address_hash_idx" ON "order_checks"("address_hash");

-- CreateIndex
CREATE INDEX "order_checks_device_hash_idx" ON "order_checks"("device_hash");

-- CreateIndex
CREATE INDEX "order_checks_voucher_code_idx" ON "order_checks"("voucher_code");
