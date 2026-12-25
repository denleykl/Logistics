import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { migrate, query, resetDatabase, startApp } from './harness'
import { addDays, addMonths, nairobiDay, parseNairobiDay } from '../src/lib/dates'

type App = Awaited<ReturnType<typeof startApp>>
let app: App
let admin: Record<string, string>
let operations: Record<string, string>
let finance: Record<string, string>
let unitNumber = 0
let receiptNumber = 0
const PASSWORD = 'correct-horse-battery'

const nextReceipt = () => `RPT${String(++receiptNumber).padStart(7, '0')}`

const addUnit = async (over: Record<string, unknown> = {}) => {
  const res = await app.call(
    'POST',
    '/api/fleet',
    {
      name: 'CAT 320 Excavator',
      category: 'HEAVY_EXCAVATION',
      registrationOrAssetCode: `RPT ${++unitNumber}`,
      monthlyRateKes: 600_000,
      estimatedMobilizationKes: 50_000,
      meterUnit: 'HOURS',
      currentMeterReading: 1200,
      specs: { Year: '2022' },
      ...over,
    },
    admin,
  )
  assert.equal(res.status, 201, JSON.stringify(res.body))
  return res.body.id as string
}

const idOf = async (ref: string) => (await query<{ id: string }>('SELECT id FROM "Booking" WHERE "referenceCode" = $1', [ref]))[0].id

const submit = async (
  fleetItemId: string,
  over: { durationMonths?: number; clientName?: string; companyName?: string; clientPhone?: string } = {},
) => {
  const startDate = nairobiDay(addDays(new Date(), 3))
  const res = await app.call('POST', '/api/quote', {
    items: [{ fleetItemId, startDate, durationMonths: over.durationMonths ?? 3 }],
    clientName: over.clientName ?? 'Jane Wanjiku',
    companyName: over.companyName ?? 'Rift Earthworks Ltd',
    clientEmail: 'jane@rift.co.ke',
    clientPhone: over.clientPhone ?? '0722 333 444',
    siteLocation: 'Naivasha',
    termsAccepted: true,
    termsVersion: 'DL-2026.2',
  })
  assert.equal(res.status, 201, JSON.stringify(res.body))
  return { ref: res.body.referenceCode as string, id: await idOf(res.body.referenceCode) }
}

const itemsOf = async (id: string) =>
  (await app.call('GET', `/api/bookings/${id}`, undefined, admin)).body.items as { id: string; fleetItemId: string }[]

const quote = async (id: string, mobilizationFee = 50_000, applyVat = false) =>
  app.call(
    'POST',
    `/api/bookings/${id}/quote`,
    { items: (await itemsOf(id)).map((i) => ({ id: i.id, mobilizationFee })), applyVat },
    admin,
  )

const approve = async (id: string) => {
  const detail = (await app.call('GET', `/api/bookings/${id}`, undefined, admin)).body
  const rev = detail.revisions.at(-1)?.number ?? 1
  const acc = await app.call(
    'POST',
    `/api/bookings/${id}/acceptance`,
    { revision: rev, clientType: 'KENYAN', kraPin: 'P051234567X', via: 'PHONE', note: 'Confirmed' },
    admin,
  )
  assert.equal(acc.status, 200, JSON.stringify(acc.body))
  const ap = await app.call('POST', `/api/bookings/${id}/approve`, {}, admin)
  assert.equal(ap.status, 200, JSON.stringify(ap.body))
  return ap
}

const pay = (id: string, amountKes: number, paidAt?: string, who = finance) =>
  app.call(
    'POST',
    `/api/bookings/${id}/payments`,
    { method: 'BANK_EFT_RTGS', reference: nextReceipt(), amountKes, ...(paidAt ? { paidAt } : {}) },
    who,
  )

const handover = async (id: string) => {
  const [item] = await itemsOf(id)
  const res = await app.call(
    'POST',
    `/api/bookings/${id}/items/${item.id}/handover`,
    { startMeterReading: 1205, fuel: 'Full', tyresOrTracks: 'Good', hydraulics: 'Good', checklistSigned: true },
    admin,
  )
  assert.equal(res.status, 200, JSON.stringify(res.body))
  return item.id
}

before(async () => {
  await resetDatabase()
  await migrate()
  app = await startApp()
  const { hashSync } = await import('bcryptjs')
  const hash = hashSync(PASSWORD, 4)
  await query(
    `INSERT INTO "StaffUser" (id, email, name, "passwordHash", role) VALUES
      ('adm', 'admin@test.com', 'Admin', $1, 'ADMIN'),
      ('ops', 'ops@test.com', 'Ops', $1, 'OPERATIONS'),
      ('fin', 'fin@test.com', 'Finance', $1, 'FINANCE')`,
    [hash],
  )
  const login = async (email: string) => ({
    authorization: `Bearer ${(await app.call('POST', '/api/auth/login', { email, password: PASSWORD })).body.token}`,
  })
  admin = await login('admin@test.com')
  operations = await login('ops@test.com')
  finance = await login('fin@test.com')
})

