-- Phase 2B: Overdue holdover billing recorded when late machines are returned.

ALTER TABLE "BookingItem"
  ADD COLUMN "holdoverDays" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "holdoverFeeKes" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "holdoverWaiveReason" TEXT;

ALTER TABLE "BookingItem"
  ADD CONSTRAINT "BookingItem_holdoverDays_nonnegative" CHECK ("holdoverDays" >= 0),
  ADD CONSTRAINT "BookingItem_holdoverFeeKes_nonnegative" CHECK ("holdoverFeeKes" >= 0);
