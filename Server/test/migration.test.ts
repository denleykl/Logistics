import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { migrate, query, resetDatabase } from './harness'

/** Upgrades a database that has lived through both the freight and the wet-lease eras. */
before(async () => {
  await resetDatabase()
  await migrate(0, 1)
  await query(`
    INSERT INTO "Driver" (id, name, phone) VALUES ('d1', 'Otieno', '+254700000001');
    INSERT INTO "Vehicle" (id, plate, type, status, "driverId") VALUES ('v1', 'KDA 001A', 'Box truck', 'ON_JOB', 'd1'), ('v2', 'KDA 002A', 'Van', 'AVAILABLE', NULL);
    INSERT INTO "Booking" (id, "customerName", "customerEmail", message, status, "vehicleId", "driverId", "updatedAt") VALUES
      ('f1', 'Old', 'o@x.co', 'pallets', 'IN_TRANSIT', 'v1', 'd1', now()), ('f2', 'Old', 'o@x.co', 'x', 'NEW', NULL, NULL, now()), ('f3', 'Old', 'o@x.co', 'x', 'INVOICED', 'v2', NULL, now());
    INSERT INTO "StaffUser" (id, name, email, "passwordHash", role) VALUES ('s1', 'Den', 'Denleykl@test.com', 'hash', 'admin'), ('s2', 'Dis', 'd@test.com', 'hash', 'dispatcher');`)
  await migrate(1, 2)
  await query(`
    INSERT INTO "Vehicle" (id, plate, type, status, category, "monthlyRate", "capacitySpecs") VALUES
      ('v3', 'KHMA 1A', 'JCB 3CX', 'BOOKED', 'HEAVY_MACHINERY', 720000, '1 m3'), ('v4', 'KDB 4B', 'Hilux', 'AVAILABLE', 'PICKUP', 200000, NULL), ('v5', 'KDB 5B', 'Tipper', 'MAINTENANCE', 'TRUCK', 600000, NULL);
    INSERT INTO "Booking" (id, "referenceCode", "customerName", "customerEmail", "companyName", message, "workDescription", status, "heldFromStatus", "vehicleId", destination, "leaseMonths", "baseMonthlyRate", "finalMonthlyRate", "mobilizationFee", "finalQuotedAmount", "endDate", "createdAt", "updatedAt") VALUES
      ('q1', 'QTE-1', 'K', 'k@x.co', 'K Ltd', 'w', 'dig', 'ACTIVE', NULL, 'v3', 'Ruiru', 3, 720000, 720000, 40000, 2200000, now() + interval '80 day', now(), now()),
      ('q2', 'QTE-2', 'L', 'l@x.co', 'L Ltd', 'w', 'dig', 'ON_HOLD', 'APPROVED', 'v4', NULL, 1, 200000, NULL, 0, 200000, NULL, now() - interval '1 day', now()),
      ('q3', 'QTE-3', 'M', 'm@x.co', 'M Ltd', 'w', 'dig', 'APPROVED', NULL, 'v4', 'Thika', 1, 200000, 200000, 0, 200000, NULL, now(), now());
    INSERT INTO "PaymentTransaction" (id, "bookingId", provider, "transactionCode", amount) VALUES ('p1', 'q1', 'MPESA', 'sgh8k92lmn', 760000);
    INSERT INTO "ActivityLog" (id, "bookingId", "staffUserId", action) VALUES ('a1', 'q1', 's1', 'QUOTE_SENT');`)
  await migrate(2)
})

after(async () => (await import('../src/lib/prisma')).prisma.$disconnect())

test('lease bookings, payments and history move across', async () => {
  const bookings = await query<{ referenceCode: string; status: string; siteLocation: string; amountPaid: number; paymentReference: string }>('SELECT * FROM "Booking" ORDER BY "referenceCode"')
  assert.deepEqual(bookings.map((b) => [b.referenceCode, b.status]), [['QTE-1', 'ACTIVE'], ['QTE-2', 'APPROVED'], ['QTE-3', 'CANCELLED']])
  assert.equal(bookings[0].siteLocation, 'Ruiru')
  assert.equal(bookings[0].amountPaid, 760_000)
  assert.equal(bookings[0].paymentReference, 'SGH8K92LMN')
  assert.equal((await query('SELECT 1 FROM "AuditLog" WHERE id = \'a1\' AND "staffUserId" = \'s1\'')).length, 1)
})

test('unpriced and out-of-service vehicles stay hidden until reviewed', async () => {
  const items = await query<{ name: string }>('SELECT name FROM "FleetItem" WHERE NOT "isBlacklisted" ORDER BY name')
  assert.deepEqual(items.map((i) => i.name), ['Hilux', 'JCB 3CX'])
})

test('staff keep their logins, with lowercase emails and mapped roles', async () => {
  assert.deepEqual(await query('SELECT email, role FROM "StaffUser" ORDER BY email'), [{ email: 'd@test.com', role: 'OPERATIONS' }, { email: 'denleykl@test.com', role: 'ADMIN' }])
})