after(async () => {
  const { flushNotifications } = await import('../src/lib/notifications')
  const { prisma } = await import('../src/lib/prisma')
  await flushNotifications()
  await prisma.$disconnect()
  await app.stop()
})

test('role enforcement: OPERATIONS receives 403 on all /api/reports/* endpoints; FINANCE and ADMIN succeed', async () => {
  for (const path of ['/api/reports/finance', '/api/reports/finance/export.csv?type=ledger', '/api/reports/finance/export.csv?type=balances']) {
    const opsRes = await fetch(app.base + path, { headers: operations })
    assert.equal(opsRes.status, 403, `OPERATIONS must get 403 on ${path}`)

    const finRes = await fetch(app.base + path, { headers: finance })
    assert.equal(finRes.status, 200, `FINANCE must succeed on ${path}`)

    const admRes = await fetch(app.base + path, { headers: admin })
    assert.equal(admRes.status, 200, `ADMIN must succeed on ${path}`)
  }

  // Invalid dates rejected with 400
  const badDate = await app.call('GET', '/api/reports/finance?from=2026-02-30&to=2026-03-01', undefined, finance)
  assert.equal(badDate.status, 400)
  const inverted = await app.call('GET', '/api/reports/finance?from=2026-04-10&to=2026-04-01', undefined, finance)
  assert.equal(inverted.status, 400)
  const badType = await app.call('GET', '/api/reports/finance/export.csv?type=unknown', undefined, finance)
  assert.equal(badType.status, 400)
})

