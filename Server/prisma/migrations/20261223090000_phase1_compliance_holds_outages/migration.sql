-- Phase 1: expired payment hold alerts, insurance/NTSA expiry alerts, and historical fleet outage tracking.
-- Only adds columns, indexes, and the FleetOutage table; existing BookingItem_one_lock_per_fleet_item is untouched.

-- 1. Hold expiry alert timestamp on Booking
ALTER TABLE "Booking" ADD COLUMN "holdExpiryAlertSentAt" TIMESTAMP(3);
CREATE INDEX "Booking_status_holdExpiresAt_idx" ON "Booking"("status", "holdExpiresAt");

-- 2. Compliance expiry alert timestamps on FleetItem
ALTER TABLE "FleetItem"
  ADD COLUMN "insuranceExpiryAlertSentAt" TIMESTAMP(3),
  ADD COLUMN "ntsaExpiryAlertSentAt" TIMESTAMP(3);
CREATE INDEX "FleetItem_isBlacklisted_insuranceExpiry_idx" ON "FleetItem"("isBlacklisted", "insuranceExpiry");
CREATE INDEX "FleetItem_isBlacklisted_inspectionExpiry_idx" ON "FleetItem"("isBlacklisted", "inspectionExpiry");

-- 3. Historical maintenance & blacklist outages
CREATE TYPE "FleetOutageSource" AS ENUM ('MANUAL_BLACKLIST', 'RETURN_MAINTENANCE', 'BREAKDOWN_SWAP');

CREATE TABLE "FleetOutage" (
    "id" TEXT NOT NULL,
    "fleetItemId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "source" "FleetOutageSource" NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "resolvedById" TEXT,
    "bookingId" TEXT,
    "breakdownLogId" TEXT,

    CONSTRAINT "FleetOutage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FleetOutage_fleetItemId_startedAt_idx" ON "FleetOutage"("fleetItemId", "startedAt");

-- At most one open outage per unit.
CREATE UNIQUE INDEX "FleetOutage_one_open_per_fleet_item" ON "FleetOutage" ("fleetItemId") WHERE "endedAt" IS NULL;

ALTER TABLE "FleetOutage" ADD CONSTRAINT "FleetOutage_fleetItemId_fkey" FOREIGN KEY ("fleetItemId") REFERENCES "FleetItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FleetOutage" ADD CONSTRAINT "FleetOutage_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "StaffUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FleetOutage" ADD CONSTRAINT "FleetOutage_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "StaffUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FleetOutage" ADD CONSTRAINT "FleetOutage_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FleetOutage" ADD CONSTRAINT "FleetOutage_breakdownLogId_fkey" FOREIGN KEY ("breakdownLogId") REFERENCES "BreakdownLog"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Keeps the table out of Supabase's public REST API, like every other table here.
ALTER TABLE "FleetOutage" ENABLE ROW LEVEL SECURITY;

-- Backfill an open outage for any unit currently blacklisted.
INSERT INTO "FleetOutage" ("id", "fleetItemId", "reason", "source", "startedAt")
SELECT gen_random_uuid()::text, "id", COALESCE(NULLIF(btrim("blacklistReason"), ''), 'Blacklisted prior to outage tracking'), 'MANUAL_BLACKLIST'::"FleetOutageSource", "blacklistedAt"
FROM "FleetItem"
WHERE "blacklistedAt" IS NOT NULL;