test('nothing is lost: every old row is still in legacy_freight', async () => {
  const [row] = await query('SELECT (SELECT count(*)::int FROM legacy_freight."Booking") b, (SELECT count(*)::int FROM legacy_freight."Vehicle") v, (SELECT count(*)::int FROM legacy_freight."Driver") d')
  assert.deepEqual(row, { b: 6, v: 5, d: 1 })
})

test('every table is closed to the Supabase REST API', async () => {
  const open = await query(`SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND NOT relrowsecurity`)
  assert.deepEqual(open, [])
})

test('bookings with one machine become bookings with a list of one, and nothing is lost', async () => {
  await resetDatabase()
  await migrate(0, 4)
  const statuses = ['PENDING_REVIEW', 'QUOTED', 'APPROVED', 'PAID', 'ACTIVE', 'OVERDUE', 'COMPLETED', 'REJECTED', 'CANCELLED']
  for (const [n, status] of statuses.entries()) {
    await query(`INSERT INTO "FleetItem" (id, name, category, "registrationOrAssetCode", "monthlyRateKes", "updatedAt") VALUES ($1, 'Canter', 'MEDIUM_CARGO', $1, 330000, now())`, [`u${n}`])
    await query(
      `INSERT INTO "Booking" (id, "referenceCode", status, "fleetItemId", "clientName", "companyName", "clientEmail", "siteLocation", "durationMonths", "startDate", "endDate", "monthlyRateSnapshot", "mobilizationFee", "vatAmount", "totalQuoteAmount", "amountPaid", "startMeterReading", "endMeterReading", "handoverNotes", "activatedAt", "completedAt", "updatedAt")
       VALUES ($1, $1, $2::"BookingStatus", $3, 'K', 'K Ltd', 'k@x.co', 'Ruiru', 3, '2027-01-05', '2027-04-05', 330000, 10000, $4, 1000000, 340000, 100, 900, 'Fuel: Full', '2027-01-05', '2027-04-04', now())`,
      [`b${n}`, status, `u${n}`, n % 2 ? 160_000 : null],
    )
    await query(`INSERT INTO "Payment" (id, "bookingId", method, "mpesaOrBankRef", "amountKes") VALUES ($1, $1, 'BANK_EFT_RTGS', $1, 340000)`, [`b${n}`])
  }
  const before = await query('SELECT id, status, "totalQuoteAmount", "amountPaid" FROM "Booking" ORDER BY id')
  await migrate(4)

  assert.deepEqual(await query('SELECT id, status, "totalQuoteAmount", "amountPaid" FROM "Booking" ORDER BY id'), before)
  assert.equal((await query('SELECT 1 FROM "Payment"')).length, 9)
  const rows = await query<Record<string, unknown>>('SELECT i.*, b."vatEnabled" FROM "BookingItem" i JOIN "Booking" b ON b.id = i."bookingId" ORDER BY b.id')
  assert.deepEqual(rows.map((r) => r.itemStatus), ['PENDING', 'PENDING', 'RESERVED', 'RESERVED', 'ON_SITE', 'ON_SITE', 'RETURNED', 'CANCELLED', 'CANCELLED'])
  assert.deepEqual(rows.map((r) => r.vatEnabled), statuses.map((_, n) => n % 2 === 1))
  for (const [n, r] of rows.entries()) {
    assert.deepEqual(
      [r.fleetItemId, r.durationMonths, r.monthlyRateSnapshot, r.mobilizationFee, r.startMeterReading, r.endMeterReading, r.dispatchCondition, r.removedAt],
      [`u${n}`, 3, 330_000, 10_000, 100, 900, { notes: 'Fuel: Full' }, null],
    )
  }
  await assert.rejects(query(`UPDATE "BookingItem" SET "fleetItemId" = 'u2' WHERE "bookingId" = 'b3'`), /one_lock_per_fleet_item/)
})

