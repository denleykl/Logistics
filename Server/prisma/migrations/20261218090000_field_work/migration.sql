-- Life on site: payment dates per machine, breakdowns, and units swapped in the middle of a lease.
-- Only adds columns and tables. "paidThroughDate" for machines already on site is worked out by the
-- server the first time it runs (src/lib/lease-expiry.ts), because it depends on every receipt.

CREATE TYPE "BreakdownCategory" AS ENUM ('MECHANICAL_HYDRAULIC', 'ELECTRICAL', 'OPERATOR_SITE_DAMAGE', 'ROUTINE_SERVICE');
CREATE TYPE "ResolutionAction" AS ENUM ('EXTEND_END_DATE', 'INVOICE_CREDIT', 'UNIT_SWAPPED', 'NO_CREDIT');
ALTER TABLE "BookingItem" ADD COLUMN     "paidThroughDate" TIMESTAMP(3),
ADD COLUMN     "paymentLateAlertSentAt" TIMESTAMP(3),
ADD COLUMN     "paymentReminderSentAt" TIMESTAMP(3);
CREATE TABLE "BreakdownLog" (
    "id" TEXT NOT NULL,
    "bookingItemId" TEXT NOT NULL,
    "fleetItemId" TEXT NOT NULL,
    "category" "BreakdownCategory" NOT NULL,
    "lessorFault" BOOLEAN NOT NULL,
    "notes" TEXT NOT NULL,
    "reportedAt" TIMESTAMP(3) NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "downtimeDays" INTEGER,
    "resolutionAction" "ResolutionAction",
    "daysAdded" INTEGER NOT NULL DEFAULT 0,
    "creditKes" INTEGER NOT NULL DEFAULT 0,
    "transportKes" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BreakdownLog_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "SwappedUnit" (
    "id" TEXT NOT NULL,
    "bookingItemId" TEXT NOT NULL,
    "fleetItemId" TEXT NOT NULL,
    "breakdownId" TEXT NOT NULL,
    "onSiteFrom" TIMESTAMP(3) NOT NULL,
    "onSiteTo" TIMESTAMP(3) NOT NULL,
    "startMeterReading" DOUBLE PRECISION,
    "endMeterReading" DOUBLE PRECISION,
    "dispatchCondition" JSONB,
    CONSTRAINT "SwappedUnit_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BreakdownLog_bookingItemId_reportedAt_idx" ON "BreakdownLog"("bookingItemId", "reportedAt");
CREATE INDEX "BreakdownLog_fleetItemId_reportedAt_idx" ON "BreakdownLog"("fleetItemId", "reportedAt");
CREATE UNIQUE INDEX "SwappedUnit_breakdownId_key" ON "SwappedUnit"("breakdownId");
CREATE INDEX "SwappedUnit_bookingItemId_onSiteTo_idx" ON "SwappedUnit"("bookingItemId", "onSiteTo");
CREATE INDEX "SwappedUnit_fleetItemId_idx" ON "SwappedUnit"("fleetItemId");
CREATE INDEX "BookingItem_itemStatus_paidThroughDate_idx" ON "BookingItem"("itemStatus", "paidThroughDate");
ALTER TABLE "BreakdownLog" ADD CONSTRAINT "BreakdownLog_bookingItemId_fkey" FOREIGN KEY ("bookingItemId") REFERENCES "BookingItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BreakdownLog" ADD CONSTRAINT "BreakdownLog_fleetItemId_fkey" FOREIGN KEY ("fleetItemId") REFERENCES "FleetItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SwappedUnit" ADD CONSTRAINT "SwappedUnit_bookingItemId_fkey" FOREIGN KEY ("bookingItemId") REFERENCES "BookingItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SwappedUnit" ADD CONSTRAINT "SwappedUnit_fleetItemId_fkey" FOREIGN KEY ("fleetItemId") REFERENCES "FleetItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SwappedUnit" ADD CONSTRAINT "SwappedUnit_breakdownId_fkey" FOREIGN KEY ("breakdownId") REFERENCES "BreakdownLog"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A machine has at most one open breakdown.
CREATE UNIQUE INDEX "BreakdownLog_one_open_per_item" ON "BreakdownLog" ("bookingItemId") WHERE "resolvedAt" IS NULL;

-- Keeps the tables out of Supabase's public REST API, like every other table here.
ALTER TABLE "BreakdownLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SwappedUnit" ENABLE ROW LEVEL SECURITY;
