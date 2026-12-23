-- Phase 2A: Refunds & reversals, actual payment date (Payment.paidAt), eTIMS references, and report indexes.

-- 1. Actual payment date on Payment, backfilled from createdAt for existing rows.
ALTER TABLE "Payment" ADD COLUMN "paidAt" TIMESTAMP(3);
UPDATE "Payment" SET "paidAt" = "createdAt" WHERE "paidAt" IS NULL;
ALTER TABLE "Payment" ALTER COLUMN "paidAt" SET NOT NULL;
ALTER TABLE "Payment" ALTER COLUMN "paidAt" SET DEFAULT CURRENT_TIMESTAMP;

-- 2. External eTIMS reference fields (no tax API integration).
ALTER TABLE "Booking" ADD COLUMN "etimsInvoiceRef" TEXT;
ALTER TABLE "BreakdownLog" ADD COLUMN "etimsCreditNoteRef" TEXT;

-- 3. Dedicated Refund table (cash-out separated from Payment cash-in).
CREATE TABLE "Refund" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "amountKes" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "mpesaOrBankRef" TEXT NOT NULL,
    "refundedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT NOT NULL,
    "etimsCreditNoteRef" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Refund_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Refund_amountKes_positive" CHECK ("amountKes" >= 1)
);

CREATE UNIQUE INDEX "Refund_mpesaOrBankRef_key" ON "Refund"("mpesaOrBankRef");

ALTER TABLE "Refund" ADD CONSTRAINT "Refund_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "StaffUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Keeps the table out of Supabase's public REST API, like every other table here.
ALTER TABLE "Refund" ENABLE ROW LEVEL SECURITY;

-- 4. Date-range report indexes.
CREATE INDEX "Payment_paidAt_idx" ON "Payment"("paidAt");
CREATE INDEX "Payment_createdAt_idx" ON "Payment"("createdAt");
CREATE INDEX "Refund_refundedAt_idx" ON "Refund"("refundedAt");
CREATE INDEX "Refund_bookingId_idx" ON "Refund"("bookingId");
CREATE INDEX "Booking_createdAt_idx" ON "Booking"("createdAt");
CREATE INDEX "Booking_paidAt_idx" ON "Booking"("paidAt");
CREATE INDEX "Booking_completedAt_idx" ON "Booking"("completedAt");
CREATE INDEX "BookingItem_activatedAt_idx" ON "BookingItem"("activatedAt");
CREATE INDEX "BookingItem_returnedAt_idx" ON "BookingItem"("returnedAt");
CREATE INDEX "BreakdownLog_reportedAt_idx" ON "BreakdownLog"("reportedAt");
