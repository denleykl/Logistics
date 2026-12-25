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
  await migrate(7, 8)
  const [bookingsAfter, itemsAfter] = await all()
  assert.deepEqual(itemsAfter.map((i) => i.deliveryLabel), ['One-way low-bed delivery', 'One-way delivery', 'Low-bed delivery and collection', 'Delivery and collection', 'Delivery', null])
  assert.deepEqual(bookingsAfter, bookings)
  assert.deepEqual(itemsAfter.map(({ deliveryLabel, ...rest }) => rest), items, 'nothing else changed')
})

test('every quoted booking gets a version 1 with the figures it has, and nothing else moves', async () => {
  await resetDatabase()
  await migrate(0, 8)
  await query(`INSERT INTO "AgreementVersion" VALUES ('DL-T', 'today', '[]', '[]', 'x')`)
  // status, VAT, whether a machine was swapped after the quote
  const cases = [['PENDING_REVIEW', false, false], ['QUOTED', true, false], ['QUOTED', false, true], ['APPROVED', true, false], ['ACTIVE', false, false], ['CANCELLED', true, false]] as const
  for (const [n, [status, vat, swapped]] of cases.entries()) {
    const quoted = status !== 'PENDING_REVIEW'
    for (const m of [0, 1]) await query(`INSERT INTO "FleetItem" (id, name, category, "registrationOrAssetCode", "monthlyRateKes", "updatedAt") VALUES ($1, 'Canter', 'MEDIUM_CARGO', $1, 333333, now())`, [`u${n}${m}`])
    const net = 333_333 * 3 * 2 + 10_000
    const vatAmount = vat ? Math.round(net * 0.16) : 0
    await query(`INSERT INTO "Booking" (id, "referenceCode", status, "clientName", "companyName", "clientEmail", "siteLocation", "kraPin", "vatEnabled", "vatRate", "vatAmount", "totalQuoteAmount", "deliveryBasis", "breakdownCreditDivisor", "quotedAt", "termsVersion", "updatedAt")
      VALUES ($1, $2, $3::"BookingStatus", 'K', 'K Ltd', 'k@x.co', 'Ruiru', 'P051234567X', $4, $5, $6, $7, $8::"DeliveryBasis", $9, $10, 'DL-T', now())`,
      [`b${n}`, `LGS-2026-000${n}`, status, vat, vat ? 0.16 : null, vat ? vatAmount : null, quoted ? net + vatAmount : null, quoted ? 'ONE_WAY' : null, quoted ? 30 : null, quoted ? '2026-12-01T08:00:00Z' : null])
    for (const m of [0, 1]) {
      await query(`INSERT INTO "BookingItem" (id, "bookingId", "fleetItemId", position, "durationMonths", "startDate", "monthlyRateSnapshot", "mobilizationFee", "deliveryLabel", "updatedAt") VALUES ($1, $2, $3, $4, 3, '2026-12-20T21:00:00Z', 333333, $5, $6, now())`,
        [`i${n}${m}`, `b${n}`, `u${n}${m}`, m, quoted ? 5_000 : null, quoted ? 'One-way delivery' : null])
    }
    if (swapped) await query(`INSERT INTO "AuditLog" (id, "bookingId", action, "createdAt") VALUES ('a', $1, 'MACHINE_SWAPPED', '2026-12-02T08:00:00Z')`, [`b${n}`])
  }
  const all = () => Promise.all([query<Record<string, unknown>>('SELECT * FROM "Booking" ORDER BY id'), query('SELECT * FROM "BookingItem" ORDER BY id')])
  const [bookings, items] = await all()
  await migrate(8, 9)
  const [after, itemsAfter] = await all()
  assert.deepEqual(after.map(({ clientType, taxReference, quoteOutdatedAt, declinedByClientAt, ...rest }) => rest), bookings)
  assert.deepEqual(itemsAfter, items)
  assert.deepEqual(after.map((b) => [b.clientType, b.declinedByClientAt, b.quoteOutdatedAt !== null]), cases.map(([, , swapped]) => [null, null, swapped]))

  const versions = await query<{ bookingId: string; number: number; snapshot: Record<string, unknown>; changes: unknown[]; acceptedAt: null; quotedAt: Date; sentAt: Date }>('SELECT r.*, b."quotedAt" FROM "QuoteRevision" r JOIN "Booking" b ON b.id = r."bookingId" ORDER BY "bookingId"')
  assert.deepEqual(versions.map((v) => [v.bookingId, v.number, v.changes, v.acceptedAt]), [1, 2, 3, 4, 5].map((n) => [`b${n}`, 1, [], null]))
  // The same figures the server works out when it sends a quote.
  const { snapshotOf } = await import('../src/lib/quote-revisions')
  const [{ start }] = await query<{ start: string }>(`SELECT to_char("startDate", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS start FROM "BookingItem" LIMIT 1`)
  const line = (n: number, m: number) => ({ id: `i${n}${m}`, removedAt: null, startDate: new Date(start), durationMonths: 3, monthlyRateSnapshot: 333_333, mobilizationFee: 5_000, deliveryLabel: 'One-way delivery', fleetItem: { name: 'Canter', registrationOrAssetCode: `u${n}${m}` } })
  for (const v of versions) {
    const n = Number(v.bookingId[1])
    assert.deepEqual(v.snapshot, snapshotOf([line(n, 0), line(n, 1)], { vatRate: cases[n][1] ? 0.16 : null, deliveryBasis: 'ONE_WAY', breakdownCreditDivisor: 30 }))
    assert.deepEqual(v.sentAt, v.quotedAt)
  }
})

