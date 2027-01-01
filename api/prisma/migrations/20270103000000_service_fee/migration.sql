-- Money that the payment service will not give back, so the owner has to.
ALTER TABLE "payments" ADD COLUMN "refund_by_hand" BOOLEAN NOT NULL DEFAULT false;

-- What owners pay for the service. Nobody does until a moderator names the first month.
ALTER TABLE "owners" ADD COLUMN "fee_from" DATE;

CREATE TYPE "BillStatus" AS ENUM ('OPEN', 'PAID', 'CANCELLED');
CREATE TABLE "service_bills" (
    "id" SERIAL NOT NULL,
    "owner_id" INTEGER NOT NULL,
    "month" DATE NOT NULL,
    "monthly_fee" INTEGER NOT NULL,
    "venues" INTEGER NOT NULL,
    "percent" DOUBLE PRECISION NOT NULL,
    "bookings" INTEGER NOT NULL,
    "turnover" BIGINT NOT NULL,
    "amount" BIGINT NOT NULL,
    "status" "BillStatus" NOT NULL DEFAULT 'OPEN',
    "settled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_bills_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "service_bills_owner_id_month_key" ON "service_bills"("owner_id", "month");
CREATE INDEX "service_bills_status_idx" ON "service_bills"("status");
ALTER TABLE "service_bills" ADD CONSTRAINT "service_bills_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "owners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