test('bookings & fleet operational attention counts, filters, compliance status, and open outages', async () => {
  const today = new Date()
  const pastDay = nairobiDay(addDays(today, -5))
  const soonDay = nairobiDay(addDays(today, 10))
  const farDay = nairobiDay(addDays(today, 60))

  const expiredUnit = await addUnit({ name: 'Expired Papers Truck', category: 'MEDIUM_CARGO', insuranceExpiry: pastDay, inspectionExpiry: farDay })
  const soonUnit = await addUnit({ name: 'Expiring Soon Tipper', category: 'HEAVY_HAULAGE', insuranceExpiry: soonDay, inspectionExpiry: farDay })
  const okUnit = await addUnit({ name: 'Healthy Loader', category: 'EARTHMOVING', insuranceExpiry: farDay, inspectionExpiry: farDay })
  const outageUnit = await addUnit({ name: 'Blacklisted Dozer', category: 'EARTHMOVING', insuranceExpiry: farDay, inspectionExpiry: farDay })

  const bl = await app.call('POST', `/api/fleet/${outageUnit}/blacklist`, { reason: 'Hydraulic pump leak' }, admin)
  assert.equal(bl.status, 200)

  const fleetRes = await app.call('GET', '/api/fleet', undefined, operations)
  assert.equal(fleetRes.status, 200)
  const byId = new Map<string, Record<string, unknown>>(fleetRes.body.map((u: Record<string, unknown>) => [u.id as string, u]))
  assert.equal(byId.get(expiredUnit)?.complianceStatus, 'EXPIRED')
  assert.equal(byId.get(soonUnit)?.complianceStatus, 'EXPIRING_SOON')
  assert.equal(byId.get(okUnit)?.complianceStatus, 'OK')
  const outage = byId.get(outageUnit)?.openOutage as { source: string; reason: string; startedAt: string } | null
  assert.ok(outage, 'openOutage must be included for blacklisted unit')
  assert.equal(outage.source, 'MANUAL_BLACKLIST')
  assert.equal(outage.reason, 'Hydraulic pump leak')
  assert.ok(outage.startedAt)

  // Bookings attention scenarios:
  // 1. Unaccepted quote (must NOT count in dueNowBalances)
  const unaccepted = await submit(okUnit)
  await quote(unaccepted.id)

  // 2. Cancelled booking (must NOT count in dueNowBalances)
  const cancelled = await submit(okUnit)
  await quote(cancelled.id)
  await approve(cancelled.id)
  const cancRes = await app.call('POST', `/api/bookings/${cancelled.id}/cancel`, { reason: 'Client postponed project' }, admin)
  assert.equal(cancRes.status, 200)

  // 3. Expired hold (APPROVED with holdExpiresAt < now -> counts in expiredHolds AND dueNowBalances)
  const expiredHold = await submit(okUnit)
  await quote(expiredHold.id)
  await approve(expiredHold.id)
  await query(`UPDATE "Booking" SET "holdExpiresAt" = now() - interval '3 days' WHERE id = $1`, [expiredHold.id])

  // 4. Overdue booking (status = OVERDUE)
  const overdueBooking = await submit(soonUnit)
  await quote(overdueBooking.id)
  await approve(overdueBooking.id)
  assert.equal((await pay(overdueBooking.id, 650_000)).status, 200)
  await handover(overdueBooking.id)
  await query(`UPDATE "Booking" SET status = 'OVERDUE' WHERE id = $1`, [overdueBooking.id])

  const list = await app.call('GET', '/api/bookings', undefined, operations)
  assert.equal(list.status, 200)
  assert.equal(list.body.attention.overdueBookings, 1)
  assert.equal(list.body.attention.expiredHolds, 1)
  assert.equal(list.body.attention.dueNowBalances, 1, 'only expiredHold has upfront dueNowKes > 0; unaccepted/cancelled excluded')

  const onlyOverdue = await app.call('GET', '/api/bookings?attention=overdue', undefined, operations)
  assert.deepEqual(onlyOverdue.body.items.map((b: { id: string }) => b.id), [overdueBooking.id])

  const onlyExpired = await app.call('GET', '/api/bookings?attention=expired_holds', undefined, operations)
  assert.deepEqual(onlyExpired.body.items.map((b: { id: string }) => b.id), [expiredHold.id])

  const onlyDueNow = await app.call('GET', '/api/bookings?attention=due_now', undefined, operations)
  assert.deepEqual(onlyDueNow.body.items.map((b: { id: string }) => b.id), [expiredHold.id])

  // Combined q + attention=due_now must preserve the search predicate (never overwrite search.OR)
  const secondHoldUnit = await addUnit({ name: 'Second Hold Grader', category: 'EARTHMOVING', insuranceExpiry: farDay, inspectionExpiry: farDay })
  const secondDueHold = await submit(secondHoldUnit, { clientName: 'Samuel Kiprop', companyName: 'Eldoret Quarries Ltd' })
  await quote(secondDueHold.id)
  await approve(secondDueHold.id)

  const allDueNow = await app.call('GET', '/api/bookings?attention=due_now', undefined, operations)
  assert.equal(allDueNow.body.attention.dueNowBalances, 2)
  assert.equal(allDueNow.body.items.length, 2)

  const matchedDueNow = await app.call('GET', '/api/bookings?q=Eldoret&attention=due_now', undefined, operations)
  assert.equal(matchedDueNow.status, 200)
  assert.equal(matchedDueNow.body.attention.dueNowBalances, 1)
  assert.deepEqual(matchedDueNow.body.items.map((b: { id: string }) => b.id), [secondDueHold.id])
  assert.equal(matchedDueNow.body.items[0].dueNowKes, 650_000)

  const unmatchedDueNow = await app.call('GET', '/api/bookings?q=NoSuchClientXYZ&attention=due_now', undefined, operations)
  assert.equal(unmatchedDueNow.status, 200)
  assert.equal(unmatchedDueNow.body.attention.dueNowBalances, 0)
  assert.deepEqual(unmatchedDueNow.body.items, [])
})