test('the conversation starts empty, and adding it changes no booking', async () => {
  const all = () => Promise.all(['Booking', 'BookingItem', 'QuoteRevision'].map((table) => query(`SELECT * FROM "${table}" ORDER BY id`)))
  const before = await all()
  assert.equal(before[0].length, 6)
  await migrate(9, 10)
  assert.deepEqual(await all(), before)
  assert.deepEqual(await query('SELECT * FROM "BookingMessage"'), [])
  const add = (author: string, body: string, staff: string | null = null) => query(`INSERT INTO "BookingMessage" (id, "bookingId", author, body, "staffUserId") VALUES (gen_random_uuid()::text, 'b1', $1::"MessageAuthor", $2, $3)`, [author, body, staff])
  await assert.rejects(add('CLIENT', '  '), /body_not_blank/)
  await assert.rejects(add('CLIENT', 'x', 'someone'), /staff_wrote_it/)
  await assert.rejects(query(`DELETE FROM "Booking" WHERE id = 'b1'`))
})

test('a new database gets no legacy schema', async () => {
  await resetDatabase()
  await migrate()
  assert.deepEqual(await query(`SELECT nspname FROM pg_namespace WHERE nspname = 'legacy_freight'`), [])
  assert.deepEqual(await query('SELECT version FROM "AgreementVersion"'), [], 'nor agreements nobody has accepted')
})

test('phase 1 migration adds alert columns, RLS, partial index, and backfills blacklisted units', async () => {
  await resetDatabase()
  await migrate(0, 10)
  await query(`
    INSERT INTO "FleetItem" (id, name, category, "registrationOrAssetCode", "monthlyRateKes", "isBlacklisted", "blacklistReason", "blacklistedAt", "updatedAt")
    VALUES
      ('u-blk', 'Blacklisted Unit', 'EARTHMOVING', 'KAA 111A', 500000, true, 'Engine overhaul', '2026-12-01T09:00:00Z', now()),
      ('u-ok', 'Active Unit', 'EARTHMOVING', 'KAA 222B', 500000, false, NULL, NULL, now());
  `)
  await migrate(10, 11)
  const outages = await query<{ fleetItemId: string; reason: string; source: string; endedAt: Date | null }>('SELECT "fleetItemId", reason, source, "endedAt" FROM "FleetOutage"')
  assert.deepEqual(outages, [{ fleetItemId: 'u-blk', reason: 'Engine overhaul', source: 'MANUAL_BLACKLIST', endedAt: null }])
  await assert.rejects(
    query(`INSERT INTO "FleetOutage" (id, "fleetItemId", reason, source) VALUES ('dup', 'u-blk', 'Second', 'MANUAL_BLACKLIST')`),
    /FleetOutage_one_open_per_fleet_item/,
  )
  const rls = await query<{ relrowsecurity: boolean }>(`SELECT relrowsecurity FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname = 'FleetOutage'`)
  assert.deepEqual(rls, [{ relrowsecurity: true }])
})

