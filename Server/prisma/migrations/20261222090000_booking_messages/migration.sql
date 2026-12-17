-- The conversation on a booking. Only adds a table: nothing about any booking changes.
-- Internal notes stay where they are ("Booking"."staffNotes", "AuditLog"), and nothing is copied from them.

CREATE TYPE "MessageAuthor" AS ENUM ('CLIENT', 'STAFF', 'SYSTEM');

CREATE TABLE "BookingMessage" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "author" "MessageAuthor" NOT NULL,
    "body" TEXT NOT NULL,
    "staffUserId" TEXT,
    "revisionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BookingMessage_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "BookingMessage_body_not_blank" CHECK (btrim("body") <> ''),
    CONSTRAINT "BookingMessage_staff_wrote_it" CHECK ("staffUserId" IS NULL OR "author" = 'STAFF')
);
CREATE INDEX "BookingMessage_bookingId_createdAt_idx" ON "BookingMessage"("bookingId", "createdAt");
ALTER TABLE "BookingMessage" ADD CONSTRAINT "BookingMessage_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BookingMessage" ADD CONSTRAINT "BookingMessage_staffUserId_fkey" FOREIGN KEY ("staffUserId") REFERENCES "StaffUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BookingMessage" ADD CONSTRAINT "BookingMessage_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "QuoteRevision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BookingMessage" ENABLE ROW LEVEL SECURITY;
