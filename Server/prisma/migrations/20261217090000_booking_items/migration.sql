-- One booking can now hold several machines. Everything that belongs to a single machine (dates, price,
-- meter readings, handover notes, reminders) moves from "Booking" to the new "BookingItem".
-- Every existing booking keeps its reference, status and payments, and gets one item.

CREATE TYPE "BookingItemStatus" AS ENUM ('PENDING', 'RESERVED', 'ON_SITE', 'RETURNED', 'CANCELLED');

CREATE TABLE "BookingItem" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "fleetItemId" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "itemStatus" "BookingItemStatus" NOT NULL DEFAULT 'PENDING',
    "startDate" TIMESTAMP(3),
    "durationMonths" INTEGER NOT NULL,
    "endDate" TIMESTAMP(3),
    "monthlyRateSnapshot" INTEGER NOT NULL,
    "mobilizationFee" INTEGER,
    "activatedAt" TIMESTAMP(3),
    "startMeterReading" DOUBLE PRECISION,
    "dispatchCondition" JSONB,
    "returnedAt" TIMESTAMP(3),
    "endMeterReading" DOUBLE PRECISION,
    "returnCondition" JSONB,
    "removedAt" TIMESTAMP(3),
    "expiryReminderSentAt" TIMESTAMP(3),
    "overdueAlertSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingItem_pkey" PRIMARY KEY ("id")
);

INSERT INTO "BookingItem" ("id", "bookingId", "fleetItemId", "itemStatus", "startDate", "durationMonths", "endDate",
                           "monthlyRateSnapshot", "mobilizationFee", "activatedAt", "startMeterReading", "dispatchCondition",
                           "returnedAt", "endMeterReading", "expiryReminderSentAt", "overdueAlertSentAt", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, b."id", b."fleetItemId",
       (CASE WHEN b."status" IN ('PENDING_REVIEW', 'QUOTED') THEN 'PENDING'
             WHEN b."status" IN ('APPROVED', 'PAID') THEN 'RESERVED'
             WHEN b."status" IN ('ACTIVE', 'OVERDUE') THEN 'ON_SITE'
             WHEN b."status" = 'COMPLETED' THEN 'RETURNED'
             ELSE 'CANCELLED' END)::"BookingItemStatus",
       b."startDate", b."durationMonths", b."endDate", b."monthlyRateSnapshot", b."mobilizationFee",
       b."activatedAt", b."startMeterReading",
       CASE WHEN b."handoverNotes" IS NOT NULL THEN jsonb_build_object('notes', b."handoverNotes") END,
       CASE WHEN b."status" = 'COMPLETED' THEN b."completedAt" END, b."endMeterReading",
       b."expiryReminderSentAt", b."overdueAlertSentAt", b."createdAt", CURRENT_TIMESTAMP
FROM "Booking" b;

-- Stops here, with nothing changed, if any booking was left behind.
DO $$
BEGIN
  IF (SELECT count(*) FROM "Booking") <> (SELECT count(*) FROM "BookingItem") THEN
    RAISE EXCEPTION 'Not every booking was copied';
  END IF;
END $$;

ALTER TABLE "Booking" ADD COLUMN "vatEnabled" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Booking" SET "vatEnabled" = true WHERE "vatAmount" IS NOT NULL;

-- Dropping a column also drops its indexes and foreign key, the old double-booking index included.
ALTER TABLE "Booking"
    DROP COLUMN "fleetItemId",
    DROP COLUMN "durationMonths",
    DROP COLUMN "startDate",
    DROP COLUMN "endDate",
    DROP COLUMN "monthlyRateSnapshot",
    DROP COLUMN "mobilizationFee",
    DROP COLUMN "startMeterReading",
    DROP COLUMN "endMeterReading",
    DROP COLUMN "handoverNotes",
    DROP COLUMN "activatedAt",
    DROP COLUMN "expiryReminderSentAt",
    DROP COLUMN "overdueAlertSentAt";

CREATE INDEX "BookingItem_bookingId_position_idx" ON "BookingItem"("bookingId", "position");
CREATE INDEX "BookingItem_fleetItemId_itemStatus_idx" ON "BookingItem"("fleetItemId", "itemStatus");
CREATE INDEX "BookingItem_itemStatus_endDate_idx" ON "BookingItem"("itemStatus", "endDate");

ALTER TABLE "BookingItem" ADD CONSTRAINT "BookingItem_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BookingItem" ADD CONSTRAINT "BookingItem_fleetItemId_fkey" FOREIGN KEY ("fleetItemId") REFERENCES "FleetItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- One machine, one live lease. Holds even if application code is wrong or bypassed.
CREATE UNIQUE INDEX "BookingItem_one_lock_per_fleet_item" ON "BookingItem" ("fleetItemId")
  WHERE "itemStatus" IN ('RESERVED', 'ON_SITE');

-- Keeps the table out of Supabase's public REST API, like every other table here.
ALTER TABLE "BookingItem" ENABLE ROW LEVEL SECURITY;
