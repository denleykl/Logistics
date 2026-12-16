# Logistics Server

Express + TypeScript + Prisma (Postgres) backend for the Logistics site.

## Setup

```bash
npm install
cp .env.example .env
# fill in DATABASE_URL at minimum — everything else can stay blank to start
# (email/SMS will log to the console instead of sending until you add real keys)

npm run prisma:migrate -- --name monthly_leasing_flow
npx prisma generate
npm run dev
```

Server runs on http://localhost:4000 by default.

## Creating your first staff login

There's no signup route on purpose — staff accounts should be created directly,
not self-registered. Run this once via `npx prisma studio` (opens a GUI at
http://localhost:5555) or a short script, to insert a row into `StaffUser`
with a bcrypt-hashed password. Example script:

```ts
// scripts/createStaff.ts
import bcrypt from 'bcryptjs'
import { prisma } from '../src/lib/prisma'

async function main() {
  const passwordHash = await bcrypt.hash('choose-a-password', 10)
  await prisma.staffUser.create({
    data: { name: 'Your Name', email: 'you@logistics.com', passwordHash, role: 'admin' },
  })
}
main()
```

## Routes

**Public:**
- `GET /api/quote/fleet` — available, priced lease equipment
- `POST /api/quote` — create a pending monthly-equipment lease request
- `POST /api/payments/mpesa/callback` — authenticated Daraja callback (`x-webhook-token`)

**Staff (send `Authorization: Bearer <token>`):**
- `POST /api/auth/login` — returns the token
- `GET /api/bookings` — all bookings
- `GET /api/bookings?status=PENDING_REVIEW` — pending quote requests
- `GET /api/bookings/:id`
- `PATCH /api/bookings/:id/quote` — body `{ finalMonthlyRate, mobilizationFee }`
- `PATCH /api/bookings/:id/status` — guarded actions: approve, hold/resume, cancel, reject, complete
- `PATCH /api/bookings/:id/start` — start paid lease; wet leases require eligible driver
- `POST /api/payments/manual` — finance/admin payment reconciliation
- `POST /api/payments/credit-override` — admin-only credit terms override with reason

Configure `PAYMENT_INSTRUCTIONS` and `MPESA_WEBHOOK_TOKEN` before production payment processing. The M-Pesa callback accepts the STK callback shape and C2B transaction fields; provider-side callback registration and IP/network controls must also be configured in deployment.
