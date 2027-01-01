CREATE TABLE "payment_accounts" (
    "id" SERIAL NOT NULL,
    "owner_id" INTEGER NOT NULL,
    "provider" VARCHAR(50) NOT NULL,
    "token" VARCHAR(64) NOT NULL,
    "details" JSONB NOT NULL,
    "sealed" TEXT,
    "retired_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_accounts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "payment_accounts_token_key" ON "payment_accounts"("token");
CREATE INDEX "payment_accounts_owner_id_idx" ON "payment_accounts"("owner_id");
-- Money must never have two places to go.
CREATE UNIQUE INDEX "payment_accounts_one_per_owner" ON "payment_accounts"("owner_id") WHERE "retired_at" IS NULL;
ALTER TABLE "payment_accounts" ADD CONSTRAINT "payment_accounts_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "owners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payments"
  ADD COLUMN "account_id" INTEGER,
  ADD COLUMN "data" JSONB;
ALTER TABLE "payments" ADD CONSTRAINT "payments_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "payment_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Two owners' services may give out the same number.
DROP INDEX "payments_provider_reference_key";
CREATE UNIQUE INDEX "payments_account_id_reference_key" ON "payments"("account_id", "reference");
CREATE UNIQUE INDEX "payments_shared_reference_key" ON "payments"("provider", "reference") WHERE "account_id" IS NULL;