test('bookings already accepted get their agreement stored word for word, and the rules they were quoted under', async () => {
  await resetDatabase()
  await migrate(0, 6)
  const statuses = ['PENDING_REVIEW', 'QUOTED', 'ACTIVE', 'CANCELLED', 'COMPLETED']
  const versions = ['DL-2026.2', 'DL-2026.1', 'DL-2026.2', null, 'DL-1999.1']
  for (const [n, status] of statuses.entries()) {
    await query(`INSERT INTO "Booking" (id, "referenceCode", status, "clientName", "companyName", "clientEmail", "siteLocation", "vatEnabled", "vatAmount", "totalQuoteAmount", "termsAccepted", "termsAcceptedAt", "termsVersion", "updatedAt")
      VALUES ($1, $1, $2::"BookingStatus", 'K', 'K Ltd', 'k@x.co', 'Ruiru', $3, $4, 1160000, true, now(), $5, now())`, [`b${n}`, status, n === 1 || n === 2, n === 1 || n === 2 ? 160_000 : null, versions[n]])
  }
  const before = await query('SELECT * FROM "Booking" ORDER BY id')
  await migrate(6, 7)

  const rows = await query<Record<string, unknown>>('SELECT * FROM "Booking" ORDER BY id')
  assert.deepEqual(rows.map((r) => [r.vatRate, r.deliveryBasis, r.breakdownCreditDivisor]), [[null, null, null], [0.16, null, 30], [0.16, null, 30], [null, null, 30], [null, null, 30]])
  assert.deepEqual(rows.map(({ vatRate, deliveryBasis, breakdownCreditDivisor, ...rest }) => rest), before, 'nothing else changed')

  const { checkAgreements, acceptedAgreement } = await import('../src/lib/agreements')
  const { readAgreementFiles } = await import('../src/lib/agreement-files')
  const folder = process.env.AGREEMENTS_DIR!
  await checkAgreements('DL-2026.2', folder) // the stored copies match their files, or this throws
  const files = new Map(readAgreementFiles(folder).map((f) => [f.version, f.file?.terms]))
  for (const version of ['DL-2026.1', 'DL-2026.2']) assert.deepEqual(await acceptedAgreement(version), files.get(version))
  assert.deepEqual([await acceptedAgreement('DL-1999.1'), await acceptedAgreement(null)], [null, null])
  await query(`UPDATE "Booking" SET "staffNotes" = 'still works' WHERE id = 'b4'`)
  await assert.rejects(query(`UPDATE "Booking" SET "vatRate" = NULL WHERE id = 'b1'`), /vat_rate_recorded/)
  await assert.rejects(query(`UPDATE "Booking" SET "breakdownCreditDivisor" = NULL WHERE id = 'b2'`), /credit_rule_recorded/)
})

test('machines already quoted keep the delivery line they show today, and their totals', async () => {
  await resetDatabase()
  await migrate(0, 7)
  await query(`INSERT INTO "AgreementVersion" VALUES ('DL-T', 'today', '[]', '[]', 'x')`)
  const cases = [['ONE_WAY', 'EARTHMOVING', 40_000], ['ONE_WAY', 'HEAVY_HAULAGE', 0], ['ROUND_TRIP', 'HEAVY_EXCAVATION', 75_000], ['ROUND_TRIP', 'LIGHT_COMMERCIAL', 5_000], [null, 'EARTHMOVING', 40_000], [null, 'EARTHMOVING', null]] as const
  for (const [n, [basis, category, fee]] of cases.entries()) {
    await query(`INSERT INTO "FleetItem" (id, name, category, "registrationOrAssetCode", "monthlyRateKes", "updatedAt") VALUES ($1, 'M', $2::"FleetCategory", $1, 330000, now())`, [`u${n}`, category])
    await query(`INSERT INTO "Booking" (id, "referenceCode", status, "clientName", "companyName", "clientEmail", "siteLocation", "totalQuoteAmount", "amountPaid", "deliveryBasis", "breakdownCreditDivisor", "termsVersion", "updatedAt")
      VALUES ($1, $1, $2::"BookingStatus", 'K', 'K Ltd', 'k@x.co', 'Ruiru', $3, 1000, $4::"DeliveryBasis", 30, 'DL-T', now())`, [`b${n}`, fee === null ? 'PENDING_REVIEW' : 'ACTIVE', fee === null ? null : 990_000 + fee, basis])
    await query(`INSERT INTO "BookingItem" (id, "bookingId", "fleetItemId", "durationMonths", "monthlyRateSnapshot", "mobilizationFee", "updatedAt") VALUES ($1, $2, $3, 3, 330000, $4, now())`, [`i${n}`, `b${n}`, `u${n}`, fee])
  }
  const all = () => Promise.all([query('SELECT * FROM "Booking" ORDER BY id'), query<Record<string, unknown>>('SELECT * FROM "BookingItem" ORDER BY id')])
  const [bookings, items] = await all()
  await migrate(7)
  const [bookingsAfter, itemsAfter] = await all()
  assert.deepEqual(itemsAfter.map((i) => i.deliveryLabel), ['One-way low-bed delivery', 'One-way delivery', 'Low-bed delivery and collection', 'Delivery and collection', 'Delivery', null])
  assert.deepEqual(bookingsAfter, bookings)
  assert.deepEqual(itemsAfter.map(({ deliveryLabel, ...rest }) => rest), items, 'nothing else changed')
})

test('a new database gets no legacy schema', async () => {
  await resetDatabase()
  await migrate()
  assert.deepEqual(await query(`SELECT nspname FROM pg_namespace WHERE nspname = 'legacy_freight'`), [])
  assert.deepEqual(await query('SELECT version FROM "AgreementVersion"'), [], 'nor agreements nobody has accepted')
})
