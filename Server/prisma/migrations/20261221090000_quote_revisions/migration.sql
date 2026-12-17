-- Quote versions, and the client's answer to them. Only adds things: no price, date or label is touched.

CREATE TYPE "ClientType" AS ENUM ('KENYAN', 'FOREIGN', 'TAX_EXEMPT');
CREATE TYPE "AcceptanceChannel" AS ENUM ('ONLINE', 'PHONE', 'LPO');
ALTER TABLE "Booking" ADD COLUMN "clientType" "ClientType",
ADD COLUMN "taxReference" TEXT,
ADD COLUMN "quoteOutdatedAt" TIMESTAMP(3),
ADD COLUMN "declinedByClientAt" TIMESTAMP(3);

CREATE TABLE "QuoteRevision" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "snapshot" JSON NOT NULL,
    "changes" JSON NOT NULL,
    "note" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentById" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "acceptedVia" "AcceptanceChannel",
    "acceptedById" TEXT,
    "acceptanceNote" TEXT,
    "acceptanceEndedAt" TIMESTAMP(3),
    CONSTRAINT "QuoteRevision_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "QuoteRevision_number_positive" CHECK ("number" > 0),
    CONSTRAINT "QuoteRevision_acceptance_complete" CHECK (("acceptedAt" IS NULL) = ("acceptedVia" IS NULL) AND ("acceptanceEndedAt" IS NULL OR "acceptedAt" IS NOT NULL))
);
CREATE UNIQUE INDEX "QuoteRevision_bookingId_number_key" ON "QuoteRevision"("bookingId", "number");
ALTER TABLE "QuoteRevision" ADD CONSTRAINT "QuoteRevision_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "QuoteRevision" ADD CONSTRAINT "QuoteRevision_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES "StaffUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "QuoteRevision" ADD CONSTRAINT "QuoteRevision_acceptedById_fkey" FOREIGN KEY ("acceptedById") REFERENCES "StaffUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "QuoteRevision" ENABLE ROW LEVEL SECURITY;

-- Every booking that has a quote gets version 1, from its figures as they stand.
INSERT INTO "QuoteRevision" ("id", "bookingId", "number", "snapshot", "changes", "sentAt")
SELECT 'v1-' || b."id", b."id", 1,
  json_build_object(
    'machines', m."machines",
    'rental', m."rental",
    'mobilization', m."mobilization",
    'vatRate', b."vatRate",
    'vatAmount', b."vatAmount",
    'total', b."totalQuoteAmount",
    'upfrontDue', m."upfront" + floor(m."upfront" * COALESCE(b."vatRate", 0) + 0.5)::int,
    'deliveryBasis', b."deliveryBasis",
    'breakdownCreditDivisor', b."breakdownCreditDivisor"
  ),
  '[]', COALESCE(b."quotedAt", b."createdAt")
FROM "Booking" b
JOIN LATERAL (
  SELECT
    json_agg(json_build_object(
      'itemId', i."id", 'name', f."name", 'plate', f."registrationOrAssetCode",
      'startDate', to_char(i."startDate", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'durationMonths', i."durationMonths",
      'monthlyRate', i."monthlyRateSnapshot", 'mobilizationFee', COALESCE(i."mobilizationFee", 0), 'deliveryLabel', COALESCE(i."deliveryLabel", 'Delivery')
    ) ORDER BY i."position", i."id") AS "machines",
    sum(i."monthlyRateSnapshot" * i."durationMonths")::int AS "rental",
    sum(COALESCE(i."mobilizationFee", 0))::int AS "mobilization",
    sum(i."monthlyRateSnapshot" + COALESCE(i."mobilizationFee", 0))::int AS "upfront"
  FROM "BookingItem" i JOIN "FleetItem" f ON f."id" = i."fleetItemId"
  WHERE i."bookingId" = b."id" AND i."removedAt" IS NULL
) m ON m."machines" IS NOT NULL
WHERE b."totalQuoteAmount" IS NOT NULL;

-- Quotes whose machines were swapped or removed after they went out.
UPDATE "Booking" b SET "quoteOutdatedAt" = a."at"
FROM (SELECT "bookingId", max("createdAt") AS "at" FROM "AuditLog" WHERE "action" IN ('MACHINE_SWAPPED', 'MACHINE_REMOVED') GROUP BY "bookingId") a
WHERE a."bookingId" = b."id" AND b."status" = 'QUOTED' AND a."at" > b."quotedAt";

-- What was sent stays as it was sent. Only the answer may be added, once, and later ended, once.
CREATE FUNCTION "quote_revision_is_kept"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     OR (NEW."id", NEW."bookingId", NEW."number", NEW."snapshot"::text, NEW."changes"::text, NEW."note", NEW."sentAt")
        IS DISTINCT FROM
        (OLD."id", OLD."bookingId", OLD."number", OLD."snapshot"::text, OLD."changes"::text, OLD."note", OLD."sentAt")
     OR (OLD."acceptedAt" IS NOT NULL AND (NEW."acceptedAt", NEW."acceptedVia", NEW."acceptanceNote") IS DISTINCT FROM (OLD."acceptedAt", OLD."acceptedVia", OLD."acceptanceNote"))
     OR (OLD."acceptanceEndedAt" IS NOT NULL AND NEW."acceptanceEndedAt" IS DISTINCT FROM OLD."acceptanceEndedAt") THEN
    RAISE EXCEPTION 'A quote version cannot be changed once it is sent';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "QuoteRevision_kept" BEFORE UPDATE OR DELETE ON "QuoteRevision"
  FOR EACH ROW EXECUTE FUNCTION "quote_revision_is_kept"();
