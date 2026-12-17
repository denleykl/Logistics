-- Each machine keeps the delivery line it was quoted with. Only adds a column: no price or date is touched.
ALTER TABLE "BookingItem" ADD COLUMN "deliveryLabel" TEXT;

-- Machines already quoted get exactly the line they show today.
UPDATE "BookingItem" i
SET "deliveryLabel" = CASE
  WHEN b."deliveryBasis" IS NULL THEN 'Delivery'
  WHEN b."deliveryBasis" = 'ONE_WAY' THEN CASE WHEN f."category" IN ('EARTHMOVING', 'HEAVY_EXCAVATION') THEN 'One-way low-bed delivery' ELSE 'One-way delivery' END
  ELSE CASE WHEN f."category" IN ('EARTHMOVING', 'HEAVY_EXCAVATION') THEN 'Low-bed delivery and collection' ELSE 'Delivery and collection' END
END
FROM "Booking" b, "FleetItem" f
WHERE b."id" = i."bookingId" AND f."id" = i."fleetItemId" AND i."mobilizationFee" IS NOT NULL;

ALTER TABLE "BookingItem" ADD CONSTRAINT "BookingItem_quoted_with_label" CHECK ("mobilizationFee" IS NULL OR "deliveryLabel" IS NOT NULL);
