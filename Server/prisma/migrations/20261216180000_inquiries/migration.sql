-- Callback requests from the homepage.
CREATE TABLE "Inquiry" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "handledAt" TIMESTAMP(3),
    "handledById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Inquiry_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Inquiry_handledAt_createdAt_idx" ON "Inquiry"("handledAt", "createdAt");

ALTER TABLE "Inquiry" ADD CONSTRAINT "Inquiry_handledById_fkey" FOREIGN KEY ("handledById") REFERENCES "StaffUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Keeps the table out of Supabase's public REST API, like every other table here.
ALTER TABLE "Inquiry" ENABLE ROW LEVEL SECURITY;
