-- Phase 3: Daily and short-term dry-lease hire.

CREATE TYPE "LeaseUnit" AS ENUM ('MONTHS', 'DAYS');

ALTER TABLE "FleetItem"
  ADD COLUMN "dailyRateKes" INTEGER;

ALTER TABLE "FleetItem"
  ADD CONSTRAINT "FleetItem_dailyRateKes_positive" CHECK ("dailyRateKes" IS NULL OR "dailyRateKes" >= 1);

ALTER TABLE "BookingItem"
  ADD COLUMN "leaseUnit" "LeaseUnit" NOT NULL DEFAULT 'MONTHS',
  ADD COLUMN "duration" INTEGER,
  ADD COLUMN "dailyRateSnapshot" INTEGER;

UPDATE "BookingItem"
  SET "duration" = "durationMonths"
  WHERE "duration" IS NULL;

ALTER TABLE "BookingItem"
  ALTER COLUMN "duration" SET NOT NULL;

ALTER TABLE "BookingItem"
  ADD CONSTRAINT "BookingItem_duration_positive" CHECK ("duration" >= 1),
  ADD CONSTRAINT "BookingItem_dailyRateSnapshot_positive" CHECK ("dailyRateSnapshot" IS NULL OR "dailyRateSnapshot" >= 1);