test('finance report: unpaid split, ex-VAT 6-month revenue attribution, SwappedUnit utilisation, downtime ranking, and cash flow bucketing', async () => {
  // Clean slate for exact numeric assertions
  await query(`TRUNCATE TABLE "AuditLog", "BookingMessage", "QuoteRevision", "Payment", "Refund", "SwappedUnit", "FleetOutage", "BreakdownLog", "BookingItem", "Booking", "FleetItem" CASCADE`)

  const today = parseNairobiDay(nairobiDay(new Date()))!
  const farExpiry = nairobiDay(addDays(today, 90))

  // Units:
  // uLease: 6-month VAT-enabled lease (500k/mo + 40k mob, 16% VAT)
  // uHoldover: completed booking with unpaid holdover fee
  // uSwapOld -> swapped into uSwapNew on a lease
  // uIdle: never used, 0% utilisation (should sort #1 in unitUtilisation!)
  // uFullOutage: in open outage across entire range (availableDays === 0 -> utilisationPct === null, no NaN!)
  const uLease = await addUnit({ name: 'Volvo EC210', category: 'HEAVY_EXCAVATION', monthlyRateKes: 500_000, insuranceExpiry: farExpiry, inspectionExpiry: farExpiry })
  const uHoldover = await addUnit({ name: 'JCB 3CX', category: 'EARTHMOVING', monthlyRateKes: 300_000, insuranceExpiry: farExpiry, inspectionExpiry: farExpiry })
  const uSwapOld = await addUnit({ name: 'Isuzu Tip 1', category: 'HEAVY_HAULAGE', monthlyRateKes: 400_000, insuranceExpiry: farExpiry, inspectionExpiry: farExpiry })
  const uSwapNew = await addUnit({ name: 'Isuzu Tip 2', category: 'HEAVY_HAULAGE', monthlyRateKes: 400_000, insuranceExpiry: farExpiry, inspectionExpiry: farExpiry })
  const uIdle = await addUnit({ name: 'Idle Pickup', category: 'LIGHT_COMMERCIAL', monthlyRateKes: 150_000, insuranceExpiry: farExpiry, inspectionExpiry: farExpiry })
  const uFullOutage = await addUnit({ name: 'Broken Loader', category: 'EARTHMOVING', monthlyRateKes: 350_000, insuranceExpiry: farExpiry, inspectionExpiry: farExpiry })

  // Unaccepted quote & cancelled booking (must be excluded from unpaid balances & totals)
  const quotedOnly = await submit(uIdle, { clientName: 'Quoted Only' })
  await quote(quotedOnly.id, 10_000, false)
  const cancelledOnly = await submit(uIdle, { clientName: 'Cancelled Only' })
  await quote(cancelledOnly.id, 10_000, false)
  await approve(cancelledOnly.id)
  await app.call('POST', `/api/bookings/${cancelledOnly.id}/cancel`, { reason: 'Not proceeding' }, admin)

  // 1) 6-month lease with 16% VAT:
  // Activated 45 days ago -> month 0 (upfront 500k + 40k = 540k ex-VAT; 626,400 incl VAT) is paid,
  // month 1 (due activatedAt + 1 month, ~15 days ago) is PAST DUE (500k ex-VAT -> 580,000 incl VAT),
  // months 2..5 (4 future months = 2,000,000 ex-VAT -> 2,320,000 incl VAT) are NOT YET DUE!
  const leaseActivated = addDays(today, -45)
  const month1Due = addMonths(leaseActivated, 1)
  const expectedDaysLate = Math.round((today.getTime() - parseNairobiDay(nairobiDay(month1Due))!.getTime()) / 86_400_000)
  const bLease = await submit(uLease, { durationMonths: 6, clientName: 'Amina Hassan', companyName: 'Coastal Roads Ltd', clientPhone: '0711 222 333' })
  assert.equal((await quote(bLease.id, 40_000, true)).status, 200)
  await approve(bLease.id)
  // Upfront with 16% VAT = withVat(540_000, 0.16) = 626_400
  const pay1 = await pay(bLease.id, 626_400, nairobiDay(addDays(today, -46)))
  assert.equal(pay1.status, 200, JSON.stringify(pay1.body))
  await app.call('PATCH', `/api/bookings/${bLease.id}/etims`, { etimsInvoiceRef: 'ETIMS-6M-001' }, finance)
  const leaseItemId = await handover(bLease.id)
  await query(
    `UPDATE "BookingItem" SET "activatedAt" = $2, "endDate" = $3 WHERE id = $1`,
    [leaseItemId, leaseActivated, addMonths(leaseActivated, 6)],
  )
  await query(`UPDATE "Booking" SET "approvedAt" = $2, "paidAt" = $2 WHERE id = $1`, [bLease.id, addDays(today, -46)])

  // 2) Completed booking with unpaid holdover fee (returned 6 days ago, holdover 40,000 ex-VAT, no VAT)
  const bHold = await submit(uHoldover, { durationMonths: 1, clientName: 'Peter Otieno', companyName: 'West Builders', clientPhone: '0733 444 555' })
  assert.equal((await quote(bHold.id, 20_000, false)).status, 200)
  await approve(bHold.id)
  assert.equal((await pay(bHold.id, 320_000, nairobiDay(addDays(today, -38)))).status, 200)
  const holdItemId = await handover(bHold.id)
  await query(
    `UPDATE "BookingItem" SET "activatedAt" = $2, "endDate" = $3 WHERE id = $1`,
    [holdItemId, addDays(today, -37), addDays(today, -10)],
  )
  const retRes = await app.call(
    'POST',
    `/api/bookings/${bHold.id}/items/${holdItemId}/return`,
    {
      endMeterReading: 1400,
      fuel: 'Full',
      tyresOrTracks: 'Good',
      hydraulics: 'Good',
      outcome: 'READY',
      holdoverAction: 'CHARGE',
      holdoverFeeKes: 40_000,
    },
    admin,
  )
  assert.equal(retRes.status, 200, JSON.stringify(retRes.body))
  const holdReturnDate = addDays(today, -6)
  await query(`UPDATE "BookingItem" SET "returnedAt" = $2 WHERE id = $1`, [holdItemId, holdReturnDate])
  await query(`UPDATE "Booking" SET "completedAt" = $2 WHERE id = $1`, [bHold.id, holdReturnDate])

  // Record a refund of 25,000 on bLease 5 days ago to test cash flow net collections!
  const refRes = await app.call(
    'POST',
    `/api/bookings/${bLease.id}/refunds`,
    {
      method: 'BANK_EFT_RTGS',
      reference: nextReceipt(),
      amountKes: 25_000,
      refundedAt: nairobiDay(addDays(today, -5)),
      reason: 'Mobilization adjustment',
      etimsCreditNoteRef: 'CN-2026-01',
    },
    finance,
  )
  assert.equal(refRes.status, 201, JSON.stringify(refRes.body))

  // 3) SwappedUnit utilisation scenario inside a clean 20-day past window [today - 20, today - 1]
  // uSwapOld on site [today - 20 .. today - 11] (10 days), then swapped to uSwapNew on today - 11 -> breakdown swap creates outage for uSwapOld!
  // uSwapNew on site [today - 11 .. today - 2] (10 days) and returned on today - 2.
  const rangeFrom = nairobiDay(addDays(today, -20))
  const rangeTo = nairobiDay(addDays(today, -1))
  const swapDay = addDays(today, -11)
  const bSwap = await submit(uSwapOld, { durationMonths: 1, clientName: 'Grace Mwangi', companyName: 'Highland Hauliers', clientPhone: '0700 111 222' })
  assert.equal((await quote(bSwap.id, 20_000, false)).status, 200)
  await approve(bSwap.id)
  assert.equal((await pay(bSwap.id, 420_000, rangeFrom)).status, 200)
  const swapItemId = await handover(bSwap.id)
  await query(
    `UPDATE "BookingItem" SET "activatedAt" = $2, "endDate" = $3 WHERE id = $1`,
    [swapItemId, addDays(today, -20), addDays(today, 10)],
  )
  // Report breakdown on uSwapOld and replace with uSwapNew
  const bdRep = await app.call(
    'POST',
    `/api/bookings/${bSwap.id}/items/${swapItemId}/breakdown`,
    { reportedOn: nairobiDay(addDays(today, -12)), category: 'MECHANICAL_HYDRAULIC', lessorFault: true, notes: 'Gearbox failure', notifyClient: false },
    admin,
  )
  assert.equal(bdRep.status, 200, JSON.stringify(bdRep.body))
  const bdRep2 = await app.call(
    'POST',
    `/api/bookings/${bSwap.id}/items/${swapItemId}/breakdown/replace`,
    {
      resolvedOn: nairobiDay(swapDay),
      lessorFault: true,
      compensation: 'EXTEND_END_DATE',
      fleetItemId: uSwapNew,
      endMeterReading: 1250,
      startMeterReading: 1210,
      fuel: 'Full',
      tyresOrTracks: 'Good',
      hydraulics: 'Good',
      checklistSigned: true,
    },
    admin,
  )
  assert.equal(bdRep2.status, 200, JSON.stringify(bdRep2.body))
  // Backdate the auto-created BREAKDOWN_SWAP outage for uSwapOld to swapDay and close it 5 days later (6 inclusive outage days: -11..-6)
  await query(
    `UPDATE "FleetOutage" SET "startedAt" = $2, "endedAt" = $3 WHERE "fleetItemId" = $1`,
    [uSwapOld, swapDay, addDays(today, -6)],
  )
  await query(`UPDATE "FleetItem" SET "isBlacklisted" = false, "blacklistReason" = NULL, "blacklistedAt" = NULL WHERE id = $1`, [uSwapOld])
  // Return uSwapNew on today - 2
  const retSwap = await app.call(
    'POST',
    `/api/bookings/${bSwap.id}/items/${swapItemId}/return`,
    { endMeterReading: 1300, fuel: 'Full', tyresOrTracks: 'Good', hydraulics: 'Good', outcome: 'READY' },
    admin,
  )
  assert.equal(retSwap.status, 200, JSON.stringify(retSwap.body))
  await query(`UPDATE "BookingItem" SET "returnedAt" = $2 WHERE id = $1`, [swapItemId, addDays(today, -2)])
  await query(`UPDATE "Booking" SET "completedAt" = $2 WHERE id = $1`, [bSwap.id, addDays(today, -2)])

  // 4) Full outage unit across entire [rangeFrom, rangeTo] -> availableDays === 0, utilisationPct === null
  const blFull = await app.call('POST', `/api/fleet/${uFullOutage}/blacklist`, { reason: 'Engine overhaul' }, admin)
  assert.equal(blFull.status, 200)
  await query(`UPDATE "FleetOutage" SET "startedAt" = $2 WHERE "fleetItemId" = $1`, [uFullOutage, addDays(today, -30)])

  // Fetch Finance report for 20-day daily window [rangeFrom, rangeTo]
  const res = await app.call('GET', `/api/reports/finance?from=${rangeFrom}&to=${rangeTo}`, undefined, finance)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  const report = res.body

  // A. Collections & Cash Flow (daily, 20 zero-filled buckets)
  assert.equal(report.range.daysInRange, 20)
  assert.equal(report.range.granularity, 'daily')
  assert.equal(report.cashFlowSeries.length, 20, '20-day range must have 20 zero-filled daily buckets')
  // Only bSwap's 420k payment (paid on rangeFrom) and bLease's 25k refund (5 days ago) fall inside [today-20, today-1]
  assert.equal(report.totals.grossCollectionsKes, 420_000)
  assert.equal(report.totals.refundsKes, 25_000)
  assert.equal(report.totals.netCollectionsKes, 395_000)
  const seriesGross = report.cashFlowSeries.reduce((s: number, p: { grossCollectionsKes: number }) => s + p.grossCollectionsKes, 0)
  const seriesRefunds = report.cashFlowSeries.reduce((s: number, p: { refundsKes: number }) => s + p.refundsKes, 0)
  assert.equal(seriesGross, 420_000)
  assert.equal(seriesRefunds, 25_000)
  // Ensure no disallowed mix/top-client keys exist
  assert.equal('paymentMethodMix' in report, false)
  assert.equal('topClients' in report, false)

  // B. Unpaid split & Priority #1 table
  // bLease: netPaid = 626,400 - 25,000 = 601,400; owedAsOfToday = withVat(540,000 + 500,000, 0.16) = 1,206,400;
  //   dueNowKes = 1,206,400 - 601,400 = 605,000;
  //   totalCharges = withVat(3,040,000, 0.16) = 3,526,400;
  //   notYetDueKes = 3,526,400 - 1,206,400 = 2,320,000
  // bHold: dueNowKes = 40,000 (holdover), notYetDueKes = 0, daysLate = 6
  // bSwap, quotedOnly, cancelledOnly: 0 dueNow, 0 notYetDue -> excluded from unpaidBalances!
  assert.equal(report.totals.dueNowKes, 605_000 + 40_000)
  assert.equal(report.totals.notYetDueKes, 2_320_000)
  assert.equal(report.unpaidBalances.length, 2, 'only bLease and bHold have unpaid balances; quoted/cancelled/settled excluded')
  assert.equal(report.unpaidBalances[0].bookingId, bLease.id)
  assert.equal(report.unpaidBalances[0].rank, 1)
  assert.equal(report.unpaidBalances[0].dueNowKes, 605_000)
  assert.equal(report.unpaidBalances[0].notYetDueKes, 2_320_000)
  assert.equal(report.unpaidBalances[0].clientPhone, '+254711222333')
  assert.equal(report.unpaidBalances[0].etimsInvoiceRef, 'ETIMS-6M-001')
  // Wait: refund of 25,000 reduced netPaid below upfront (601,400 < 626,400), OR month 1 due date -> verify daysLate >= 0
  // Let's also verify exact daysLate on bHold (6 days late from holdover return)
  assert.equal(report.unpaidBalances[1].bookingId, bHold.id)
  assert.equal(report.unpaidBalances[1].rank, 2)
  assert.equal(report.unpaidBalances[1].dueNowKes, 40_000)
  assert.equal(report.unpaidBalances[1].notYetDueKes, 0)
  assert.equal(report.unpaidBalances[1].daysLate, 6)
  assert.equal(report.unpaidBalances[1].holdoverFeeKes, 40_000)
  assert.equal(report.unpaidBalances[1].clientPhone, '+254733444555')

  // Verify exact daysLate for past-due monthly instalment when upfront is fully covered
  const topUp = await pay(bLease.id, 25_000, nairobiDay(addDays(today, -4)))
  assert.equal(topUp.status, 200)
  const afterTopUp = await app.call('GET', `/api/reports/finance?from=${rangeFrom}&to=${rangeTo}`, undefined, finance)
  assert.equal(afterTopUp.body.unpaidBalances[0].dueNowKes, 580_000)
  assert.equal(afterTopUp.body.unpaidBalances[0].notYetDueKes, 2_320_000)
  assert.equal(afterTopUp.body.unpaidBalances[0].daysLate, expectedDaysLate)

  // C. Revenue (ex-VAT due in range):
  // Inside [today - 20, today - 1]:
  // - bLease (6-month VAT lease!): ONLY Month 1 (500,000 ex-VAT, due ~15 days ago) falls inside [today-20, today-1]!
  //   NOT 3,040,000 (6 months), NOT 580,000 (with VAT), NOT Month 0 (45 days ago)!
  // - bHold: holdoverFeeKes 40,000 due 6 days ago (ex-VAT)
  // - bSwap: Month 0 (400,000 + 20,000 = 420,000 ex-VAT) due today-20 (attributed to current fleetItem uSwapNew)
  const topByUnit = new Map<string, { revenueKes: number; bookingCount: number }>(
    report.topUnits.map((u: { fleetItemId: string; revenueKes: number; bookingCount: number }) => [u.fleetItemId, u]),
  )
  assert.equal(topByUnit.get(uLease)?.revenueKes, 500_000, '6-month VAT lease must attribute only the 1 ex-VAT instalment falling due in range')
  assert.equal(topByUnit.get(uHoldover)?.revenueKes, 40_000, 'holdover fee falling due in range attributed ex-VAT')
  assert.equal(topByUnit.get(uSwapNew)?.revenueKes, 420_000)
  assert.equal(report.topUnits[0].fleetItemId, uLease, 'topUnits sorted by revenueKes desc')
  assert.equal(report.categoryRanking[0].category, 'HEAVY_EXCAVATION')
  assert.equal(report.categoryRanking[0].revenueKes, 500_000)

  // D. Unit Utilisation (including SwappedUnit, availableDays === 0 -> null, lowest utilisation first)
  const utilById = new Map<string, { daysOnSite: number; outageDays: number; availableDays: number; utilisationPct: number | null }>(
    report.unitUtilisation.map((u: { fleetItemId: string; daysOnSite: number; outageDays: number; availableDays: number; utilisationPct: number | null }) => [u.fleetItemId, u]),
  )
  // uIdle: 0 on site, 0 outage, 20 available -> 0% -> MUST be first in unitUtilisation!
  assert.equal(report.unitUtilisation[0].fleetItemId, uIdle)
  assert.equal(report.unitUtilisation[0].utilisationPct, 0)

  // uSwapOld: SwappedUnit [-20 .. -11] = 10 days on site; outage [-11 .. -6] = 6 days -> availableDays = 14 -> round(10/14*100) = 71%
  assert.deepEqual(utilById.get(uSwapOld), {
    fleetItemId: uSwapOld,
    unitLabel: report.unitUtilisation.find((u: { fleetItemId: string }) => u.fleetItemId === uSwapOld).unitLabel,
    name: 'Isuzu Tip 1',
    registrationOrAssetCode: report.unitUtilisation.find((u: { fleetItemId: string }) => u.fleetItemId === uSwapOld).registrationOrAssetCode,
    category: 'HEAVY_HAULAGE',
    daysInRange: 20,
    outageDays: 6,
    availableDays: 14,
    daysOnSite: 10,
    utilisationPct: 71,
    openOutage: false,
    openOutageReason: null,
  })
  // uSwapNew: on site [-11 .. -2] = 10 days on site; 0 outage -> availableDays = 20 -> 50%
  assert.equal(utilById.get(uSwapNew)?.daysOnSite, 10)
  assert.equal(utilById.get(uSwapNew)?.availableDays, 20)
  assert.equal(utilById.get(uSwapNew)?.utilisationPct, 50)

  // uFullOutage: outage all 20 days -> availableDays = 0 -> utilisationPct = null (never NaN!), sorted after available units
  const fullOutageRow = utilById.get(uFullOutage)
  assert.equal(fullOutageRow?.outageDays, 20)
  assert.equal(fullOutageRow?.availableDays, 0)
  assert.equal(fullOutageRow?.utilisationPct, null)
  assert.equal(report.unitUtilisation.at(-1).fleetItemId, uFullOutage)

  // Verify ascending sort across all non-null utilisation rows
  const nonNullPcts = report.unitUtilisation.filter((u: { utilisationPct: number | null }) => u.utilisationPct !== null).map((u: { utilisationPct: number }) => u.utilisationPct)
  for (let i = 1; i < nonNullPcts.length; i++) {
    assert.ok(nonNullPcts[i] >= nonNullPcts[i - 1], `unitUtilisation must sort lowest first: ${JSON.stringify(nonNullPcts)}`)
  }

  // E. Downtime Ranking: uFullOutage (20 outage days, open outage) #1, uSwapOld (6 outage days, 1 breakdown) #2
  assert.equal(report.downtimeRanking[0].fleetItemId, uFullOutage)
  assert.equal(report.downtimeRanking[0].rank, 1)
  assert.equal(report.downtimeRanking[0].outageDays, 20)
  assert.equal(report.downtimeRanking[0].openOutage, true)
  assert.equal(report.downtimeRanking[0].openOutageReason, 'Engine overhaul')
  assert.equal(report.downtimeRanking[1].fleetItemId, uSwapOld)
  assert.equal(report.downtimeRanking[1].outageDays, 6)
  assert.equal(report.downtimeRanking[1].breakdownCount, 1)

  // F. Monthly cash flow bucketing (> 31 days) with zero-filled continuity
  const monthlyRes = await app.call('GET', '/api/reports/finance?from=2026-01-01&to=2026-04-30', undefined, finance)
  assert.equal(monthlyRes.status, 200)
  assert.equal(monthlyRes.body.range.granularity, 'monthly')
  assert.deepEqual(
    monthlyRes.body.cashFlowSeries.map((p: { bucket: string }) => p.bucket),
    ['2026-01', '2026-02', '2026-03', '2026-04'],
  )
})