test('phase 2a migration backfills Payment.paidAt, adds Refund with RLS & constraints, eTIMS refs, and report indexes', async () => {
  await resetDatabase()
  await migrate(0, 11)
  await query(`
    INSERT INTO "Booking" (id, "referenceCode", status, "clientName", "companyName", "clientEmail", "siteLocation", "breakdownCreditDivisor", "updatedAt")
    VALUES ('b-p2a', 'LGS-2026-0999', 'PAID', 'Kamau', 'Kamau Ltd', 'k@x.co', 'Thika', 30, now());
    INSERT INTO "Payment" (id, "bookingId", method, "mpesaOrBankRef", "amountKes", "createdAt")
    VALUES ('pay-old', 'b-p2a', 'BANK_EFT_RTGS', 'OLDREF123', 500000, '2026-12-01T08:00:00Z');
    INSERT INTO "StaffUser" (id, email, "passwordHash", name, role)
    VALUES ('fin-1', 'fin@x.co', 'hash', 'Finance', 'FINANCE');
  `)
  await migrate(11, 12)

  // Payment.paidAt backfilled from historic createdAt
  const [pay] = await query<{ paidAt: Date; createdAt: Date }>('SELECT "paidAt", "createdAt" FROM "Payment" WHERE id = \'pay-old\'')
  assert.deepEqual(pay.paidAt, pay.createdAt)

  // Refund RLS enabled
  const rls = await query<{ relrowsecurity: boolean }>(`SELECT relrowsecurity FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname = 'Refund'`)
  assert.deepEqual(rls, [{ relrowsecurity: true }])

  // Refund CHECK ("amountKes" >= 1) and unique ref
  await assert.rejects(
    query(`INSERT INTO "Refund" (id, "bookingId", "amountKes", method, "mpesaOrBankRef", reason, "recordedById") VALUES ('r-bad', 'b-p2a', 0, 'BANK_EFT_RTGS', 'REFZERO1', 'bad', 'fin-1')`),
    /Refund_amountKes_positive/,
  )
  await query(`INSERT INTO "Refund" (id, "bookingId", "amountKes", method, "mpesaOrBankRef", reason, "etimsCreditNoteRef", "recordedById") VALUES ('r-ok', 'b-p2a', 100000, 'BANK_EFT_RTGS', 'REFOK1', 'Overpayment', 'CN-001', 'fin-1')`)
  await assert.rejects(
    query(`INSERT INTO "Refund" (id, "bookingId", "amountKes", method, "mpesaOrBankRef", reason, "recordedById") VALUES ('r-dup', 'b-p2a', 1000, 'BANK_EFT_RTGS', 'REFOK1', 'Duplicate', 'fin-1')`),
    /Refund_mpesaOrBankRef_key/,
  )

  // eTIMS columns exist on Booking and BreakdownLog
  await query(`UPDATE "Booking" SET "etimsInvoiceRef" = 'INV-001' WHERE id = 'b-p2a'`)
  const [b] = await query<{ etimsInvoiceRef: string | null }>('SELECT "etimsInvoiceRef" FROM "Booking" WHERE id = \'b-p2a\'')
  assert.equal(b.etimsInvoiceRef, 'INV-001')
  const cols = await query<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'BreakdownLog' AND column_name = 'etimsCreditNoteRef'`)
  assert.equal(cols.length, 1)

  // All 10 date-range report indexes exist
  const expectedIndexes = [
    'Payment_paidAt_idx',
    'Payment_createdAt_idx',
    'Refund_refundedAt_idx',
    'Refund_bookingId_idx',
    'Booking_createdAt_idx',
    'Booking_paidAt_idx',
    'Booking_completedAt_idx',
    'BookingItem_activatedAt_idx',
    'BookingItem_returnedAt_idx',
    'BreakdownLog_reportedAt_idx',
  ]
  const found = new Set(
    (await query<{ indexname: string }>(`SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = ANY($1::text[])`, [expectedIndexes])).map((r) => r.indexname),
  )
  assert.deepEqual(expectedIndexes.filter((name) => !found.has(name)), [])
})

test('phase 2b migration adds holdover columns with defaults and non-negative CHECK constraints', async () => {
  await resetDatabase()
  await migrate(0, 12)
  await query(`
    INSERT INTO "FleetItem" (id, name, category, "registrationOrAssetCode", "monthlyRateKes", "updatedAt")
    VALUES ('u-p2b', 'Backhoe', 'EARTHMOVING', 'KBB 200B', 720000, now());
    INSERT INTO "Booking" (id, "referenceCode", status, "clientName", "companyName", "clientEmail", "siteLocation", "breakdownCreditDivisor", "updatedAt")
    VALUES ('b-p2b', 'LGS-2026-1000', 'ACTIVE', 'Kamau', 'Kamau Ltd', 'k@x.co', 'Thika', 30, now());
    INSERT INTO "BookingItem" (id, "bookingId", "fleetItemId", "durationMonths", "monthlyRateSnapshot", "updatedAt")
    VALUES ('i-p2b', 'b-p2b', 'u-p2b', 3, 720000, now());
  `)
  await migrate(12, 13)

  const [item] = await query<{ holdoverDays: number; holdoverFeeKes: number; holdoverWaiveReason: string | null }>(
    `SELECT "holdoverDays", "holdoverFeeKes", "holdoverWaiveReason" FROM "BookingItem" WHERE id = 'i-p2b'`,
  )
  assert.deepEqual(item, { holdoverDays: 0, holdoverFeeKes: 0, holdoverWaiveReason: null })

  await assert.rejects(
    query(`UPDATE "BookingItem" SET "holdoverDays" = -1 WHERE id = 'i-p2b'`),
    /BookingItem_holdoverDays_nonnegative/,
  )
  await assert.rejects(
    query(`UPDATE "BookingItem" SET "holdoverFeeKes" = -1 WHERE id = 'i-p2b'`),
    /BookingItem_holdoverFeeKes_nonnegative/,
  )

  await query(`UPDATE "BookingItem" SET "holdoverDays" = 3, "holdoverFeeKes" = 72000, "holdoverWaiveReason" = NULL WHERE id = 'i-p2b'`)
  const [updated] = await query<{ holdoverDays: number; holdoverFeeKes: number; holdoverWaiveReason: string | null }>(
    `SELECT "holdoverDays", "holdoverFeeKes", "holdoverWaiveReason" FROM "BookingItem" WHERE id = 'i-p2b'`,
  )
  assert.deepEqual(updated, { holdoverDays: 3, holdoverFeeKes: 72000, holdoverWaiveReason: null })
})

test('phase 3 migration adds LeaseUnit enum, dailyRateKes check, and backfills BookingItem.duration from durationMonths', async () => {
  await resetDatabase()
  await migrate(0, 13)
  await query(`
    INSERT INTO "FleetItem" (id, name, category, "registrationOrAssetCode", "monthlyRateKes", "updatedAt")
    VALUES ('u-p3', 'Excavator', 'HEAVY_EXCAVATION', 'KCC 300C', 1200000, now());
    INSERT INTO "Booking" (id, "referenceCode", status, "clientName", "companyName", "clientEmail", "siteLocation", "breakdownCreditDivisor", "updatedAt")
    VALUES ('b-p3', 'LGS-2026-1001', 'ACTIVE', 'Kamau', 'Kamau Ltd', 'k@x.co', 'Thika', 30, now());
    INSERT INTO "BookingItem" (id, "bookingId", "fleetItemId", "durationMonths", "monthlyRateSnapshot", "updatedAt")
    VALUES ('i-p3', 'b-p3', 'u-p3', 4, 1200000, now());
  `)
  await migrate(13, 14)

  // Existing BookingItem backfilled to MONTHS with duration = durationMonths and dailyRateSnapshot = NULL
  const [item] = await query<{ leaseUnit: string; duration: number; durationMonths: number; dailyRateSnapshot: number | null }>(
    `SELECT "leaseUnit"::text, "duration", "durationMonths", "dailyRateSnapshot" FROM "BookingItem" WHERE id = 'i-p3'`,
  )
  assert.deepEqual(item, { leaseUnit: 'MONTHS', duration: 4, durationMonths: 4, dailyRateSnapshot: null })

  // FleetItem.dailyRateKes allows NULL or >= 1, rejects 0 / negative
  const [unit] = await query<{ dailyRateKes: number | null }>(`SELECT "dailyRateKes" FROM "FleetItem" WHERE id = 'u-p3'`)
  assert.equal(unit.dailyRateKes, null)
  await assert.rejects(query(`UPDATE "FleetItem" SET "dailyRateKes" = 0 WHERE id = 'u-p3'`), /FleetItem_dailyRateKes_positive/)
  await assert.rejects(query(`UPDATE "FleetItem" SET "dailyRateKes" = -500 WHERE id = 'u-p3'`), /FleetItem_dailyRateKes_positive/)
  await query(`UPDATE "FleetItem" SET "dailyRateKes" = 65000 WHERE id = 'u-p3'`)
  assert.equal((await query<{ dailyRateKes: number }>(`SELECT "dailyRateKes" FROM "FleetItem" WHERE id = 'u-p3'`))[0].dailyRateKes, 65_000)

  // BookingItem duration >= 1 and dailyRateSnapshot >= 1 constraints, plus DAYS enum value
  await assert.rejects(query(`UPDATE "BookingItem" SET "duration" = 0 WHERE id = 'i-p3'`), /BookingItem_duration_positive/)
  await assert.rejects(query(`UPDATE "BookingItem" SET "dailyRateSnapshot" = 0 WHERE id = 'i-p3'`), /BookingItem_dailyRateSnapshot_positive/)
  await query(`UPDATE "BookingItem" SET "leaseUnit" = 'DAYS'::"LeaseUnit", "duration" = 5, "dailyRateSnapshot" = 65000 WHERE id = 'i-p3'`)
  const [dailyItem] = await query<{ leaseUnit: string; duration: number; dailyRateSnapshot: number }>(
    `SELECT "leaseUnit"::text, "duration", "dailyRateSnapshot" FROM "BookingItem" WHERE id = 'i-p3'`,
  )
  assert.deepEqual(dailyItem, { leaseUnit: 'DAYS', duration: 5, dailyRateSnapshot: 65_000 })
})
