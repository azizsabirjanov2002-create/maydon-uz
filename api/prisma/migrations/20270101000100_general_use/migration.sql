-- Sport names in any number of languages
ALTER TABLE "sport_categories" ADD COLUMN "names" JSONB;
UPDATE "sport_categories" SET "names" = jsonb_build_object('en', "name_en", 'ru', "name_ru", 'uz', "name_uz");
ALTER TABLE "sport_categories"
  ALTER COLUMN "names" SET NOT NULL,
  DROP COLUMN "name_en",
  DROP COLUMN "name_ru",
  DROP COLUMN "name_uz";

ALTER TABLE "users" ADD COLUMN "language" VARCHAR(8);
ALTER TABLE "fields" ADD COLUMN "price_rules" JSONB NOT NULL DEFAULT '[]';

ALTER TABLE "bookings"
  ADD COLUMN "expires_at" TIMESTAMPTZ(3),
  ADD COLUMN "series_id" UUID,
  ADD COLUMN "reminder_sent_at" TIMESTAMPTZ(3);
CREATE INDEX "bookings_series_id_idx" ON "bookings"("series_id");

CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'REFUND_PENDING', 'REFUNDED');
CREATE TABLE "payments" (
    "id" SERIAL NOT NULL,
    "booking_id" INTEGER NOT NULL,
    "provider" VARCHAR(50) NOT NULL,
    "reference" VARCHAR(200),
    "url" VARCHAR(2000),
    "amount" INTEGER NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "payments_booking_id_idx" ON "payments"("booking_id");
CREATE INDEX "payments_status_idx" ON "payments"("status");
CREATE UNIQUE INDEX "payments_provider_reference_key" ON "payments"("provider", "reference");
ALTER TABLE "payments" ADD CONSTRAINT "payments_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_valid" CHECK ("amount" > 0);

-- A booking that waits for its payment holds the time too.
ALTER TABLE "bookings" DROP CONSTRAINT "no_overlapping_bookings";
ALTER TABLE "bookings"
  ADD CONSTRAINT "no_overlapping_bookings"
  EXCLUDE USING gist (
    "field_id" WITH =,
    "date" WITH =,
    int4range("start_minute", "end_minute" + "buffer_minutes") WITH &&
  )
  WHERE ("status" IN ('AWAITING_PAYMENT', 'CONFIRMED', 'COMPLETED'));

-- It must know when to let go.
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_hold_ends"
  CHECK ("status" <> 'AWAITING_PAYMENT' OR "expires_at" IS NOT NULL);