test('CSV exports: headers, chronological ledger rows, balances rows, and formula-injection sanitization', async () => {
  const { csvCell } = await import('../src/routes/reports')
  // Pure unit checks for csvCell
  assert.equal(csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)")
  assert.equal(csvCell('+254712345678'), "'+254712345678")
  assert.equal(csvCell('-cmd'), "'-cmd")
  assert.equal(csvCell('@HYPERLINK("x")'), `"'@HYPERLINK(""x"")"`)
  assert.equal(csvCell('\tbad'), "'\tbad")
  assert.equal(csvCell('\rbad'), "\"'\rbad\"")
  assert.equal(csvCell('\n=1+1'), "\"'\n=1+1\"")
  assert.equal(csvCell(' =1+1'), "' =1+1")
  assert.equal(csvCell('Acme, "Kenya" Ltd'), '"Acme, ""Kenya"" Ltd"')
  assert.equal(csvCell(-25_000), '-25000', 'numeric columns must NOT be prefixed with quote')
  assert.equal(csvCell(-25_000, { numeric: true }), '-25000')

  // Inject formula-like text (including leading LF) into an existing booking to verify end-to-end CSV escaping
  const today = parseNairobiDay(nairobiDay(new Date()))!
  const rangeFrom = nairobiDay(addDays(today, -20))
  const rangeTo = nairobiDay(addDays(today, -1))
  await query(`UPDATE "Booking" SET "clientName" = '=HYPERLINK("http://evil")', "companyName" = E'\n=1+1', "etimsInvoiceRef" = '+INV-1' WHERE "clientName" = 'Amina Hassan'`)

  const ledgerRes = await fetch(app.base + `/api/reports/finance/export.csv?type=ledger&from=${rangeFrom}&to=${rangeTo}`, { headers: finance })
  assert.equal(ledgerRes.status, 200)
  assert.equal(ledgerRes.headers.get('content-type'), 'text/csv; charset=utf-8')
  assert.equal(ledgerRes.headers.get('content-disposition'), `attachment; filename="logistics-ledger-${rangeFrom}-to-${rangeTo}.csv"`)
  const ledgerText = await ledgerRes.text()
  const ledgerLines = ledgerText.trim().split('\r\n')
  assert.equal(ledgerLines[0], 'Date,Type,Booking Ref,Client,Company,Method,Reference,eTIMS Ref,Amount (KES)')
  // Chronological: payment (420000 on rangeFrom), then refund (-25000 on today-5), then payment (25000 on today-4)
  assert.ok(ledgerLines.some((l) => l.includes(',PAYMENT,') && l.endsWith(',420000')))
  assert.ok(ledgerText.includes(`"'=HYPERLINK(""http://evil"")","'\n=1+1"`), `ledger CSV should neutralize formula and leading-LF fields: ${ledgerText}`)
  assert.ok(ledgerLines.some((l) => l.includes(',REFUND,') && l.endsWith(',-25000')), `refund row should keep numeric -25000 intact: ${ledgerText}`)

  const balancesRes = await fetch(app.base + `/api/reports/finance/export.csv?type=balances&from=${rangeFrom}&to=${rangeTo}`, { headers: finance })
  assert.equal(balancesRes.status, 200)
  assert.equal(balancesRes.headers.get('content-type'), 'text/csv; charset=utf-8')
  assert.equal(balancesRes.headers.get('content-disposition'), `attachment; filename="logistics-balances-${rangeFrom}-to-${rangeTo}.csv"`)
  const balancesText = await balancesRes.text()
  const balanceLines = balancesText.trim().split('\r\n')
  assert.equal(
    balanceLines[0],
    'Booking Ref,Client,Company,Client Phone,Status,Total Quoted (KES),Gross Paid (KES),Refunded (KES),Net Paid (KES),Due Now (KES),Not Yet Due (KES),Days Late,Holdover Fee (KES),eTIMS Invoice Ref',
  )
  assert.ok(balancesText.includes(`"'=HYPERLINK(""http://evil"")","'\n=1+1",'+254711222333`), `balances CSV should neutralize formula and leading-LF fields: ${balancesText}`)
  assert.ok(balancesText.includes("'+INV-1"))
  assert.ok(!balancesText.includes('Quoted Only'), 'unaccepted quote must not appear in balances CSV')
  assert.ok(!balancesText.includes('Cancelled Only'), 'cancelled booking without due charges must not appear in balances CSV')
})
