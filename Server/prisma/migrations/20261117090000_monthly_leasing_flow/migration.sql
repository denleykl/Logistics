-- Preserve existing shipment records while mapping their stages to the closest leasing states.
CREATE TYPE "BookingStatus_new" AS ENUM (
  'PENDING_REVIEW', 'QUOTED', 'APPROVED', 'PAID', 'ACTIVE', 'COMPLETED',
  'REJECTED', 'CANCELLED', 'ON_HOLD'
);
ALTER TABLE "Booking" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Booking"
  ALTER COLUMN "status" TYPE "BookingStatus_new"
  USING (
    CASE "status"::text
      WHEN 'NEW' THEN 'PENDING_REVIEW'
      WHEN 'QUOTED' THEN 'QUOTED'
      WHEN 'CONFIRMED' THEN 'APPROVED'
      WHEN 'IN_TRANSIT' THEN 'ACTIVE'
      WHEN 'DELIVERED' THEN 'COMPLETED'
      WHEN 'INVOICED' THEN 'COMPLETED'
    END
  )::"BookingStatus_new";
DROP TYPE "BookingStatus";
ALTER TYPE "BookingStatus_new" RENAME TO "BookingStatus";
ALTER TABLE "Booking" ALTER COLUMN "status" SET DEFAULT 'PENDING_REVIEW';

CREATE TYPE "VehicleStatus_new" AS ENUM ('AVAILABLE', 'BOOKED', 'MAINTENANCE', 'INACTIVE');
ALTER TABLE "Vehicle" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Vehicle"
  ALTER COLUMN "status" TYPE "VehicleStatus_new"
  USING (
    CASE "status"::text
      WHEN 'ON_JOB' THEN 'BOOKED'
      ELSE "status"::text
    END
  )::"VehicleStatus_new";
DROP TYPE "VehicleStatus";
ALTER TYPE "VehicleStatus_new" RENAME TO "VehicleStatus";
ALTER TABLE "Vehicle" ALTER COLUMN "status" SET DEFAULT 'AVAILABLE';

CREATE TYPE "VehicleCategory" AS ENUM ('TRUCK', 'HEAVY_MACHINERY', 'PICKUP', 'TRAILER');
CREATE TYPE "DriverStatus" AS ENUM ('AVAILABLE', 'ON_DUTY', 'OFF_DUTY');
CREATE TYPE "PaymentStatus" AS ENUM ('UNPAID', 'PARTIAL', 'PAID', 'OVERDUE');
CREATE TYPE "PaymentProvider" AS ENUM ('MPESA', 'BANK_TRANSFER', 'CHEQUE', 'MANUAL');
CREATE TYPE "NotificationStatus" AS ENUM ('SENT', 'FAILED');

ALTER TABLE "Booking"
  ADD COLUMN "referenceCode" TEXT,
  ADD COLUMN "companyName" TEXT,
  ADD COLUMN "kraPin" TEXT,
  ADD COLUMN "workDescription" TEXT,
  ADD COLUMN "leaseMonths" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "baseMonthlyRate" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "finalMonthlyRate" DECIMAL(12,2),
  ADD COLUMN "mobilizationFee" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "finalQuotedAmount" DECIMAL(12,2),
  ADD COLUMN "isWetLease" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "paymentStatus" "PaymentStatus" NOT NULL DEFAULT 'UNPAID',
  ADD COLUMN "expectedStartDate" TIMESTAMP(3),
  ADD COLUMN "startDate" TIMESTAMP(3),
  ADD COLUMN "endDate" TIMESTAMP(3),
  ADD COLUMN "heldFromStatus" "BookingStatus";

UPDATE "Booking"
SET "referenceCode" = 'LEGACY-' || "id",
    "companyName" = COALESCE("company", "customerName"),
    "workDescription" = "message";

ALTER TABLE "Booking"
  ALTER COLUMN "referenceCode" SET NOT NULL,
  ALTER COLUMN "companyName" SET NOT NULL,
  ALTER COLUMN "workDescription" SET NOT NULL;
CREATE UNIQUE INDEX "Booking_referenceCode_key" ON "Booking"("referenceCode");
CREATE INDEX "Booking_status_createdAt_idx" ON "Booking"("status", "createdAt");

ALTER TABLE "Driver" ADD COLUMN "status" "DriverStatus" NOT NULL DEFAULT 'AVAILABLE';
UPDATE "Driver" d
SET "status" = 'ON_DUTY'
WHERE EXISTS (
  SELECT 1 FROM "Booking" b
  WHERE b."driverId" = d."id" AND b."status" = 'ACTIVE'
);

ALTER TABLE "Vehicle"
  ADD COLUMN "category" "VehicleCategory" NOT NULL DEFAULT 'TRUCK',
  ADD COLUMN "monthlyRate" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "capacitySpecs" TEXT,
  ADD COLUMN "requiredLicenseClass" TEXT;
CREATE INDEX "Vehicle_status_monthlyRate_idx" ON "Vehicle"("status", "monthlyRate");

CREATE TABLE "PaymentTransaction" (
  "id" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "provider" "PaymentProvider" NOT NULL,
  "transactionCode" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "rawPayload" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PaymentTransaction_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PaymentTransaction_transactionCode_key" ON "PaymentTransaction"("transactionCode");
CREATE INDEX "PaymentTransaction_bookingId_verifiedAt_idx" ON "PaymentTransaction"("bookingId", "verifiedAt");
ALTER TABLE "PaymentTransaction"
  ADD CONSTRAINT "PaymentTransaction_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ActivityLog" (
  "id" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "staffUserId" TEXT,
  "action" TEXT NOT NULL,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ActivityLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ActivityLog_bookingId_createdAt_idx" ON "ActivityLog"("bookingId", "createdAt");
ALTER TABLE "ActivityLog"
  ADD CONSTRAINT "ActivityLog_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ActivityLog_staffUserId_fkey"
  FOREIGN KEY ("staffUserId") REFERENCES "StaffUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "NotificationLog" (
  "id" TEXT NOT NULL,
  "bookingId" TEXT,
  "recipient" TEXT NOT NULL,
  "event" TEXT NOT NULL,
  "status" "NotificationStatus" NOT NULL,
  "failureMessage" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "NotificationLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "NotificationLog_bookingId_createdAt_idx" ON "NotificationLog"("bookingId", "createdAt");
ALTER TABLE "NotificationLog"
  ADD CONSTRAINT "NotificationLog_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "BookingStatusHistory" (
  "id" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "from" "BookingStatus" NOT NULL,
  "to" "BookingStatus" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BookingStatusHistory_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BookingStatusHistory_bookingId_createdAt_idx" ON "BookingStatusHistory"("bookingId", "createdAt");
ALTER TABLE "BookingStatusHistory"
  ADD CONSTRAINT "BookingStatusHistory_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
