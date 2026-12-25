import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { fixSettings, migrate, query, resetDatabase, RULES, startApp } from './harness'

type App = Awaited<ReturnType<typeof startApp>>
let app: App
let admin: Record<string, string>
let operations: Record<string, string>
let finance: Record<string, string>
let unitNumber = 0
const PASSWORD = 'correct-horse-battery'
const DAY = 86_400_000

const addUnit = async (over: Record<string, unknown> = {}) => {
  const res = await app.call('POST', '/api/fleet', {
    name: 'JCB 3CX Backhoe Loader', category: 'EARTHMOVING', registrationOrAssetCode: `T ${++unitNumber}`,
    monthlyRateKes: 720_000, estimatedMobilizationKes: 40_000, meterUnit: 'HOURS', currentMeterReading: 3420, specs: { Year: '2021' }, ...over,
  }, admin)
  assert.equal(res.status, 201, JSON.stringify(res.body))
  return res.body.id as string
}
const soon = (days = 7) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10)
const machine = (fleetItemId: string, over: Record<string, unknown> = {}) => ({ fleetItemId, startDate: soon(), durationMonths: 3, ...over })
const request = (units: string | object[], over: Record<string, unknown> = {}) => ({
  items: typeof units === 'string' ? [machine(units)] : units,
  clientName: 'Kamau Njoroge', companyName: 'Ruiru Civil Works Ltd', clientEmail: 'Kamau@Example.com', clientPhone: '0712 345 678',
  siteLocation: 'Ruiru, Kiambu County', termsAccepted: true, termsVersion: 'DL-2026.2', ...over,
})
const availability = async (id: string) => (await app.call('GET', '/api/quote/fleet')).body.find((i: { id: string }) => i.id === id)?.availability ?? 'HIDDEN'
const idOf = async (ref: string) => (await query<{ id: string }>('SELECT id FROM "Booking" WHERE "referenceCode" = $1', [ref]))[0].id
const submit = async (units: string | object[], over = {}) => {
  const res = await app.call('POST', '/api/quote', request(units, over))
  assert.equal(res.status, 201, JSON.stringify(res.body))
  return { ref: res.body.referenceCode as string, key: res.body.trackingKey as string, id: await idOf(res.body.referenceCode) }
}
const act = (id: string, action: string, body: unknown = {}, who = admin) => app.call('POST', `/api/bookings/${id}/${action}`, body, who)
const itemsOf = async (id: string) => (await app.call('GET', `/api/bookings/${id}`, undefined, admin)).body.items as { id: string; fleetItemId: string; itemStatus: string; monthlyRateSnapshot: number; mobilizationFee: number | null; lockedBy: { referenceCode: string } | null }[]
/** Acts on the nth machine of a booking. */
const onItem = async (id: string, action: string, body: unknown = {}, n = 0) => act(id, `items/${(await itemsOf(id))[n].id}/${action}`, body)
/** Quotes every machine with the same transport. */
const quote = async (id: string, mobilizationFee = 40_000, over: Record<string, unknown> = {}) => act(id, 'quote', { items: (await itemsOf(id)).map((i) => ({ id: i.id, mobilizationFee })), ...over })
/** The client says yes to the newest quote, by phone. */
const accept = async (id: string, over: Record<string, unknown> = {}) =>
  act(id, 'acceptance', { revision: (await app.call('GET', `/api/bookings/${id}`, undefined, admin)).body.revisions.at(-1)?.number ?? 1, clientType: 'KENYAN', kraPin: 'p051234567x', via: 'PHONE', note: 'Kamau called', ...over })
/** Accepted, then approved. */
const approve = async (id: string) => {
  await accept(id)
  return act(id, 'approve')
}
let receipt = 0
const nextReceipt = () => `TST${String(++receipt).padStart(7, '0')}`
const bank = (amountKes: number, reference = nextReceipt()) => ({ method: 'BANK_EFT_RTGS', reference, amountKes })
const handover = { startMeterReading: 3421.5, fuel: '3/4', tyresOrTracks: 'Good', hydraulics: 'Good', notes: 'Light scratches on bucket', checklistSigned: true }
const back = { endMeterReading: 3990, fuel: '1/2', tyresOrTracks: 'Worn', outcome: 'READY' }

/** Takes a fresh booking up to the given status. */
async function bookingAt(status: 'QUOTED' | 'APPROVED' | 'PAID' | 'ACTIVE', unit?: string) {
  const b = await submit(unit ?? (await addUnit()))
  const steps: [string, () => Promise<{ status: number; body: unknown }>][] = [
    ['QUOTED', () => quote(b.id)],
    ['APPROVED', () => approve(b.id)],
    ['PAID', () => act(b.id, 'payments', bank(760_000))],
    ['ACTIVE', () => onItem(b.id, 'handover', handover)],
  ]
  for (const [reached, take] of steps) {
    const res = await take()
    assert.equal(res.status, 200, `${reached}: ${JSON.stringify(res.body)}`)
    if (reached === status) break
  }
  return b
}
const events = async (id: string) => {
  const { flushNotifications } = await import('../src/lib/notifications')
  await flushNotifications()
  return (await query<{ e: string }>(`SELECT metadata->>'event' || ':' || (metadata->>'channel') AS e FROM "AuditLog" WHERE "bookingId" = $1 AND action LIKE 'NOTIFICATION_%' ORDER BY "createdAt", 1`, [id])).map((r) => r.e)
}

before(async () => {
  await resetDatabase()
  await migrate()
  app = await startApp()
  const { hashSync } = await import('bcryptjs')
  const hash = hashSync(PASSWORD, 4)
  await query(`INSERT INTO "StaffUser" (id, email, name, "passwordHash", role) VALUES ('adm', 'admin@test.com', 'Admin', $1, 'ADMIN'), ('ops', 'ops@test.com', 'Ops', $1, 'OPERATIONS'), ('fin', 'fin@test.com', 'Finance', $1, 'FINANCE'), ('off', 'off@test.com', 'Gone', $1, 'ADMIN')`, [hash])
  const login = async (email: string) => ({ authorization: `Bearer ${(await app.call('POST', '/api/auth/login', { email, password: PASSWORD })).body.token}` })
  admin = await login('Admin@Test.com ')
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

test("Kamau's journey, from request to lease completion", async () => {
  const unit = await addUnit()
  assert.equal(await availability(unit), 'AVAILABLE')

  // Act 2
  const b = await submit(unit)
  assert.match(b.ref, /^LGS-\d{4}-\d{4}$/)
  assert.equal(await availability(unit), 'AVAILABLE', 'a request must not reserve the machine')
  const [row] = await query('SELECT b.*, i."monthlyRateSnapshot" FROM "Booking" b JOIN "BookingItem" i ON i."bookingId" = b.id WHERE b.id = $1', [b.id])
  assert.deepEqual(
    [row.status, row.termsAccepted, row.termsVersion, row.kraPin, row.clientPhone, row.clientEmail, row.monthlyRateSnapshot],
    ['PENDING_REVIEW', true, 'DL-2026.2', null, '+254712345678', 'kamau@example.com', 720_000],
  )
  assert.ok(row.termsAcceptedAt)

  // Act 3
  const quoted = await quote(b.id)
  assert.deepEqual([quoted.body.status, quoted.body.totalQuoteAmount, quoted.body.vatAmount], ['QUOTED', 2_200_000, null])
  assert.equal(await availability(unit), 'AVAILABLE')

  // Act 4
  const approved = await approve(b.id)
  assert.equal((await query<{ kraPin: string }>('SELECT "kraPin" FROM "Booking" WHERE id = $1', [b.id]))[0].kraPin, 'P051234567X')
  assert.equal(approved.body.status, 'APPROVED')
  assert.ok(Math.abs(new Date(approved.body.holdExpiresAt).getTime() - Date.now() - 2 * DAY) < 60_000)
  assert.equal(await availability(unit), 'LEASED')
  assert.equal((await app.call('POST', '/api/quote', request(unit))).status, 409)

  // Act 5
  const paid = await act(b.id, 'payments', { method: 'BANK_EFT_RTGS', reference: 'ft 26350 kcb1', amountKes: 760_000 })
  assert.deepEqual([paid.body.booking.status, paid.body.outcome, paid.body.booking.paymentReference], ['PAID', 'PAID', 'FT26350KCB1'])

  // Act 6
  const active = await onItem(b.id, 'handover', handover)
  assert.deepEqual([active.body.status, active.body.items[0].itemStatus, active.body.items[0].dispatchCondition.fuel], ['ACTIVE', 'ON_SITE', '3/4'])
  assert.ok(active.body.items[0].activatedAt)
  const days = (new Date(active.body.items[0].endDate).getTime() - Date.now()) / DAY
  assert.ok(days > 88 && days < 93, `3 months is ${days} days`)

  // Month 2 is paid against the same booking
  assert.equal((await act(b.id, 'payments', bank(720_000))).body.outcome, 'INSTALMENT')

  // Act 7
  const done = await onItem(b.id, 'return', back)
  assert.deepEqual([done.body.status, done.body.items[0].itemStatus, done.body.items[0].returnCondition.tyresOrTracks], ['COMPLETED', 'RETURNED', 'Worn'])
  assert.ok(done.body.completedAt)
  assert.equal(await availability(unit), 'AVAILABLE')
  assert.equal(done.body.items[0].fleetItem.currentMeterReading, 3990)

  assert.deepEqual((await events(b.id)).filter((e) => !e.startsWith('NEW_REQUEST')).sort(), ['ACTIVE', 'APPROVED', 'COMPLETED', 'PAID', 'PAYMENT_RECEIVED', 'PENDING_REVIEW', 'QUOTED'].flatMap((e) => [`${e}:email`, `${e}:sms`]).concat('QUOTE_ACCEPTED:email').sort())
  const trail = await query<{ t: string; staffUserId: string }>(`SELECT concat("previousStatus", '>', "newStatus") t, "staffUserId" FROM "AuditLog" WHERE "bookingId" = $1 AND "newStatus" IS DISTINCT FROM "previousStatus" ORDER BY "createdAt"`, [b.id])
  assert.deepEqual(trail.map((r) => r.t), ['>PENDING_REVIEW', 'PENDING_REVIEW>QUOTED', 'QUOTED>APPROVED', 'APPROVED>PAID', 'PAID>ACTIVE', 'ACTIVE>COMPLETED'])
  assert.ok(trail.slice(1).every((r) => r.staffUserId === 'adm'))
})

test('the request form rejects bad input with a message per field', async () => {
  const unit = await addUnit()
  const bad = async (over: Record<string, unknown>, field: string) => {
    const res = await app.call('POST', '/api/quote', request(unit, over))
    assert.equal(res.status, 400, JSON.stringify([over, res.body]))
    assert.ok(res.body.fields[field], `expected an error on ${field}: ${JSON.stringify(res.body)}`)
  }
  await bad({ termsAccepted: false }, 'termsAccepted')
  await bad({ termsAccepted: undefined }, 'termsAccepted')
  await bad({ termsAccepted: 'true' }, 'termsAccepted')
  await bad({ clientPhone: '+1 555' }, 'clientPhone')
  await bad({ clientEmail: 'nope' }, 'clientEmail')
  await bad({ items: [machine(unit, { durationMonths: 0 })] }, 'items.0.durationMonths')
  await bad({ items: [machine(unit, { durationMonths: 1.5 })] }, 'items.0.durationMonths')
  await bad({ items: [machine(unit), machine('other', { startDate: '2020-01-01' })] }, 'items.1.startDate')
  await bad({ items: [] }, 'items')
  await bad({ items: [machine(unit), machine(unit)] }, 'items')
  await bad({ items: Array.from({ length: 11 }, (_, i) => machine(`u${i}`)) }, 'items')
  await bad({ siteLocation: ' ' }, 'siteLocation')
  assert.equal((await app.call('POST', '/api/quote', request(unit, { termsVersion: 'DL-2020.1' }))).body.code, 'TERMS_OUTDATED')
  assert.equal((await app.call('POST', '/api/quote', '{not json')).status, 400)
  assert.equal((await query('SELECT count(*)::int n FROM "BookingItem" WHERE "fleetItemId" = $1', [unit]))[0].n, 0)
})

test('ten simultaneous approvals of one machine: exactly one wins', async () => {
  const unit = await addUnit()
  const bookings = []
  for (let i = 0; i < 10; i++) bookings.push(await bookingAt('QUOTED', unit))
  for (const b of bookings) await accept(b.id)
  const results = await Promise.all(bookings.map((b) => act(b.id, 'approve')))
  assert.deepEqual(results.map((r) => r.status).sort(), [200, ...Array(9).fill(409)])
  assert.match(results.find((r) => r.status === 409)!.body.error, /already locked by LGS-/)

  // Cancelling releases it, and the next client can then be approved.
  const winner = bookings[results.findIndex((r) => r.status === 200)]
  const loser = bookings[results.findIndex((r) => r.status === 409)]
  assert.equal((await act(winner.id, 'cancel', { reason: 'Hold expired without payment' })).status, 200)
  assert.equal(await availability(unit), 'AVAILABLE')
  assert.equal((await approve(loser.id)).status, 200)
})

test('the database itself refuses a double booking', async () => {
  const unit = await addUnit()
  await bookingAt('APPROVED', unit)
  // The unit is locked, so make the second request directly.
  await assert.rejects(
    query(`INSERT INTO "BookingItem" (id, "bookingId", "fleetItemId", "itemStatus", "duration", "durationMonths", "monthlyRateSnapshot", "updatedAt") SELECT 'x', id, $1, 'RESERVED', 1, 1, 1, now() FROM "Booking" LIMIT 1`, [unit]),
    /BookingItem_one_lock_per_fleet_item/,
  )
})

test('a receipt can be used once, whatever its case or spacing, even in a race', async () => {
  const [a, b] = [await bookingAt('APPROVED'), await bookingAt('APPROVED')]
  const results = await Promise.all([
    act(a.id, 'payments', { method: 'MPESA_PAYBILL', reference: 'SGH8K92LMN', amountKes: 760_000 }),
    act(b.id, 'payments', { method: 'MPESA_PAYBILL', reference: 'sgh8k 92lmn', amountKes: 760_000 }),
  ])
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
  const refused = results.find((r) => r.status === 409)!
  assert.match(refused.body.error, /SGH8K92LMN has already been used on LGS-/)
  const [loser] = await query('SELECT status, "amountPaid" FROM "Booking" WHERE id = $1', [results[0].status === 409 ? a.id : b.id])
  assert.deepEqual(loser, { status: 'APPROVED', amountPaid: null })
})

test('M-Pesa instalments: PAID only when month 1 + mobilization is covered', async () => {
  const b = await bookingAt('APPROVED')
  for (const [amount, outcome, status] of [[250_000, 'PARTIAL', 'APPROVED'], [250_000, 'PARTIAL', 'APPROVED'], [250_000, 'PARTIAL', 'APPROVED'], [10_000, 'PAID', 'PAID']] as const) {
    const res = await act(b.id, 'payments', { method: 'MPESA_PAYBILL', reference: nextReceipt(), amountKes: amount })
    assert.deepEqual([res.body.outcome, res.body.booking.status], [outcome, status])
  }
  assert.equal((await act(b.id, 'payments', { method: 'MPESA_PAYBILL', reference: 'SHORT', amountKes: 1 })).status, 400)
})

test('VAT is added to the total and to the upfront amount', async () => {
  const b = await submit(await addUnit())
  const quoted = await quote(b.id, 40_000, { applyVat: true })
  assert.deepEqual([quoted.body.vatAmount, quoted.body.totalQuoteAmount], [352_000, 2_552_000])
  await approve(b.id)
  assert.equal((await act(b.id, 'payments', bank(760_000))).body.outcome, 'PARTIAL')
  assert.equal((await act(b.id, 'payments', bank(121_600))).body.outcome, 'PAID')
})

test('no step can be skipped', async () => {
  const b = await submit(await addUnit())
  const cancel = { reason: 'Client withdrew' }
  const steps = {
    quote: () => quote(b.id, 1),
    approve: () => act(b.id, 'approve'),
    pay: () => act(b.id, 'payments', bank(760_000)),
    deliver: () => onItem(b.id, 'handover', handover),
    return: () => onItem(b.id, 'return', back),
    cancel: () => act(b.id, 'cancel', cancel),
    reject: () => act(b.id, 'reject', cancel),
  }
  const refused = async (...names: (keyof typeof steps)[]) => {
    for (const name of names) {
      const res = await steps[name]()
      assert.equal(res.status, 409, `${name}: ${JSON.stringify(res.body)}`)
    }
  }
  await refused('approve', 'pay', 'deliver', 'return')
  await quote(b.id, 0)
  await refused('pay', 'deliver', 'return')
  await approve(b.id)
  await refused('quote', 'approve', 'deliver', 'return', 'reject')
  await act(b.id, 'payments', bank(720_000))
  await refused('quote', 'approve', 'return')
  for (const [wrong, field] of [[{ startMeterReading: undefined }, 'startMeterReading'], [{ checklistSigned: false }, 'checklistSigned'], [{ startMeterReading: 100 }, 'startMeterReading'], [{ tyresOrTracks: '' }, 'tyresOrTracks']] as const) {
    const res = await onItem(b.id, 'handover', { ...handover, ...wrong })
    assert.equal(res.status, 400)
    assert.ok(res.body.fields[field], field)
  }
  await onItem(b.id, 'handover', handover)
  await refused('cancel', 'reject', 'deliver')
  assert.equal((await onItem(b.id, 'return', { ...back, endMeterReading: 3000 })).status, 400, 'meter cannot run backwards')
  await onItem(b.id, 'return', back)
  await refused('cancel', 'return', 'approve')
})

test('several machines: one quote, one payment, then each is delivered and returned on its own', async () => {
  const [backhoe, tipper, pickup] = [await addUnit(), await addUnit({ category: 'HEAVY_HAULAGE', monthlyRateKes: 620_000 }), await addUnit({ category: 'LIGHT_COMMERCIAL', monthlyRateKes: 220_000 })]
  const b = await submit([machine(backhoe), machine(tipper, { durationMonths: 1, startDate: soon(20) }), machine(pickup, { durationMonths: 6 })])
  const items = await itemsOf(b.id)
  assert.deepEqual(items.map((i) => i.fleetItemId), [backhoe, tipper, pickup], 'kept in the order the client listed them')

  // Every machine needs a price, and each can have its own.
  assert.equal((await act(b.id, 'quote', { items: [{ id: items[0].id, mobilizationFee: 1 }] })).body.code, 'MACHINES_CHANGED')
  const quoted = await act(b.id, 'quote', { items: [{ id: items[0].id, mobilizationFee: 40_000 }, { id: items[1].id, mobilizationFee: 25_000, monthlyRate: 600_000 }, { id: items[2].id, mobilizationFee: 5_000 }] })
  assert.equal(quoted.body.totalQuoteAmount, 720_000 * 3 + 600_000 + 220_000 * 6 + 70_000)

  assert.equal((await approve(b.id)).status, 200)
  for (const unit of [backhoe, tipper, pickup]) assert.equal(await availability(unit), 'LEASED')

  const due = 720_000 + 600_000 + 220_000 + 70_000
  assert.equal((await act(b.id, 'payments', bank(760_000))).body.outcome, 'PARTIAL', 'paying for one machine does not release it')
  assert.equal((await onItem(b.id, 'handover', handover)).status, 409)
  assert.equal((await act(b.id, 'payments', bank(due - 760_000))).body.outcome, 'PAID')

  const first = await onItem(b.id, 'handover', handover, 0)
  assert.deepEqual([first.body.status, ...first.body.items.map((i: { itemStatus: string }) => i.itemStatus)], ['ACTIVE', 'ON_SITE', 'RESERVED', 'RESERVED'])
  assert.equal((await onItem(b.id, 'handover', handover, 1)).status, 200)

  // The tipper is late while the backhoe works on. Bringing it back clears the booking.
  await query(`UPDATE "BookingItem" SET "endDate" = now() - interval '1 hour' WHERE id = $1`, [items[1].id])
  const { runLeaseExpirySweep } = await import('../src/lib/lease-expiry')
  await runLeaseExpirySweep()
  assert.equal((await app.call('GET', `/api/bookings/${b.id}`, undefined, admin)).body.status, 'OVERDUE')
  assert.equal((await onItem(b.id, 'handover', handover, 2)).body.status, 'OVERDUE', 'a late machine does not hold up a delivery')
  assert.equal((await onItem(b.id, 'return', { ...back, holdoverAction: 'WAIVE', holdoverWaiveReason: 'Grace window' }, 1)).body.status, 'ACTIVE')
  assert.deepEqual([await availability(tipper), await availability(backhoe)], ['AVAILABLE', 'LEASED'])

  assert.equal((await onItem(b.id, 'return', back, 0)).body.status, 'ACTIVE')
  assert.equal((await onItem(b.id, 'return', back, 2)).body.status, 'COMPLETED')
  const sent = (await events(b.id)).filter((e) => e.endsWith(':sms'))
  const count = (name: string) => sent.filter((e) => e === `${name}:sms`).length
  assert.deepEqual([count('ACTIVE'), count('MACHINE_RETURNED'), count('COMPLETED')], [3, 2, 1])
})

test('approval takes all the machines or none, and staff swap or remove the one that is gone', async () => {
  const [a, b, spareB, c] = [await addUnit(), await addUnit(), await addUnit({ monthlyRateKes: 800_000 }), await addUnit({ category: 'HEAVY_HAULAGE' })]
  const booking = await submit([machine(a), machine(b), machine(c)])
  await quote(booking.id)
  const rival = await bookingAt('APPROVED', b)

  const refused = await approve(booking.id)
  assert.deepEqual([refused.status, refused.body.code], [409, 'UNIT_LOCKED'])
  assert.match(refused.body.error, new RegExp(`already locked by ${rival.ref}.*Swap or remove it`))
  assert.deepEqual([await availability(a), await availability(c)], ['AVAILABLE', 'AVAILABLE'], 'nothing is half locked')
  assert.equal((await itemsOf(booking.id))[1].lockedBy!.referenceCode, rival.ref)

  assert.equal((await onItem(booking.id, 'swap', { fleetItemId: c }, 1)).status, 409, 'already on the booking')
  assert.equal((await onItem(booking.id, 'swap', { fleetItemId: await addUnit({ category: 'HEAVY_HAULAGE' }) }, 1)).body.code, 'WRONG_TYPE')
  assert.equal((await onItem(booking.id, 'swap', { fleetItemId: spareB }, 1)).status, 200)
  const swapped = await app.call('GET', `/api/bookings/${booking.id}`, undefined, admin)
  assert.deepEqual([swapped.body.changedSinceQuote, swapped.body.items[1].fleetItemId, swapped.body.items[1].monthlyRateSnapshot, swapped.body.totalQuoteAmount], [true, spareB, 720_000, 6_600_000], 'the quoted price is kept')

  const removed = await onItem(booking.id, 'remove', {}, 2)
  assert.deepEqual([removed.status, removed.body.totalQuoteAmount], [200, 4_400_000])
  assert.equal((await act(booking.id, 'approve')).body.code, 'QUOTE_OUTDATED', 'the client has to see the new quote first')
  assert.equal((await quote(booking.id)).body.totalQuoteAmount, 4_400_000)
  const approved = await approve(booking.id)
  assert.equal(approved.status, 200)
  assert.deepEqual([await availability(a), await availability(spareB), await availability(c)], ['LEASED', 'LEASED', 'AVAILABLE'])
  assert.equal((await onItem(booking.id, 'swap', { fleetItemId: b }, 0)).status, 409, 'no swapping once approved')
  assert.ok(!(await events(booking.id)).some((e) => e.startsWith('MACHINE_REMOVED')), 'it was never reserved, so there is nothing to tell the client')
})

test('a reserved machine can be released before delivery, with a reason, and the sums follow', async () => {
  const units = [await addUnit(), await addUnit(), await addUnit()]
  const b = await submit(units.map((u) => machine(u)))
  await quote(b.id, 40_000, { applyVat: true })
  await approve(b.id)
  await act(b.id, 'payments', bank(1_763_200)) // enough for two of the three
  assert.deepEqual((await onItem(b.id, 'remove', {}, 2)).body.fields, { reason: 'Give a reason. The client sees it.' })
  const released = await onItem(b.id, 'remove', { reason: 'You asked to start with two' }, 2)
  assert.deepEqual([released.body.status, released.body.totalQuoteAmount, released.body.vatAmount], ['PAID', 5_104_000, 704_000], 'what was paid now covers the rest')
  assert.ok(released.body.paymentReference)
  assert.equal(await availability(units[2]), 'AVAILABLE')
  assert.ok((await events(b.id)).includes('MACHINE_REMOVED:sms'))

  // One delivered and returned, the other released: nothing is left to wait for.
  await onItem(b.id, 'handover', handover, 0)
  assert.equal((await onItem(b.id, 'remove', { reason: 'No longer needed' }, 0)).status, 409, 'a machine on site is returned, not removed')
  await onItem(b.id, 'return', back, 0)
  assert.equal((await onItem(b.id, 'remove', { reason: 'No longer needed' }, 1)).body.status, 'COMPLETED')
  assert.equal(await availability(units[1]), 'AVAILABLE')

  const single = await bookingAt('APPROVED')
  assert.equal((await onItem(single.id, 'remove', { reason: 'Last one' })).body.code, 'LAST_MACHINE')
})

test('bookings that share machines in a different order approve without deadlock, and one wins', async () => {
  const units = [await addUnit(), await addUnit(), await addUnit(), await addUnit()]
  const bookings = []
  for (let i = 0; i < 8; i++) {
    const order = i % 2 ? [...units] : [...units].reverse()
    const b = await submit(order.map((u) => machine(u)))
    await quote(b.id)
    bookings.push(b)
  }
  for (const b of bookings) await accept(b.id)
  const results = await Promise.all(bookings.map((b) => act(b.id, 'approve')))
  assert.deepEqual(results.map((r) => r.status).sort(), [200, ...Array(7).fill(409)])
  const [{ n }] = await query(`SELECT count(*)::int n FROM "BookingItem" WHERE "itemStatus" = 'RESERVED' AND "fleetItemId" = ANY($1)`, [units])
  assert.equal(n, 4, 'one booking holds all four')
})

test('a request says which machine has just gone', async () => {
  const [free, taken] = [await addUnit(), await addUnit()]
  await bookingAt('APPROVED', taken)
  const res = await app.call('POST', '/api/quote', request([machine(free), machine(taken)]))
  assert.deepEqual([res.status, res.body.code, Object.keys(res.body.fields)], [409, 'UNIT_UNAVAILABLE', ['items.1.fleetItemId']])
})

test('a damaged return goes to maintenance and stays hidden until cleared', async () => {
  const unit = await addUnit()
  const b = await bookingAt('ACTIVE', unit)
  assert.equal((await onItem(b.id, 'return', { ...back, outcome: 'MAINTENANCE' })).status, 400, 'a reason is required')
  assert.equal((await onItem(b.id, 'return', { ...back, outcome: 'MAINTENANCE', blacklistReason: 'Hydraulic leak on boom ram' })).status, 200)
  assert.equal(await availability(unit), 'HIDDEN')
  assert.equal((await app.call('POST', '/api/quote', request(unit))).status, 409)
  assert.equal((await app.call('POST', `/api/fleet/${unit}/clear`, {}, admin)).status, 200)
  assert.equal(await availability(unit), 'AVAILABLE')
})

test('a blacklisted unit cannot be approved, and a held unit cannot be blacklisted', async () => {
  const unit = await addUnit()
  const b = await bookingAt('QUOTED', unit)
  await app.call('POST', `/api/fleet/${unit}/blacklist`, { reason: 'NTSA inspection due' }, admin)
  assert.equal((await approve(b.id)).body.code, 'UNIT_BLACKLISTED')
  await app.call('POST', `/api/fleet/${unit}/clear`, {}, admin)
  await approve(b.id)
  assert.equal((await app.call('POST', `/api/fleet/${unit}/blacklist`, { reason: 'Too late' }, admin)).body.code, 'UNIT_LOCKED')
})

test('sign-in: wrong password is 401, and access ends the moment an account is disabled', async () => {
  const wrong = await app.call('POST', '/api/auth/login', { email: 'admin@test.com', password: 'nope' })
  const unknown = await app.call('POST', '/api/auth/login', { email: 'nobody@test.com', password: 'nope' })
  assert.deepEqual([wrong.status, wrong.body], [401, unknown.body])
  assert.equal((await app.call('GET', '/api/bookings')).status, 401)
  assert.equal((await app.call('GET', '/api/bookings', undefined, { authorization: 'Bearer junk' })).status, 401)

  const token = (await app.call('POST', '/api/auth/login', { email: 'off@test.com', password: PASSWORD })).body.token
  const auth = { authorization: `Bearer ${token}` }
  assert.equal((await app.call('GET', '/api/bookings', undefined, auth)).status, 200)
  await query(`UPDATE "StaffUser" SET "isActive" = false WHERE id = 'off'`)
  assert.equal((await app.call('GET', '/api/bookings', undefined, auth)).status, 401)
  assert.equal((await app.call('POST', '/api/auth/login', { email: 'off@test.com', password: PASSWORD })).status, 403)
})

test('password guessing is stopped per account, even from changing addresses', async () => {
  const statuses = []
  for (let i = 0; i < 12; i++) statuses.push((await app.call('POST', '/api/auth/login', { email: 'victim@test.com', password: 'x' })).status)
  assert.deepEqual(statuses.slice(-2), [429, 429])
})

test('only finance and admin can verify payments', async () => {
  const b = await bookingAt('APPROVED')
  assert.equal((await act(b.id, 'payments', bank(760_000), operations)).status, 403)
})

test('browsing the catalog is never rate limited', async () => {
  const sameVisitor = { 'x-forwarded-for': '41.90.1.1' }
  const statuses = await Promise.all(Array.from({ length: 80 }, () => app.call('GET', '/api/quote/fleet', undefined, sameVisitor).then((r) => r.status)))
  assert.ok(statuses.every((s) => s === 200))
})

test('tracking shows money and contacts only to the client', async () => {
  const b = await bookingAt('QUOTED')
  const anonymous = await app.call('GET', `/api/quote/${b.ref}`)
  assert.equal(anonymous.body.access, 'limited')
  assert.deepEqual(Object.keys(anonymous.body).sort(), ['access', 'createdAt', 'machines', 'referenceCode', 'status'])
  assert.equal((await app.call('GET', `/api/quote/${b.ref}`, undefined, { 'x-tracking-key': 'A'.repeat(22) })).body.access, 'limited')

  const full = await app.call('GET', `/api/quote/${b.ref.toLowerCase()}`, undefined, { 'x-tracking-key': b.key })
  assert.deepEqual([full.body.access, full.body.quote.total, full.body.quote.upfrontDue, full.body.paymentInstructions.accountReference], ['full', 2_200_000, 760_000, b.ref])
  assert.ok(!JSON.stringify(full.body).includes('P051234567X'), 'the KRA PIN is never sent back')

  assert.equal((await app.call('POST', `/api/quote/${b.ref}/verify`, { contact: '0700000000' })).status, 404)
  for (const contact of ['0712 345 678', 'KAMAU@example.com']) assert.equal((await app.call('POST', `/api/quote/${b.ref}/verify`, { contact })).body.trackingKey, b.key)
  assert.equal((await app.call('GET', '/api/quote/LGS-1999-0001')).status, 404)
})

test('simultaneous requests get different reference codes', async () => {
  const unit = await addUnit()
  const refs = (await Promise.all(Array.from({ length: 20 }, () => submit(unit)))).map((b) => b.ref)
  assert.equal(new Set(refs).size, 20)
})

test('the expiry worker reminds once, flags overdue once, and retries a failed send', async () => {
  const { runLeaseExpirySweep } = await import('../src/lib/lease-expiry')
  const [ending, late, far] = [await bookingAt('ACTIVE'), await bookingAt('ACTIVE'), await bookingAt('ACTIVE')]
  await query(`UPDATE "BookingItem" SET "endDate" = now() + interval '6 days 23 hours' WHERE "bookingId" = $1`, [ending.id])
  await query(`UPDATE "BookingItem" SET "endDate" = now() - interval '1 hour' WHERE "bookingId" = $1`, [late.id])

  const [first, overlapping] = await Promise.all([runLeaseExpirySweep(), runLeaseExpirySweep()])
  assert.deepEqual([first, overlapping], [{ reminded: 1, overdue: 1, alerted: 1 }, null])
  assert.deepEqual(await runLeaseExpirySweep(), { reminded: 0, overdue: 0, alerted: 0 })

  assert.equal((await events(ending.id)).filter((e) => e.startsWith('EXPIRY_REMINDER')).length, 2)
  assert.equal((await events(late.id)).filter((e) => e.startsWith('LEASE_OVERDUE')).length, 1)
  assert.equal((await events(far.id)).filter((e) => /EXPIRY|OVERDUE/.test(e)).length, 0)
  const [row] = await query(`SELECT b.status, a."staffUserId", a.metadata->>'automated' AS automated FROM "Booking" b JOIN "AuditLog" a ON a."bookingId" = b.id AND a.action = 'LEASE_OVERDUE' WHERE b.id = $1`, [late.id])
  assert.deepEqual(row, { status: 'OVERDUE', staffUserId: null, automated: 'true' })
  assert.equal((await onItem(late.id, 'return', { ...back, holdoverAction: 'WAIVE', holdoverWaiveReason: 'Grace window' })).status, 200, 'an overdue lease can still be completed')

  // Nothing deliverable: the claim is released, so the next sweep tries again and succeeds.
  await query(`UPDATE "BookingItem" SET "endDate" = now() + interval '2 days' WHERE "bookingId" = $1`, [far.id])
  await query(`UPDATE "Booking" SET "clientEmail" = '', "clientPhone" = 'broken' WHERE id = $1`, [far.id])
  assert.equal((await runLeaseExpirySweep())!.reminded, 0)
  await query(`UPDATE "Booking" SET "clientPhone" = '+254712345678' WHERE id = $1`, [far.id])
  assert.equal((await runLeaseExpirySweep())!.reminded, 1)
  assert.equal((await runLeaseExpirySweep())!.reminded, 0)
})

const detail = async (id: string) => (await app.call('GET', `/api/bookings/${id}`, undefined, admin)).body
const sweep = async () => (await import('../src/lib/lease-expiry')).runLeaseExpirySweep()
const dayOf = (iso: string) => new Date(new Date(iso).getTime() + 3 * 3_600_000).toISOString().slice(0, 10)
const today = () => dayOf(new Date().toISOString())
const daysApart = (a: string, b: string) => Math.round((Date.parse(dayOf(b)) - Date.parse(dayOf(a))) / DAY)
/** Pretends a lease started this many days ago. */
const backdate = async (id: string, days: number) => {
  // Months are added in Nairobi time, as the app does.
  await query(`UPDATE "BookingItem" SET "activatedAt" = "activatedAt" - $2 * interval '1 day', "paidThroughDate" = NULL,
    "endDate" = "activatedAt" - $2 * interval '1 day' + interval '3 hours' + "durationMonths" * interval '1 month' - interval '3 hours' WHERE "bookingId" = $1`, [id, days])
  const { backfillPaidThrough } = await import('../src/lib/booking-state-machine')
  await backfillPaidThrough(id)
}
const fault = (over: Record<string, unknown> = {}) => ({ reportedOn: today(), category: 'MECHANICAL_HYDRAULIC', lessorFault: true, notes: 'Boom ram leaking', ...over })
const fixed = (over: Record<string, unknown> = {}) => ({ resolvedOn: today(), lessorFault: true, ...over })
const replacement = (fleetItemId: string, over: Record<string, unknown> = {}) => ({ ...fixed(), fleetItemId, endMeterReading: 3500, startMeterReading: 3450, fuel: 'Full', tyresOrTracks: 'Good', checklistSigned: true, ...over })

test('each machine is paid through its own month, and the next payment is worked out', async () => {
  const b = await submit([machine(await addUnit()), machine(await addUnit({ monthlyRateKes: 300_000 }))])
  await quote(b.id)
  await approve(b.id)
  await act(b.id, 'payments', bank(1_100_000))
  assert.equal((await detail(b.id)).nextPayment, null, 'nothing has a date before delivery')
  await onItem(b.id, 'handover', handover, 0)
  await onItem(b.id, 'handover', handover, 1)
  let now = await detail(b.id)
  assert.deepEqual(now.items.map((i: { paidMonths: number }) => i.paidMonths), [1, 1])
  assert.ok(daysApart(now.items[0].activatedAt, now.items[0].paidThroughDate) >= 28)
  assert.deepEqual([now.nextPayment.amountKes, now.nextPayment.late], [1_020_000, false], 'both months start on the same day')

  await act(b.id, 'payments', bank(720_000))
  now = await detail(b.id)
  assert.deepEqual(now.items.map((i: { paidMonths: number }) => i.paidMonths), [2, 1])
  assert.equal(now.nextPayment.amountKes, 300_000)
  const full = await app.call('GET', `/api/quote/${b.ref}`, undefined, { 'x-tracking-key': b.key })
  assert.deepEqual([full.body.nextPayment.amountKes, full.body.machines[0].paidThroughDate], [300_000, now.items[0].paidThroughDate])
})

test('the worker reminds clients of the next month, and tells staff when it is missed', async () => {
  await sweep()
  const b = await bookingAt('ACTIVE')
  assert.deepEqual(await sweep(), { reminded: 0, overdue: 0, alerted: 0 })
  await backdate(b.id, 25)
  assert.equal((await sweep())!.reminded, 1)
  assert.equal((await sweep())!.reminded, 0, 'once')
  assert.deepEqual((await events(b.id)).filter((e) => e.startsWith('PAYMENT_REMINDER')), ['PAYMENT_REMINDER:email', 'PAYMENT_REMINDER:sms'])

  await backdate(b.id, 10)
  assert.deepEqual(await sweep(), { reminded: 0, overdue: 0, alerted: 1 })
  assert.equal((await sweep())!.alerted, 0)
  assert.equal((await detail(b.id)).nextPayment.late, true)
  assert.equal((await detail(b.id)).status, 'ACTIVE', 'late rent is not an overdue machine')

  // Paying moves the date on, and the next month is reminded about in its turn.
  await act(b.id, 'payments', bank(720_000))
  assert.deepEqual(await sweep(), { reminded: 0, overdue: 0, alerted: 0 })
  await query(`UPDATE "BookingItem" SET "paidThroughDate" = now() + interval '3 days' WHERE "bookingId" = $1`, [b.id])
  assert.equal((await sweep())!.reminded, 1)
  // Fully paid: only the end of the lease is left to mention.
  await act(b.id, 'payments', bank(720_000))
  await query(`UPDATE "BookingItem" SET "paidThroughDate" = now() + interval '3 days' WHERE "bookingId" = $1`, [b.id])
  assert.equal((await sweep())!.reminded, 0)
})

test('machines already on site before this version get their paid-through date from the worker', async () => {
  const b = await bookingAt('ACTIVE')
  const expected = (await detail(b.id)).items[0].paidThroughDate
  await query(`UPDATE "BookingItem" SET "paidThroughDate" = NULL WHERE "bookingId" = $1`, [b.id])
  await sweep()
  assert.equal((await detail(b.id)).items[0].paidThroughDate, expected)
})

test('extending a lease moves the end date and the total, once, and clears an overdue booking', async () => {
  const b = await bookingAt('ACTIVE')
  const before = (await detail(b.id)).items[0]
  const extend = (months: unknown, endDate = before.endDate) => onItem(b.id, 'extend', { months, endDate })
  for (const bad of [0, 1.5, 37, null]) assert.equal((await extend(bad)).status, 400)

  const twice = await Promise.all([extend(2), extend(2)])
  assert.deepEqual(twice.map((r) => r.status).sort(), [200, 409], 'a double click extends once')
  let now = await detail(b.id)
  assert.deepEqual([now.items[0].durationMonths, now.totalQuoteAmount, now.items[0].paidMonths], [5, 720_000 * 5 + 40_000, 1])
  assert.ok(daysApart(before.endDate, now.items[0].endDate) >= 59)
  const [log] = await query(`SELECT metadata, "staffUserId" FROM "AuditLog" WHERE "bookingId" = $1 AND action = 'LEASE_EXTENDED'`, [b.id])
  assert.deepEqual([(log.metadata as { months: number }).months, log.staffUserId], [2, 'adm'])
  assert.ok((await events(b.id)).includes('LEASE_EXTENDED:sms'))

  // Overdue, reminded and alerted. Extending puts it right, and the new end date is reminded about afresh.
  await query(`UPDATE "BookingItem" SET "endDate" = now() - interval '3 days', "expiryReminderSentAt" = now() WHERE "bookingId" = $1`, [b.id])
  await sweep()
  now = await detail(b.id)
  assert.equal(now.status, 'OVERDUE')
  const saved = await extend(1, now.items[0].endDate)
  assert.deepEqual([saved.body.status, saved.body.items[0].overdueAlertSentAt, saved.body.items[0].expiryReminderSentAt], ['ACTIVE', null, null])

  const waiting = await bookingAt('PAID')
  assert.equal((await onItem(waiting.id, 'extend', { months: 1, endDate: before.endDate })).status, 409, 'only a machine on site')
})

test('a breakdown of ours adds every lost day to the lease, and nobody is chased meanwhile', async () => {
  const b = await bookingAt('ACTIVE')
  await backdate(b.id, 20)
  const before = (await detail(b.id)).items[0]
  const ago = (days: number) => dayOf(new Date(Date.now() - days * DAY).toISOString())
  for (const [over, field] of [[{ notes: '' }, 'notes'], [{ category: 'OTHER' }, 'category'], [{ reportedOn: ago(-1) }, 'reportedOn'], [{ reportedOn: ago(40) }, 'reportedOn'], [{ category: 'OPERATOR_SITE_DAMAGE' }, 'lessorFault']] as const) {
    assert.ok((await onItem(b.id, 'breakdown', fault(over))).body.fields?.[field], field)
  }
  assert.equal((await onItem(b.id, 'breakdown/resolve', fixed())).body.code, 'NO_BREAKDOWN')
  assert.equal((await onItem(b.id, 'breakdown', fault({ reportedOn: ago(4) }))).status, 200)
  assert.equal((await onItem(b.id, 'breakdown', fault())).body.code, 'BREAKDOWN_OPEN')
  assert.equal((await onItem(b.id, 'return', back)).body.code, 'BREAKDOWN_OPEN', 'what the client is owed is settled first')

  // Payment falls due and the lease runs out while the machine stands still: silence.
  await query(`UPDATE "BookingItem" SET "paidThroughDate" = now() + interval '1 day', "endDate" = now() - interval '1 hour' WHERE "bookingId" = $1`, [b.id])
  await sweep()
  assert.equal((await detail(b.id)).status, 'ACTIVE')
  assert.deepEqual((await events(b.id)).filter((e) => /REMINDER|OVERDUE|LATE/.test(e)), [])
  await query(`UPDATE "BookingItem" SET "paidThroughDate" = $2, "endDate" = $3 WHERE "bookingId" = $1`, [b.id, before.paidThroughDate, before.endDate])

  assert.ok((await onItem(b.id, 'breakdown/resolve', fixed({ resolvedOn: ago(6) }))).body.fields.resolvedOn, 'cannot be fixed before it broke')
  const done = await onItem(b.id, 'breakdown/resolve', fixed({ resolvedOn: ago(1) }))
  const [log] = done.body.items[0].breakdowns
  assert.deepEqual([log.downtimeDays, log.daysAdded, log.creditKes, log.resolutionAction], [3, 3, 0, 'EXTEND_END_DATE'])
  assert.equal(daysApart(before.endDate, done.body.items[0].endDate), 3)
  assert.equal(daysApart(before.activatedAt, done.body.items[0].paidThroughDate) - daysApart(before.activatedAt, before.paidThroughDate), 3, 'the next payment moves too')
  assert.equal(done.body.totalQuoteAmount, 2_200_000, 'added days are free')
  assert.deepEqual((await events(b.id)).filter((e) => e.startsWith('BREAKDOWN')).sort(), ['BREAKDOWN_REPORTED:email', 'BREAKDOWN_REPORTED:sms', 'BREAKDOWN_RESOLVED:email', 'BREAKDOWN_RESOLVED:sms'])

  // Days already made up for cannot be claimed again, and a same-day repair counts as one.
  assert.ok((await onItem(b.id, 'breakdown', fault({ reportedOn: ago(3) }))).body.fields.reportedOn)
  await onItem(b.id, 'breakdown', fault({ notifyClient: false }))
  const second = await onItem(b.id, 'breakdown/resolve', fixed())
  assert.equal(second.body.items[0].breakdowns[1].downtimeDays, 1)
  assert.equal(daysApart(before.endDate, second.body.items[0].endDate), 4)

  // A later extension keeps the added days.
  const extended = await onItem(b.id, 'extend', { months: 1, endDate: second.body.items[0].endDate })
  assert.ok(daysApart(second.body.items[0].endDate, extended.body.items[0].endDate) >= 28)
})

test('lost days can be credited instead, and damage by the client changes nothing', async () => {
  const b = await submit(await addUnit())
  await quote(b.id, 40_000, { applyVat: true })
  await approve(b.id)
  await act(b.id, 'payments', bank(881_600))
  await onItem(b.id, 'handover', handover)
  await backdate(b.id, 10)
  const before = (await detail(b.id)).items[0]
  await onItem(b.id, 'breakdown', fault({ reportedOn: dayOf(new Date(Date.now() - 5 * DAY).toISOString()) }))
  const credited = await onItem(b.id, 'breakdown/resolve', fixed({ compensation: 'INVOICE_CREDIT' }))
  // 5 days at 720,000 / 30, then VAT on what is left.
  assert.deepEqual([credited.body.items[0].breakdowns[0].creditKes, credited.body.totalQuoteAmount, credited.body.vatAmount], [120_000, 2_412_800, 332_800])
  assert.equal(credited.body.items[0].endDate, before.endDate)
  assert.equal((await detail(b.id)).nextPayment.amountKes, (720_000 - 120_000) * 1.16, 'the credit comes off the next month')

  await onItem(b.id, 'breakdown', fault({ category: 'OPERATOR_SITE_DAMAGE', lessorFault: false }))
  const damage = await onItem(b.id, 'breakdown/resolve', fixed({ lessorFault: false, compensation: 'INVOICE_CREDIT' }))
  const log = damage.body.items[0].breakdowns[1]
  assert.deepEqual([log.resolutionAction, log.daysAdded, log.creditKes, damage.body.totalQuoteAmount, damage.body.items[0].endDate], ['NO_CREDIT', 0, 0, 2_412_800, before.endDate])

  const full = await app.call('GET', `/api/quote/${b.ref}`, undefined, { 'x-tracking-key': b.key })
  assert.deepEqual([full.body.quote.credits, full.body.machines[0].breakdowns.length], [120_000, 2])
  assert.ok(!JSON.stringify(full.body).includes('Boom ram leaking'), 'staff notes stay with staff')
})

test('a broken machine is replaced in the middle of a lease without losing its history', async () => {
  const [first, spare, third] = [await addUnit(), await addUnit({ monthlyRateKes: 900_000, currentMeterReading: 3400 }), await addUnit()]
  const b = await bookingAt('ACTIVE', first)
  await backdate(b.id, 10)
  const before = (await detail(b.id)).items[0]
  assert.equal((await onItem(b.id, 'breakdown/replace', replacement(spare))).body.code, 'NO_BREAKDOWN')
  await onItem(b.id, 'breakdown', fault({ reportedOn: dayOf(new Date(Date.now() - 2 * DAY).toISOString()) }))

  const held = await addUnit()
  await bookingAt('APPROVED', held)
  for (const [unit, over, code] of [[held, {}, 'UNIT_LOCKED'], [await addUnit({ category: 'HEAVY_HAULAGE' }), {}, 'WRONG_TYPE'], [first, {}, 'ALREADY_LISTED'], [spare, { endMeterReading: 10 }, 'METER_BACKWARDS'], [spare, { startMeterReading: 10 }, 'METER_BACKWARDS'], [spare, { checklistSigned: false }, 'INVALID']] as const) {
    assert.equal((await onItem(b.id, 'breakdown/replace', replacement(unit, over))).body.code, code)
  }
  assert.equal((await detail(b.id)).items[0].breakdowns[0].resolvedAt, null, 'a refused swap leaves the breakdown open')

  const done = await onItem(b.id, 'breakdown/replace', replacement(spare))
  assert.equal(done.status, 200, JSON.stringify(done.body))
  const [now] = done.body.items
  assert.deepEqual([now.id, now.fleetItemId, now.monthlyRateSnapshot, now.startMeterReading, now.dispatchCondition.fuel, now.itemStatus], [before.id, spare, 720_000, 3450, 'Full', 'ON_SITE'])
  assert.deepEqual([now.breakdowns[0].resolutionAction, now.breakdowns[0].daysAdded, daysApart(before.endDate, now.endDate)], ['UNIT_SWAPPED', 2, 2])
  assert.deepEqual([now.swaps[0].fleetItemId, now.swaps[0].onSiteFrom, now.swaps[0].startMeterReading, now.swaps[0].endMeterReading, now.swaps[0].dispatchCondition.notes], [first, before.activatedAt, 3421.5, 3500, 'Light scratches on bucket'])
  assert.deepEqual([await availability(first), await availability(spare)], ['HIDDEN', 'LEASED'])
  const [old] = await query('SELECT "blacklistReason", "currentMeterReading" FROM "FleetItem" WHERE id = $1', [first])
  assert.deepEqual(old, { blacklistReason: 'Boom ram leaking', currentMeterReading: 3500 })
  assert.ok((await events(b.id)).includes('UNIT_REPLACED:sms'))
  // The first machine is repaired and can work elsewhere at once.
  await app.call('POST', `/api/fleet/${first}/clear`, {}, admin)
  await bookingAt('APPROVED', first)

  // Broken again, by the client this time: they pay the transport, and the history keeps both earlier units.
  await onItem(b.id, 'breakdown', fault({ category: 'OPERATOR_SITE_DAMAGE', lessorFault: false, notes: 'Rolled into a trench' }))
  const again = await onItem(b.id, 'breakdown/replace', replacement(third, { lessorFault: false, transportKes: 35_000 }))
  assert.deepEqual([again.body.totalQuoteAmount, again.body.items[0].swaps.map((s: { fleetItemId: string }) => s.fleetItemId), again.body.items[0].endDate], [2_235_000, [first, spare], now.endDate])
  assert.equal(again.body.items[0].swaps[1].onSiteFrom, again.body.items[0].swaps[0].onSiteTo)
  assert.equal((await detail(b.id)).nextPayment.amountKes, 35_000)

  const full = await app.call('GET', `/api/quote/${b.ref}`, undefined, { 'x-tracking-key': b.key })
  assert.equal(full.body.machines[0].earlierUnits.length, 2)
  assert.equal((await onItem(b.id, 'return', back)).body.status, 'COMPLETED')
  assert.equal(await availability(third), 'AVAILABLE')
})

test('two broken machines cannot both be replaced by the same spare', async () => {
  const spare = await addUnit()
  const broken = [await bookingAt('ACTIVE'), await bookingAt('ACTIVE'), await bookingAt('ACTIVE')]
  for (const b of broken) await onItem(b.id, 'breakdown', fault())
  const buyer = await bookingAt('QUOTED', spare)
  await accept(buyer.id)
  const results = await Promise.all([...broken.map((b) => onItem(b.id, 'breakdown/replace', replacement(spare))), act(buyer.id, 'approve')])
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409, 409])
  assert.equal((await query(`SELECT 1 FROM "BookingItem" WHERE "fleetItemId" = $1 AND "itemStatus" IN ('RESERVED', 'ON_SITE')`, [spare])).length, 1)
})

test('the draft agreement stays with staff until it is switched on', async () => {
  assert.equal((await app.call('GET', '/api/quote/terms')).body.version, 'DL-2026.2')
  assert.equal((await app.call('GET', '/api/terms')).status, 401)
  const draft = (await app.call('GET', '/api/terms', undefined, operations)).body
  assert.deepEqual([draft.live, draft.newest.version, draft.isDraft], ['DL-2026.2', 'DL-2026.3', true])
  const text = JSON.stringify(draft.newest)
  for (const topic of [/one thirtieth/, /replace a broken machine/, /Downtime is counted in whole days/, /250-hour/, /extend the lease/]) assert.match(text, topic)
  assert.ok(!/undefined|null/.test(text))
  assert.equal((await app.call('POST', '/api/quote', request(await addUnit(), { termsVersion: 'DL-2026.3' }))).body.code, 'TERMS_OUTDATED')
})

test('changing the VAT, credit or delivery rules never touches a booking that is already quoted or paid', async () => {
  const { rules, copy } = await fixSettings()
  const { clientMessage, renderText } = await import('../src/lib/notifications')
  const { withItems } = await import('../src/lib/booking-state-machine')
  const { prisma } = await import('../src/lib/prisma')
  const track = async (b: { ref: string; key: string }) => (await app.call('GET', `/api/quote/${b.ref}`, undefined, { 'x-tracking-key': b.key })).body
  const mail = async (id: string) => renderText(clientMessage('QUOTED', await prisma.booking.findUniqueOrThrow({ where: { id }, include: withItems })))
  const withVat = async () => {
    const b = await submit([machine(await addUnit()), machine(await addUnit())])
    await quote(b.id, 40_000, { applyVat: true })
    return b
  }
  const quoted = await withVat()
  const paid = await withVat()
  await approve(paid.id)
  await act(paid.id, 'payments', bank(1_763_200)) // month 1 and delivery for both, + 16%
  await onItem(paid.id, 'handover', handover, 0)
  await onItem(paid.id, 'handover', handover, 1)
  await backdate(paid.id, 10)
  const unpriced = await submit(await addUnit())
  const untouched = await submit(await addUnit())
  await quote(untouched.id, 40_000, { applyVat: true })

  // `currentRules` is today's, for staff about to send a quote. Everything else belongs to the booking.
  const picture = async () => Promise.all([quoted, paid].map(async (b) => [{ ...(await detail(b.id)), currentRules: null }, await track(b), await mail(b.id)]))
  const before = await picture()
  assert.deepEqual([before[1][0].items[0].paidMonths, before[1][0].nextPayment.amountKes], [1, 1_670_400])
  Object.assign(rules, { vatRate: 0.18, deliveryBasis: 'ROUND_TRIP', breakdownCreditDivisor: 26 })
  // Other types go by low-bed now, and it is called something else.
  rules.lowBedTypes = ['HEAVY_HAULAGE']
  copy.delivery.ONE_WAY.lowBedTerm = 'one-way trailer delivery'
  try {
    assert.deepEqual(await picture(), before)
    assert.deepEqual((await detail(quoted.id)).currentRules, { vatRate: 0.18, deliveryBasis: 'ROUND_TRIP', deliveryTerm: 'delivery and collection', breakdownCreditDivisor: 26, minHireMonths: 1, maxHireMonths: 36, minHireDays: 1, maxHireDays: 29, reminderDays: 7 })

    // Everything that works out money again later still uses the booking's own rules.
    const ago = (days: number) => dayOf(new Date(Date.now() - days * DAY).toISOString())
    await onItem(paid.id, 'breakdown', fault({ reportedOn: ago(5) }))
    const credited = await onItem(paid.id, 'breakdown/resolve', fixed({ compensation: 'INVOICE_CREDIT' }))
    assert.equal(credited.body.items[0].breakdowns[0].creditKes, 120_000, '5 days at 720,000 / 30')
    assert.equal(credited.body.totalQuoteAmount, (4_400_000 - 120_000) * 1.16)
    const extended = await onItem(paid.id, 'extend', { months: 1, endDate: credited.body.items[0].endDate })
    assert.equal(extended.body.totalQuoteAmount, Math.round((5_120_000 - 120_000) * 1.16))
    assert.equal((await act(paid.id, 'payments', bank(1_531_200))).status, 200) // two months less the credit, + 16%
    assert.deepEqual((await detail(paid.id)).items.map((i: { paidMonths: number }) => i.paidMonths), [2, 2])

    const removed = await onItem(quoted.id, 'remove', {}, 1)
    assert.deepEqual([removed.body.totalQuoteAmount, removed.body.vatRate], [2_552_000, 0.16], 'taking a machine off is not a new quote')
    assert.equal((await approve(untouched.id)).body.vatRate, 0.16)
    assert.equal((await act(untouched.id, 'payments', bank(881_600))).body.outcome, 'PAID')

    // Only an official quote takes today's rules: a first one, or one that staff send again.
    const fixedRules = (b: Record<string, unknown>) => [b.vatRate, b.deliveryBasis, b.breakdownCreditDivisor]
    const row = await detail(unpriced.id)
    assert.deepEqual(fixedRules(row), [null, null, null])
    const first = await quote(unpriced.id, 40_000, { applyVat: true })
    assert.deepEqual([...fixedRules(first.body), first.body.totalQuoteAmount], [0.18, 'ROUND_TRIP', 26, 2_596_000])
    rules.lowBedTypes = ['EARTHMOVING']
    await quote(unpriced.id, 40_000, { applyVat: true })
    assert.match(await mail(unpriced.id), /Low-bed delivery and collection[\s\S]*VAT \(18%\)/)
    assert.ok(!/Return collection/.test(await mail(unpriced.id)))
    await fixSettings()
    assert.deepEqual(fixedRules(await detail(unpriced.id)), [0.18, 'ROUND_TRIP', 26])
    const again = await quote(unpriced.id, 40_000, { applyVat: true })
    assert.deepEqual([...fixedRules(again.body), again.body.totalQuoteAmount], [0.16, 'ONE_WAY', 30, 2_552_000])
    assert.deepEqual(fixedRules((await quote(unpriced.id)).body), [null, 'ONE_WAY', 30], 'no VAT on this quote, so no rate')
    assert.match(await mail(unpriced.id), /One-way low-bed delivery[\s\S]*Return collection/)
    const log = (await detail(unpriced.id)).auditLogs.filter((a: { action: string }) => a.action.startsWith('QUOTE_')).map((a: { metadata: Record<string, unknown> }) => a.metadata.vatRate)
    assert.deepEqual(log, [null, 0.16, 0.18, 0.18], 'the history keeps the rules of every quote that went out')
  } finally {
    await fixSettings()
  }
})

test('quotes from before delivery was recorded just say "Delivery"', async () => {
  const { clientMessage, renderText } = await import('../src/lib/notifications')
  const { withItems } = await import('../src/lib/booking-state-machine')
  const { prisma } = await import('../src/lib/prisma')
  const b = await bookingAt('ACTIVE')
  // As the migrations leave them.
  await query(`UPDATE "Booking" SET "deliveryBasis" = NULL WHERE id = $1`, [b.id])
  await query(`UPDATE "BookingItem" SET "deliveryLabel" = 'Delivery' WHERE "bookingId" = $1`, [b.id])
  const full = (await app.call('GET', `/api/quote/${b.ref}`, undefined, { 'x-tracking-key': b.key })).body
  assert.deepEqual([full.machines[0].deliveryLabel, full.delivery], ['Delivery', { term: 'delivery', note: null }])
  const booking = await prisma.booking.findUniqueOrThrow({ where: { id: b.id }, include: withItems })
  for (const event of ['QUOTED', 'APPROVED', 'EXPIRY_REMINDER'] as const) {
    const message = clientMessage(event, booking)
    assert.ok(!/one-way|quote for collection|collection quote|Return collection/i.test(renderText(message) + message.sms), event)
  }
})

test('a booking keeps the agreement it accepted, and is never shown another one', async () => {
  const b = await bookingAt('ACTIVE')
  const track = async (ref: string, key: string) => (await app.call('GET', `/api/quote/${ref}`, undefined, { 'x-tracking-key': key })).body
  const full = await track(b.ref, b.key)
  assert.deepEqual([full.termsVersion, full.terms.version], ['DL-2026.2', 'DL-2026.2'])
  await query(`INSERT INTO "AgreementVersion" VALUES ('DL-TEST', 'today', '[]', '[]', 'x')`)
  for (const change of [`"termsVersion" = 'DL-TEST'`, `"termsVersion" = NULL`, `"termsAcceptedAt" = now()`, `"termsAccepted" = false`]) {
    await assert.rejects(query(`UPDATE "Booking" SET ${change} WHERE id = $1`, [b.id]), /agreement a client accepted cannot be changed/, change)
  }
  await assert.rejects(query(`INSERT INTO "Booking" (id, "referenceCode", "clientName", "companyName", "clientEmail", "siteLocation", "termsVersion", "updatedAt") VALUES ('x', 'LGS-2020-0001', 'K', 'K', 'k@x.co', 'Ruiru', 'DL-1999.1', now())`), /termsVersion_fkey/)

  // Moved over from the old system, where no version was recorded, or recorded under a name nobody knows.
  const { trackingKey } = await import('../src/lib/tracking')
  const insert = `INSERT INTO "Booking" (id, "referenceCode", "clientName", "companyName", "clientEmail", "siteLocation", "termsVersion", "updatedAt") VALUES ($1, $1, 'K', 'K', 'k@x.co', 'Ruiru', $2, now())`
  await query(insert, ['LGS-2020-0001', null])
  const [{ definition }] = await query<{ definition: string }>(`SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conname = 'Booking_termsVersion_fkey'`)
  await query(`ALTER TABLE "Booking" DROP CONSTRAINT "Booking_termsVersion_fkey"`)
  await query(insert, ['LGS-2020-0002', 'DL-1999.1'])
  await query(`ALTER TABLE "Booking" ADD CONSTRAINT "Booking_termsVersion_fkey" ${definition}`)
  for (const [ref, version] of [['LGS-2020-0001', null], ['LGS-2020-0002', 'DL-1999.1']] as const) {
    const old = await track(ref, trackingKey(ref))
    assert.deepEqual([old.access, old.termsVersion, old.terms], ['full', version, null])
  }
})

test('hire and extension limits come from the rules, and are the same limit', async () => {
  const { rules } = await fixSettings()
  const unit = await addUnit()
  const ask = async (durationMonths: number) => app.call('POST', '/api/quote', request([machine(unit, { durationMonths })]))
  const b = await bookingAt('ACTIVE')
  const extend = async (months: number) => onItem(b.id, 'extend', { months, endDate: (await detail(b.id)).items[0].endDate })
  assert.deepEqual((await app.call('GET', '/api/site')).body.rules, { minHireMonths: 1, maxHireMonths: 36, minHireDays: 1, maxHireDays: 29 })
  assert.equal((await ask(37)).body.fields['items.0.durationMonths'], 'For leases over 36 months, please contact us.')
  assert.equal((await extend(37)).body.fields.months, 'Add 36 months at most.')
  assert.equal((await ask(36)).status, 201)
  assert.equal((await extend(36)).status, 200)
  Object.assign(rules, { minHireMonths: 2, maxHireMonths: 6, maxMachinesPerRequest: 1 })
  try {
    assert.equal((await detail(b.id)).currentRules.maxHireMonths, 6)
    assert.equal((await ask(1)).body.fields['items.0.durationMonths'], 'The minimum lease is 2 months.')
    assert.deepEqual([(await ask(7)).status, (await extend(7)).status, (await extend(1)).status], [400, 400, 200])
    assert.match((await app.call('POST', '/api/quote', request([machine(unit, { durationMonths: 2 }), machine(await addUnit(), { durationMonths: 2 })]))).body.fields.items, /more than 1 machines/)
  } finally {
    Object.assign(rules, RULES)
  }
})

test('a machine keeps its own delivery line through swaps, removals and extensions', async () => {
  const { rules } = await fixSettings()
  const b = await submit([machine(await addUnit()), machine(await addUnit({ category: 'HEAVY_HAULAGE', meterUnit: 'KM' })), machine(await addUnit())])
  const lines = async () => (await app.call('GET', `/api/quote/${b.ref}`, undefined, { 'x-tracking-key': b.key })).body.machines.map((m: { deliveryLabel: string }) => m.deliveryLabel)
  assert.deepEqual(await lines(), ['Delivery', 'Delivery', 'Delivery'], 'nothing is promised before the quote')
  await quote(b.id)
  const quoted = ['One-way low-bed delivery', 'One-way delivery', 'One-way low-bed delivery']
  assert.deepEqual(await lines(), quoted)
  rules.lowBedTypes = []
  try {
    await onItem(b.id, 'swap', { fleetItemId: await addUnit() }, 0)
    assert.deepEqual(await lines(), quoted)
    // The swap needs a new quote. It goes out while the rules are as before.
    await fixSettings()
    await quote(b.id)
    Object.assign(rules, { lowBedTypes: [] })
    await approve(b.id)
    await onItem(b.id, 'remove', { reason: 'No longer needed' }, 2)
    await act(b.id, 'payments', bank(1_520_000))
    await onItem(b.id, 'handover', handover, 0)
    await onItem(b.id, 'extend', { months: 1, endDate: (await detail(b.id)).items[0].endDate }, 0)
    await onItem(b.id, 'breakdown', fault(), 0)
    assert.equal((await onItem(b.id, 'breakdown/replace', replacement(await addUnit()), 0)).status, 200)
    assert.deepEqual(await lines(), quoted.slice(0, 2))
    const sent = (await detail(b.id)).auditLogs.find((a: { action: string }) => a.action === 'QUOTE_SENT')
    assert.deepEqual(sent.metadata.machines.map((m: { deliveryLabel: string }) => m.deliveryLabel), quoted, 'and the history has what was sent')
    assert.equal((await app.call('GET', '/api/quote/fleet')).body.find((i: { category: string }) => i.category === 'EARTHMOVING').deliveryLabel, 'One-way delivery', 'the catalog follows the rule of today')
  } finally {
    await fixSettings()
  }
  await assert.rejects(query(`UPDATE "BookingItem" SET "deliveryLabel" = NULL WHERE "bookingId" = $1`, [b.id]), /quoted_with_label/)
})

test('a demonstration says so wherever it shows how to pay', async () => {
  const { business } = await fixSettings()
  const { clientMessage, renderHtml, renderText } = await import('../src/lib/notifications')
  const { withItems } = await import('../src/lib/booking-state-machine')
  const { prisma } = await import('../src/lib/prisma')
  const b = await bookingAt('APPROVED')
  const booking = await prisma.booking.findUniqueOrThrow({ where: { id: b.id }, include: withItems })
  const pay = async () => (await app.call('GET', `/api/quote/${b.ref}`, undefined, { 'x-tracking-key': b.key })).body.paymentInstructions
  assert.equal((await pay()).demoNote, null)
  assert.match(clientMessage('APPROVED', booking).sms!, /Paybill 222222, Acc LGS-/)
  assert.ok(!/demonstration/i.test(renderHtml(clientMessage('APPROVED', booking))))
  business.demo = true
  try {
    assert.match((await pay()).demoNote, /not real/)
    const message = clientMessage('APPROVED', booking)
    assert.match(renderText(message), /demonstration[\s\S]*M-Pesa Paybill/)
    assert.match(message.sms!, /please do not pay/)
    assert.ok(!message.sms!.includes('222222'))
  } finally {
    business.demo = false
  }
})

test('a stuck database gives a clear answer, and the API recovers by itself', async () => {
  const { Client } = await import('pg')
  const blocker = new Client({ connectionString: process.env.TEST_DATABASE_URL })
  await blocker.connect()
  await blocker.query('BEGIN; LOCK TABLE "FleetItem" IN ACCESS EXCLUSIVE MODE')
  try {
    const res = await app.call('GET', '/api/quote/fleet')
    assert.deepEqual([res.status, res.body.code], [503, 'DATABASE_SLOW'])
  } finally {
    await blocker.query('ROLLBACK')
    await blocker.end()
  }
  assert.equal((await app.call('GET', '/api/quote/fleet')).status, 200)
})

test('client text is escaped in emails', async () => {
  const { renderHtml } = await import('../src/lib/notifications')
  const html = renderHtml({ subject: 's', heading: '<script>alert(1)</script>', intro: ['"Kamau" & Sons'], rows: [['<b>', '<img src=x>']], sms: '' })
  assert.ok(!/<script>|<img|<b>/.test(html))
})

test('every SMS uses the cheap character set and fits in one segment', async () => {
  const { clientMessage } = await import('../src/lib/notifications')
  const { withItems } = await import('../src/lib/booking-state-machine')
  const { prisma } = await import('../src/lib/prisma')
  const several = await submit([machine(await addUnit()), machine(await addUnit({ name: 'CAT 320 Hydraulic Excavator with long reach boom' }))])
  await quote(several.id)
  await approve(several.id)
  await act(several.id, 'payments', bank(2_000_000))
  for (const { id } of [await bookingAt('ACTIVE'), several]) {
    const booking = await prisma.booking.findUniqueOrThrow({ where: { id }, include: withItems })
    const last = booking.items.slice(-1)
    const breakdowns = [
      { daysAdded: 12, creditKes: 0, transportKes: 0 }, { daysAdded: 0, creditKes: 1_250_000, transportKes: 0 }, { daysAdded: 0, creditKes: 0, transportKes: 125_000 }, { daysAdded: 0, creditKes: 0, transportKes: 0 },
    ].map((log) => ({ ...log, id: 'log', downtimeDays: 12, category: 'ELECTRICAL' }) as never)
    for (const item of last) Object.assign(item, { paidThroughDate: new Date(), endDate: new Date(), swaps: [{ breakdownId: 'log', fleetItem: item.fleetItem }] })
    const events = ['PENDING_REVIEW', 'QUOTED', 'APPROVED', 'PAID', 'PAYMENT_RECEIVED', 'ACTIVE', 'EXPIRY_REMINDER', 'COMPLETED', 'REJECTED', 'CANCELLED', 'MACHINE_RETURNED', 'MACHINE_REMOVED', 'PAYMENT_REMINDER', 'LEASE_EXTENDED', 'BREAKDOWN_REPORTED'] as const
    const cases = [...events.map((event) => ({ event, breakdown: undefined })), ...breakdowns.flatMap((breakdown) => [{ event: 'BREAKDOWN_RESOLVED' as const, breakdown }, { event: 'UNIT_REPLACED' as const, breakdown }])]
    for (const { event, breakdown } of cases) {
      const aboutOne = ['ACTIVE', 'MACHINE_RETURNED', 'MACHINE_REMOVED', 'PAYMENT_REMINDER', 'LEASE_EXTENDED', 'BREAKDOWN_REPORTED', 'BREAKDOWN_RESOLVED', 'UNIT_REPLACED'].includes(event)
      const message = clientMessage(event, booking, { receipt: { reference: 'SGH8K92LMN', amountKes: 250_000, outcome: 'PARTIAL' }, months: 12, breakdown, ...(aboutOne ? { items: last, reason: 'Not needed' } : {}) })
      assert.match(message.sms!, /^[A-Za-z0-9 .,:;?!&()'"%+\-*=/@#_\n]+$/, `${event}: ${message.sms}`)
      assert.ok(message.sms!.length <= 160, `${event} is ${message.sms!.length} characters: ${message.sms}`)
      assert.ok(!/undefined|null|NaN/.test(JSON.stringify(message)), `${event}: ${JSON.stringify(message)}`)
    }
  }
})

const track = async (b: { ref: string; key: string }) => (await app.call('GET', `/api/quote/${b.ref}`, undefined, { 'x-tracking-key': b.key })).body
const answer = (b: { ref: string; key: string }, what: 'accept' | 'decline', body: unknown, key = b.key) => app.call('POST', `/api/quote/${b.ref}/${what}`, body, key ? { 'x-tracking-key': key } : {})
const kenyan = { revision: 1, clientType: 'KENYAN', kraPin: ' p051234567x ' }

test('a client accepts online, and only then can staff approve', async () => {
  const b = await bookingAt('QUOTED')
  assert.deepEqual([(await act(b.id, 'approve')).status, (await act(b.id, 'approve')).body.code], [409, 'NOT_ACCEPTED'])
  for (const key of ['', 'wrong-key']) assert.deepEqual([(await answer(b, 'accept', kenyan, key)).status, (await answer(b, 'decline', { reason: 'No thanks' }, key)).status], [403, 403])
  const other = await bookingAt('QUOTED')
  assert.equal((await answer(b, 'accept', kenyan, other.key)).status, 403, 'the key of another booking opens nothing here')

  assert.ok((await answer(b, 'accept', { revision: 1 })).body.fields.clientType)
  assert.match((await answer(b, 'accept', { ...kenyan, kraPin: '' })).body.fields.kraPin, /Enter the KRA PIN/)
  for (const kraPin of ['P05123456X', 'B051234567X']) assert.ok((await answer(b, 'accept', { ...kenyan, kraPin })).body.fields.kraPin)
  assert.equal((await answer(b, 'accept', { ...kenyan, revision: 2 })).body.code, 'QUOTE_CHANGED')
  assert.equal((await track(b)).accepted, false)

  // Two taps on the button count once.
  const taps = await Promise.all([answer(b, 'accept', kenyan), answer(b, 'accept', kenyan)])
  assert.deepEqual(taps.map((r) => r.status).sort(), [200, 409])
  const now = await track(b)
  assert.deepEqual([now.status, now.accepted, now.hasKraPin, now.revisions[0].accepted.online, now.revisions[0].accepted.endedAt], ['QUOTED', true, true, true, null])
  assert.ok(!JSON.stringify(now).includes('P051234567X'))
  const row = await detail(b.id)
  assert.deepEqual([row.clientType, row.kraPin, row.quoteAccepted], ['KENYAN', 'P051234567X', true])
  const list = (await app.call('GET', `/api/bookings?q=${b.ref}`, undefined, admin)).body.items[0]
  assert.equal(list.quoteAccepted, true)
  assert.deepEqual((await events(b.id)).filter((e) => e.startsWith('QUOTE_ACCEPTED')).sort(), ['QUOTE_ACCEPTED:email', 'QUOTE_ACCEPTED:email'], 'the client and staff, and no SMS to pay for')
  assert.equal((await act(b.id, 'approve')).body.status, 'APPROVED')
  assert.equal((await answer(b, 'decline', { reason: 'Too late' })).body.code, 'INVALID_TRANSITION')
})

test('foreign and tax-exempt clients are not stopped by the KRA PIN, but an exempt client never accepts VAT', async () => {
  const foreign = await submit(await addUnit(), { clientPhone: '+44 7911 123456' })
  await quote(foreign.id, 40_000, { applyVat: true })
  assert.equal((await answer(foreign, 'accept', { revision: 1, clientType: 'FOREIGN' })).status, 200)
  assert.equal((await track(foreign)).smsUpdates, false)
  assert.ok((await app.call('POST', `/api/quote/${foreign.ref}/verify`, { contact: '+447911123456' })).body.trackingKey, 'they can find their booking by phone too')
  assert.equal((await act(foreign.id, 'approve')).status, 200)
  const sent = await events(foreign.id)
  assert.ok(sent.includes('QUOTED:email') && sent.includes('APPROVED:email'))
  assert.deepEqual(sent.filter((e) => e.endsWith(':sms')), [], 'our SMS reach Kenya only')

  const exempt = await bookingAt('QUOTED')
  await quote(exempt.id, 40_000, { applyVat: true })
  const claim = { revision: 2, clientType: 'TAX_EXEMPT', taxReference: 'KRA/EXM/2026/118' }
  const refused = await answer(exempt, 'accept', claim)
  assert.deepEqual([refused.status, refused.body.code], [409, 'TAX_EXEMPT_VAT'])
  assert.match(refused.body.error, /call us/)
  assert.equal((await accept(exempt.id, { clientType: 'TAX_EXEMPT' })).body.code, 'TAX_EXEMPT_VAT', 'nor can staff record it')
  assert.equal((await detail(exempt.id)).clientType, null)
  const free = await quote(exempt.id, 40_000, { note: 'Exemption checked, VAT removed.' })
  assert.deepEqual([free.body.vatAmount, free.body.totalQuoteAmount], [null, 2_200_000])
  assert.equal((await answer(exempt, 'accept', { ...claim, revision: 3 })).status, 200)
  const row = await detail(exempt.id)
  assert.deepEqual([row.clientType, row.taxReference, row.kraPin], ['TAX_EXEMPT', 'KRA/EXM/2026/118', null])
})

test('each quote sent is a version, with what changed and why, and a new one ends the old acceptance', async () => {
  const b = await submit([machine(await addUnit()), machine(await addUnit())])
  const [one, two] = await itemsOf(b.id)
  const send = (over: Record<string, unknown> = {}, first: Record<string, unknown> = {}) => act(b.id, 'quote', { items: [{ id: one.id, mobilizationFee: 40_000, ...first }, { id: two.id, mobilizationFee: 40_000 }], applyVat: true, ...over })
  await send()
  assert.equal((await answer(b, 'accept', kenyan)).status, 200)

  const start = soon(20)
  await send({ applyVat: false, note: 'You asked for a longer hire, so the rate comes down. Your exemption is confirmed.' }, { monthlyRate: 700_000, durationMonths: 6, startDate: start, mobilizationFee: 55_000 })
  const full = await track(b)
  assert.deepEqual([full.accepted, full.revisions.length, full.revisions[0].accepted.endedAt !== null, full.revisions[1].accepted], [false, 2, true, null])
  const { changes, note, snapshot } = full.revisions[1]
  assert.match(note, /longer hire/)
  const said = changes.join('\n')
  for (const part of [/monthly rate: KES 700,000, was KES 720,000/, /start date: /, /length of hire: 6 months, was 3 months/, /delivery price: KES 55,000, was KES 40,000/, /VAT has been taken off/, /Total: KES 6,455,000, was KES 5,104,000/]) assert.match(said, part)
  assert.deepEqual([snapshot.total, full.revisions[0].snapshot.total, full.revisions[0].snapshot.vatRate], [6_455_000, 5_104_000, 0.16], 'version 1 stays as it was sent')
  assert.equal((await answer(b, 'accept', kenyan)).body.code, 'QUOTE_CHANGED', 'nobody accepts figures they have not seen')
  assert.equal((await act(b.id, 'approve')).body.code, 'NOT_ACCEPTED')

  const { clientMessage, renderText } = await import('../src/lib/notifications')
  const { withItems } = await import('../src/lib/booking-state-machine')
  const { prisma } = await import('../src/lib/prisma')
  const mail = clientMessage('QUOTED', await prisma.booking.findUniqueOrThrow({ where: { id: b.id }, include: withItems }))
  assert.match(mail.subject, /your quote has changed/)
  for (const part of [/version 2/, /From our team: You asked for a longer hire/, /What changed: .*VAT has been taken off/, /You accepted an earlier version\. That no longer counts/]) assert.match(renderText(mail), part)

  // A swap or a removal ends the acceptance at once, before there is a new quote to accept.
  assert.equal((await answer(b, 'accept', { ...kenyan, revision: 2, kraPin: undefined })).status, 200, 'the PIN is already on file')
  await onItem(b.id, 'swap', { fleetItemId: await addUnit() }, 1)
  const between = await track(b)
  assert.deepEqual([between.accepted, between.quoteOutdated, between.revisions.length], [false, true, 2])
  assert.equal((await answer(b, 'accept', { ...kenyan, revision: 2 })).body.code, 'QUOTE_CHANGED')
  assert.equal((await act(b.id, 'approve')).body.code, 'QUOTE_OUTDATED')
  await onItem(b.id, 'remove', {}, 0)
  await act(b.id, 'quote', { items: [{ id: two.id, mobilizationFee: 40_000 }] })
  const last = await track(b)
  assert.deepEqual([last.quoteOutdated, last.revisions.length, last.revisions[2].snapshot.machines.length], [false, 3, 1])
  assert.match(last.revisions[2].changes.join('\n'), /is no longer in the quote[\s\S]*takes the place of/)
  assert.equal((await answer(b, 'accept', { ...kenyan, revision: 3 })).status, 200)
  assert.equal((await act(b.id, 'approve')).body.status, 'APPROVED')
  assert.equal((await send()).status, 409, 'no new quote once the payment hold is running')
  const logged = (await detail(b.id)).auditLogs.filter((a: { action: string }) => a.action === 'QUOTE_REVISED').map((a: { metadata: { revision: number } }) => a.metadata.revision)
  assert.deepEqual(logged, [3, 2])

  for (const sql of [`UPDATE "QuoteRevision" SET "note" = 'x'`, `UPDATE "QuoteRevision" SET "snapshot" = '{}'`, `UPDATE "QuoteRevision" SET "acceptanceEndedAt" = NULL`, `DELETE FROM "QuoteRevision"`]) {
    await assert.rejects(query(`${sql} WHERE "bookingId" = $1`, [b.id]), /cannot be changed once it is sent/, sql)
  }
})

test('a client declines in their own words, and it never looks like our cancellation', async () => {
  const b = await bookingAt('QUOTED')
  assert.ok((await answer(b, 'decline', { reason: ' ' })).body.fields.reason)
  assert.equal((await answer(b, 'decline', { reason: 'We found a machine closer to the site' })).status, 200)
  const full = await track(b)
  assert.deepEqual([full.status, full.declinedByClient, full.closureReason], ['CANCELLED', true, 'We found a machine closer to the site'])
  const row = await detail(b.id)
  assert.ok(row.declinedByClientAt)
  assert.deepEqual([row.auditLogs.find((a: { action: string }) => a.action === 'QUOTE_DECLINED').staffUser, row.nextStatuses], [null, []])
  const sent = await events(b.id)
  assert.ok(sent.includes('QUOTE_DECLINED:email') && !sent.some((e) => e.startsWith('CANCELLED')))
  const ours = await bookingAt('QUOTED')
  await act(ours.id, 'cancel', { reason: 'Machine sold' })
  assert.equal((await track(ours)).declinedByClient, false)
})

test('staff record an acceptance by phone or LPO, and their note stays with them', async () => {
  const b = await bookingAt('QUOTED')
  assert.ok((await accept(b.id, { note: '' })).body.fields.note)
  assert.ok((await accept(b.id, { via: 'ONLINE' })).body.fields.via, 'staff cannot pretend the client did it online')
  assert.equal((await accept(b.id, { via: 'LPO', note: 'LPO 4471 from Mr Otieno' })).status, 200)
  const row = await detail(b.id)
  assert.deepEqual([row.revisions[0].acceptedVia, row.revisions[0].acceptanceNote, row.revisions[0].acceptedBy.name], ['LPO', 'LPO 4471 from Mr Otieno', 'Admin'])
  const full = JSON.stringify(await track(b))
  assert.ok(!/4471|Otieno|acceptanceNote|sentById|acceptedById/.test(full))
  assert.equal((await act(b.id, 'approve')).status, 200)
})

test('a request for one machine that has just gone names it', async () => {
  const unit = await addUnit({ name: 'Bomag Roller' })
  await bookingAt('APPROVED', unit)
  const res = await app.call('POST', '/api/quote', request(unit))
  assert.deepEqual([res.status, Object.keys(res.body.fields)], [409, ['items.0.fleetItemId']])
  assert.match(res.body.error, /just reserved the Bomag Roller \(T \d+\)/)
})

test('the booking prefix is a setting, the count carries on, and old references keep working', async () => {
  const { business } = await fixSettings()
  const old = await submit(await addUnit())
  business.referencePrefix = 'SGN'
  try {
    const fresh = await submit(await addUnit())
    const number = (ref: string) => Number(ref.split('-')[2])
    assert.match(fresh.ref, /^SGN-\d{4}-\d{4}$/)
    assert.equal(number(fresh.ref), number(old.ref) + 1)
    assert.deepEqual([(await track(old)).referenceCode, (await track(fresh)).access], [old.ref, 'full'])
    assert.equal((await app.call('POST', `/api/quote/${old.ref.toLowerCase()}/verify`, { contact: '0712345678' })).body.trackingKey, old.key)
    assert.equal((await quote(old.id)).status, 200)
    assert.equal((await answer(old, 'accept', kenyan)).status, 200)
  } finally {
    await fixSettings()
  }
})

const say = (b: { ref: string; key: string }, body: unknown, key = b.key, from?: string) => app.call('POST', `/api/quote/${b.ref}/messages`, { body }, { ...(key ? { 'x-tracking-key': key } : {}), ...(from ? { 'x-forwarded-for': from } : {}) })
type Said = { author: string; body: string; revision: number | null }
const thread = async (b: { ref: string; key: string }) => (await track(b)).messages as Said[]

test('the conversation writes down every step by itself, with what changed and why', async () => {
  const b = await submit([machine(await addUnit()), machine(await addUnit()), machine(await addUnit())])
  assert.deepEqual(await thread(b), [])
  await quote(b.id, 40_000, { note: 'Delivery includes the escort.' })
  await answer(b, 'accept', kenyan)
  await onItem(b.id, 'swap', { fleetItemId: await addUnit() }, 0)
  await onItem(b.id, 'remove', { reason: 'STAFF-ONLY he argued about price' }, 2)
  await quote(b.id, 45_000, { applyVat: true, note: 'You asked for a lighter machine.' })
  await accept(b.id, { via: 'LPO', note: 'STAFF-ONLY LPO 4471' })
  await act(b.id, 'approve')
  await act(b.id, 'payments', bank(500_000, 'THREAD0001'))
  await act(b.id, 'payments', bank(2_000_000, 'THREAD0002'))
  await onItem(b.id, 'handover', handover, 0)
  await onItem(b.id, 'remove', { reason: 'You no longer need it' }, 1)
  const item = (await detail(b.id)).items[0]
  await onItem(b.id, 'extend', { months: 2, endDate: item.endDate }, 0)
  await onItem(b.id, 'breakdown', fault({ notes: 'STAFF-ONLY old hose, our mistake', notifyClient: false }), 0)
  await onItem(b.id, 'breakdown/resolve', fixed(), 0)
  await onItem(b.id, 'breakdown', fault({ notes: 'STAFF-ONLY pump' }), 0)

  const said = await thread(b)
  const wanted = [
    /^Version 1 of the quote was sent\. Total: KES 6,600,000\.\n\nFrom our team: Delivery includes the escort\.$/,
    /^Version 1 of the quote was accepted online\.$/,
    /takes the place of .* A new version of the quote will follow\.$/,
    /was taken off this booking\. A new version of the quote will follow\.$/,
    /^Version 2 of the quote was sent\. It replaces version 1\. Total: KES [\d,]+, with VAT\.\n\nFrom our team: You asked for a lighter machine\.\n\nWhat changed:\n• /,
    /^Version 2 of the quote was accepted with an LPO\.$/,
    /^We received KES 500,000, receipt THREAD0001\.$/,
    /^We received KES 2,000,000, receipt THREAD0002\. The first payment is complete\.$/,
    /was handed over\. Its lease runs until /,
    /was taken off this booking\. Reason: You no longer need it$/,
    /was extended by 2 months, to .* New total: KES /,
    /is ready to work again\. 1 day was added free/, // the breakdown before it was kept quiet, as staff chose
    /^A breakdown was logged on .*keep it switched off/,
  ]
  assert.equal(said.length, wanted.length, JSON.stringify(said.map((m) => m.body), null, 1))
  wanted.forEach((text, i) => assert.match(said[i].body, text))
  assert.ok(said.every((m) => m.author === 'SYSTEM'))
  assert.deepEqual(said.map((m) => m.revision).slice(0, 6), [1, 1, null, null, 2, 2])
  assert.match(said[4].body, /VAT[\s\S]*Total: KES/)
  assert.ok(!said.some((m) => /undefined|null|NaN/.test(m.body)))

  // A step that fails leaves no trace in the conversation.
  assert.equal((await act(b.id, 'payments', bank(10, 'THREAD0001'))).status, 409)
  assert.equal((await thread(b)).length, wanted.length)

  const no = await bookingAt('QUOTED')
  await answer(no, 'decline', { reason: 'Found one nearer' })
  assert.match((await thread(no)).at(-1)!.body, /declined by the client\. Their reason: Found one nearer$/)
})

test('client and staff write to each other, and the other side gets an email', async () => {
  const { flushNotifications, postedMessage, renderHtml } = await import('../src/lib/notifications')
  const b = await bookingAt('QUOTED')
  const row = async () => (await app.call('GET', `/api/bookings?q=${b.ref}`, undefined, admin)).body.items[0]
  assert.equal((await row()).awaitingReply, false, 'what the system wrote needs no answer')
  assert.equal((await say(b, 'Can you deliver on Sunday?')).status, 201)
  assert.equal((await row()).awaitingReply, true)
  assert.equal((await act(b.id, 'messages', { body: 'Yes.\n\nFrom 7am.' }, operations)).status, 201)
  assert.equal((await row()).awaitingReply, false)
  await flushNotifications()
  assert.deepEqual((await events(b.id)).filter((e) => e.startsWith('MESSAGE')).sort(), ['MESSAGE_TO_CLIENT:email', 'MESSAGE_TO_STAFF:email'], 'email only, to the other side')
  const to = await query<{ to: string }>(`SELECT metadata->>'to' AS to FROM "AuditLog" WHERE "bookingId" = $1 AND metadata->>'event' LIKE 'MESSAGE%' ORDER BY metadata->>'event'`, [b.id])
  assert.deepEqual(to.map((r) => r.to), ['kamau@example.com', 'ops@example.com'])

  const [mine, theirs] = (await thread(b)).slice(-2)
  assert.deepEqual([mine.author, mine.body, mine.revision, theirs.author, theirs.body], ['CLIENT', 'Can you deliver on Sunday?', 1, 'STAFF', 'Yes.\n\nFrom 7am.'])
  assert.ok(!('staffUser' in theirs) && !JSON.stringify(await track(b)).includes('"Ops"'), 'clients are not told which member of staff')
  assert.equal((await detail(b.id)).messages.at(-1).staffUser.name, 'Ops')

  const { withItems } = await import('../src/lib/booking-state-machine')
  const { prisma } = await import('../src/lib/prisma')
  const booking = await prisma.booking.findUniqueOrThrow({ where: { id: b.id }, include: withItems })
  const html = renderHtml(postedMessage('STAFF', booking, '<img src=x onerror=alert(1)>\nSecond line'))
  assert.ok(html.includes('&lt;img src=x') && !html.includes('<img'))
  assert.equal(postedMessage('CLIENT', booking, 'x').sms, undefined)
})

test('internal notes never reach the conversation, and nobody writes in a booking that is not theirs', async () => {
  const [b, other] = [await bookingAt('QUOTED'), await bookingAt('QUOTED')]
  await app.call('PATCH', `/api/bookings/${b.id}/notes`, { staffNotes: 'STAFF-ONLY slow payer' }, admin)
  for (const key of ['', 'wrong', other.key]) assert.deepEqual([(await say(b, 'Hello', key)).status, (await say(b, 'Hello', key)).body.code], [403, 'PRIVATE_LINK_NEEDED'])
  assert.equal((await app.call('POST', `/api/bookings/${b.id}/messages`, { body: 'Hello' })).status, 401)
  assert.equal((await app.call('POST', `/api/quote/${b.ref}/messages`, { body: 'Hello', author: 'STAFF', staffUserId: 'adm' }, { 'x-tracking-key': b.key })).status, 201)
  assert.equal((await thread(b)).at(-1)!.author, 'CLIENT', 'a client cannot sign as staff')
  assert.ok(!JSON.stringify(await track(b)).includes('STAFF-ONLY'))
  assert.ok(!JSON.stringify(await query('SELECT * FROM "BookingMessage"')).includes('STAFF-ONLY'))
  const limited = (await app.call('GET', `/api/quote/${b.ref}`)).body
  assert.deepEqual([limited.access, limited.messages], ['limited', undefined])
  assert.equal((await thread(other)).length, 1)
})

test('messages are cleaned, kept short and limited', async () => {
  const b = await bookingAt('QUOTED')
  for (const body of ['', '   \n ', '\u200B\u202E\u0000', undefined, 5, 'x'.repeat(2001)]) assert.ok((await say(b, body)).body.fields?.body, String(body).slice(0, 10))
  assert.equal((await say(b, '  Hi\u0000 \u202Ethere\r\n\r\n\r\n\r\n<b>bold</b> 👷🏾‍♂️ ')).status, 201)
  assert.equal((await thread(b)).at(-1)!.body, 'Hi there\n\n<b>bold</b> 👷🏾‍♂️', 'text is kept as typed and escaped where it is shown')
  // Nineteen more are fine, even all at once. The next one waits, from any address.
  const burst = await Promise.all(Array.from({ length: 24 }, (_, i) => say(b, `Message ${i}`, b.key, `10.9.0.${i}`)))
  assert.equal(burst.filter((r) => r.status === 201).length, 19)
  assert.deepEqual([...new Set(burst.filter((r) => r.status !== 201).map((r) => `${r.status} ${r.body.code}`))], ['429 RATE_LIMITED'])
  assert.equal((await act(b.id, 'messages', { body: 'We are on it.' })).status, 201, 'staff can always answer')
  const c = await bookingAt('QUOTED')
  const same = []
  for (let i = 0; i < 16; i++) same.push((await say(c, `Again ${i}`, c.key, '10.9.1.1')).status)
  assert.deepEqual([same.slice(0, 15).every((s) => s === 201), same[15]], [true, 429])
})

test('extra machine details from content/ are added to the catalog, and nothing changes without them', async () => {
  const { showcase } = await fixSettings()
  const id = await addUnit({ specs: { year: '2019', Engine: '74 hp' }, imageUrl: 'https://x.example/old.jpg' })
  const read = async () => (await app.call('GET', '/api/quote/fleet')).body.find((i: { id: string }) => i.id === id)
  const before = await read()
  assert.deepEqual([before.specs, before.imageUrl, before.attachments, before.specSheet], [{ year: '2019', Engine: '74 hp' }, 'https://x.example/old.jpg', null, null])
  showcase.machines[before.registrationOrAssetCode] = { photo: '/showcase/a.jpg', year: 2021, operatingWeight: '8,070 kg', attachments: 'Two buckets', specSheet: '/showcase/a.pdf' }
  try {
    const now = await read()
    assert.deepEqual([now.specs, now.imageUrl, now.attachments, now.specSheet], [{ year: '2021', Engine: '74 hp', 'Operating weight': '8,070 kg' }, '/showcase/a.jpg', 'Two buckets', '/showcase/a.pdf'])
  } finally {
    await fixSettings()
  }
})

test('a callback needs only a name, a number and a few words, and waits until staff deal with it', async () => {
  const ask = (over: Record<string, unknown> = {}, headers = {}) => app.call('POST', '/api/inquiries', { name: 'Achieng Otieno', phone: '0110 222 333', message: 'Digging a trench in Kisumu, not sure which machine', ...over }, headers)
  assert.equal((await ask()).status, 201)
  assert.equal((await ask({ name: 'Maria', phone: '+44 7911 123456' })).status, 201, 'a WhatsApp number from abroad is fine')
  for (const [over, field] of [[{ name: '' }, 'name'], [{ phone: '12345' }, 'phone'], [{ message: ' ' }, 'message']] as const) assert.ok((await ask(over)).body.fields[field], field)
  assert.equal((await ask({ name: 'Bot', website: 'https://spam.example' })).status, 201, 'bots are not told they were caught')

  assert.equal((await app.call('GET', '/api/inquiries')).status, 401)
  const open = await app.call('GET', '/api/inquiries', undefined, operations)
  assert.deepEqual([open.body.open, open.body.items.map((i: { name: string }) => i.name)], [2, ['Achieng Otieno', 'Maria']])
  assert.equal(open.body.items[0].phone, '+254110222333')
  const { flushNotifications } = await import('../src/lib/notifications')
  await flushNotifications()
  assert.equal((await query(`SELECT 1 FROM "AuditLog" WHERE metadata->>'event' = 'NEW_INQUIRY' AND metadata->>'channel' = 'email'`)).length, 2)

  const { id } = open.body.items[0]
  assert.equal((await app.call('PATCH', `/api/inquiries/${id}`, { handled: true }, operations)).status, 200)
  const handled = await app.call('GET', '/api/inquiries?view=handled', undefined, operations)
  assert.deepEqual([handled.body.open, handled.body.items[0].id, handled.body.items[0].handledBy.name], [1, id, 'Ops'])
  await app.call('PATCH', `/api/inquiries/${id}`, { handled: false }, operations)
  assert.equal((await app.call('GET', '/api/inquiries', undefined, operations)).body.open, 2)

  const sameVisitor = { 'x-forwarded-for': '41.90.7.7' }
  const statuses = []
  for (let i = 0; i < 6; i++) statuses.push((await ask({}, sameVisitor)).status)
  assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429])
})

test('the fleet list counts requests still waiting for each unit', async () => {
  const unit = await addUnit()
  const waiting = async () => (await app.call('GET', '/api/fleet', undefined, admin)).body.find((i: { id: string }) => i.id === unit).openRequests
  assert.equal(await waiting(), 0)
  const a = await submit(unit)
  await bookingAt('QUOTED', unit)
  assert.equal(await waiting(), 2)
  await act(a.id, 'reject', { reason: 'Outside our area' })
  assert.equal(await waiting(), 1)
})

test('audit entries cannot be changed or deleted', async () => {
  await assert.rejects(query(`UPDATE "AuditLog" SET action = 'X'`), /append-only/)
  await assert.rejects(query(`DELETE FROM "AuditLog"`), /append-only/)
})

test('health checks say what is wrong', async () => {
  assert.equal((await app.call('GET', '/health/ready')).status, 200)
  await query('ALTER TABLE "Booking" RENAME COLUMN "referenceCode" TO "gone"')
  try {
    const res = await app.call('GET', '/health/ready')
    assert.deepEqual([res.status, res.body.code], [503, 'SCHEMA_OUT_OF_DATE'])
  } finally {
    await query('ALTER TABLE "Booking" RENAME COLUMN "gone" TO "referenceCode"')
  }
})

test('expired payment hold sweep alerts staff once and keeps the booking APPROVED and machine locked', async () => {
  await sweep()
  const unit = await addUnit()
  const b = await bookingAt('APPROVED', unit)
  await query(`UPDATE "Booking" SET "holdExpiresAt" = now() - interval '2 hours' WHERE id = $1`, [b.id])
  const first = await sweep()
  assert.equal(first!.alerted, 1)
  assert.equal((await sweep())!.alerted, 0, 'alerts only once per hold')
  const now = await detail(b.id)
  assert.equal(now.status, 'APPROVED')
  assert.equal(now.items[0].itemStatus, 'RESERVED')
  assert.ok(now.holdExpiryAlertSentAt)
  assert.equal(await availability(unit), 'LEASED')
  assert.equal((await query(`SELECT 1 FROM "AuditLog" WHERE "bookingId" = $1 AND action = 'HOLD_EXPIRED_ALERTED'`, [b.id])).length, 1)
  assert.ok((await events(b.id)).includes('HOLD_EXPIRED:email'))
})

test('insurance and NTSA compliance: hard blocks at handover/swap, soft warnings at approval, and 14-day alerts reset on update', async () => {
  const { nairobiDay, addDays } = await import('../src/lib/dates')
  const day = (offset: number) => nairobiDay(addDays(new Date(), offset))

  // Valid papers beyond lease end -> no approval warnings
  const validUnit = await addUnit({ insuranceExpiry: day(400), inspectionExpiry: day(400) })
  const validBooking = await submit(validUnit)
  await quote(validBooking.id)
  const cleanApprove = await approve(validBooking.id)
  assert.deepEqual(cleanApprove.body.warnings, [])

  // Soon-expiring papers -> approval returns warnings, handover still allowed
  const expiringUnit = await addUnit({ insuranceExpiry: day(10), inspectionExpiry: day(400) })
  const expiringBooking = await submit(expiringUnit)
  await quote(expiringBooking.id)
  const warnApprove = await approve(expiringBooking.id)
  assert.equal(warnApprove.status, 200)
  assert.ok(warnApprove.body.warnings.some((w: string) => /Insurance expires/.test(w)))

  // Expired papers -> approval warns, handover hard-blocked until updated
  const lapsedUnit = await addUnit({ insuranceExpiry: day(-5), inspectionExpiry: day(-2) })
  const lapsedBooking = await submit(lapsedUnit)
  await quote(lapsedBooking.id)
  const lapsedApprove = await approve(lapsedBooking.id)
  assert.equal(lapsedApprove.status, 200)
  assert.equal(lapsedApprove.body.warnings.length, 2)
  await act(lapsedBooking.id, 'payments', bank(760_000))
  const blocked = await onItem(lapsedBooking.id, 'handover', handover)
  assert.deepEqual([blocked.status, blocked.body.code], [400, 'COMPLIANCE_EXPIRED'])
  assert.match(blocked.body.error, /insurance \(expired/)
  assert.match(blocked.body.error, /NTSA inspection \(expired/)

  // Renew papers -> handover succeeds
  await app.call('PATCH', `/api/fleet/${lapsedUnit}`, { insuranceExpiry: day(180), inspectionExpiry: day(180) }, admin)
  assert.equal((await onItem(lapsedBooking.id, 'handover', handover)).status, 200)

  // Breakdown swap rejects replacement unit with lapsed papers, leaving breakdown open
  const lapsedSpare = await addUnit({ insuranceExpiry: day(-1), inspectionExpiry: day(90), currentMeterReading: 3400 })
  await onItem(lapsedBooking.id, 'breakdown', fault())
  const swapBlocked = await onItem(lapsedBooking.id, 'breakdown/replace', replacement(lapsedSpare))
  assert.deepEqual([swapBlocked.status, swapBlocked.body.code], [400, 'COMPLIANCE_EXPIRED'])
  assert.match(swapBlocked.body.error, /insurance \(expired/)
  assert.equal((await detail(lapsedBooking.id)).items[0].breakdowns[0].resolvedAt, null)

  // 14-day proactive sweep alerts once, skips blacklisted units, and resets only when date changes
  await query(`UPDATE "FleetItem" SET "insuranceExpiryAlertSentAt" = now(), "ntsaExpiryAlertSentAt" = now()`)
  const alertUnit = await addUnit({ insuranceExpiry: day(10), inspectionExpiry: day(10) })
  const hiddenUnit = await addUnit({ insuranceExpiry: day(5), inspectionExpiry: day(5) })
  await app.call('POST', `/api/fleet/${hiddenUnit}/blacklist`, { reason: 'In workshop' }, admin)
  const firstSweep = await sweep()
  assert.equal(firstSweep!.alerted, 2, 'insurance + NTSA for active unit only')
  assert.equal((await sweep())!.alerted, 0)
  assert.equal((await query(`SELECT 1 FROM "AuditLog" WHERE "fleetItemId" = $1 AND action IN ('INSURANCE_EXPIRY_ALERTED', 'NTSA_EXPIRY_ALERTED')`, [alertUnit])).length, 2)
  assert.equal((await query(`SELECT 1 FROM "AuditLog" WHERE "fleetItemId" = $1 AND action IN ('INSURANCE_EXPIRY_ALERTED', 'NTSA_EXPIRY_ALERTED')`, [hiddenUnit])).length, 0)

  // Unrelated PATCH does not reset alert timestamps
  await app.call('PATCH', `/api/fleet/${alertUnit}`, { name: 'Renamed Loader' }, admin)
  let [flags] = await query<{ ins: Date | null; ntsa: Date | null }>('SELECT "insuranceExpiryAlertSentAt" AS ins, "ntsaExpiryAlertSentAt" AS ntsa FROM "FleetItem" WHERE id = $1', [alertUnit])
  assert.ok(flags.ins && flags.ntsa)

  // Updating insurance expiry resets only insuranceExpiryAlertSentAt
  await app.call('PATCH', `/api/fleet/${alertUnit}`, { insuranceExpiry: day(12) }, admin)
  ;[flags] = await query<{ ins: Date | null; ntsa: Date | null }>('SELECT "insuranceExpiryAlertSentAt" AS ins, "ntsaExpiryAlertSentAt" AS ntsa FROM "FleetItem" WHERE id = $1', [alertUnit])
  assert.equal(flags.ins, null)
  assert.ok(flags.ntsa)
  assert.equal((await sweep())!.alerted, 1, 'alerts again for the renewed insurance window')
})

test('FleetOutage tracks manual blacklist, maintenance return, and breakdown swap, closing on clear', async () => {
  const outagesOf = (fleetItemId: string) => query<{ source: string; reason: string; endedAt: Date | null; createdById: string | null; resolvedById: string | null; bookingId: string | null; breakdownLogId: string | null }>(
    `SELECT source, reason, "endedAt", "createdById", "resolvedById", "bookingId", "breakdownLogId" FROM "FleetOutage" WHERE "fleetItemId" = $1 ORDER BY "startedAt"`,
    [fleetItemId],
  )

  // 1. Manual blacklist + duplicate guard + clear + re-blacklist keeps history
  const manual = await addUnit()
  assert.equal((await app.call('POST', `/api/fleet/${manual}/blacklist`, { reason: 'Annual service' }, admin)).status, 200)
  assert.equal((await app.call('POST', `/api/fleet/${manual}/blacklist`, { reason: 'Again' }, admin)).body.code, 'ALREADY_BLACKLISTED')
  await assert.rejects(
    query(`INSERT INTO "FleetOutage" (id, "fleetItemId", reason, source) VALUES ('dup-outage', $1, 'Direct dup', 'MANUAL_BLACKLIST')`, [manual]),
    /FleetOutage_one_open_per_fleet_item/,
  )
  let rows = await outagesOf(manual)
  assert.equal(rows.length, 1)
  assert.deepEqual([rows[0].source, rows[0].reason, rows[0].endedAt, rows[0].createdById, rows[0].resolvedById], ['MANUAL_BLACKLIST', 'Annual service', null, 'adm', null])

  assert.equal((await app.call('POST', `/api/fleet/${manual}/clear`, {}, admin)).status, 200)
  rows = await outagesOf(manual)
  assert.ok(rows[0].endedAt)
  assert.equal(rows[0].resolvedById, 'adm')

  // 2. Return with MAINTENANCE outcome opens RETURN_MAINTENANCE linked to bookingId
  const retUnit = await addUnit()
  const retBooking = await bookingAt('ACTIVE', retUnit)
  assert.equal((await onItem(retBooking.id, 'return', { ...back, outcome: 'MAINTENANCE', blacklistReason: 'Track tensioner worn' })).status, 200)
  rows = await outagesOf(retUnit)
  assert.deepEqual([rows[0].source, rows[0].reason, rows[0].bookingId, rows[0].endedAt], ['RETURN_MAINTENANCE', 'Track tensioner worn', retBooking.id, null])
  assert.equal((await app.call('POST', `/api/fleet/${retUnit}/clear`, {}, admin)).status, 200)
  assert.ok((await outagesOf(retUnit))[0].endedAt)

  // 3. Breakdown swap opens BREAKDOWN_SWAP linked to bookingId and breakdownLogId
  const [swapOld, swapNew] = [await addUnit(), await addUnit({ currentMeterReading: 3400 })]
  const swapBooking = await bookingAt('ACTIVE', swapOld)
  await onItem(swapBooking.id, 'breakdown', fault({ notes: 'Injector failure' }))
  const replaced = await onItem(swapBooking.id, 'breakdown/replace', replacement(swapNew))
  assert.equal(replaced.status, 200)
  const breakdownId = replaced.body.items[0].breakdowns[0].id as string
  rows = await outagesOf(swapOld)
  assert.deepEqual([rows[0].source, rows[0].reason, rows[0].bookingId, rows[0].breakdownLogId, rows[0].endedAt], ['BREAKDOWN_SWAP', 'Injector failure', swapBooking.id, breakdownId, null])
  assert.equal((await app.call('POST', `/api/fleet/${swapOld}/clear`, {}, admin)).status, 200)
  assert.ok((await outagesOf(swapOld))[0].endedAt)
})

test('stale compliance expiry claim fails when expiry date was renewed after findMany', async () => {
  const { nairobiDay, addDays } = await import('../src/lib/dates')
  const { claimComplianceAlert } = await import('../src/lib/lease-expiry')
  const { prisma } = await import('../src/lib/prisma')
  const day = (offset: number) => nairobiDay(addDays(new Date(), offset))
  const unitId = await addUnit({ insuranceExpiry: day(5) })
  const before = await prisma.fleetItem.findUniqueOrThrow({ where: { id: unitId }, select: { insuranceExpiry: true } })
  const staleExpiry = before.insuranceExpiry!

  // Renew insurance after the sweep read the stale date
  const renew = await app.call('PATCH', `/api/fleet/${unitId}`, { insuranceExpiry: day(180) }, admin)
  assert.equal(renew.status, 200)
  const after = await prisma.fleetItem.findUniqueOrThrow({ where: { id: unitId }, select: { insuranceExpiry: true, insuranceExpiryAlertSentAt: true } })

  // Stale claim must be rejected and leave insuranceExpiryAlertSentAt null
  assert.equal(await claimComplianceAlert(unitId, 'insuranceExpiry', 'insuranceExpiryAlertSentAt', staleExpiry, new Date()), false)
  const stillNull = await prisma.fleetItem.findUniqueOrThrow({ where: { id: unitId }, select: { insuranceExpiryAlertSentAt: true } })
  assert.equal(stillNull.insuranceExpiryAlertSentAt, null)

  // Claim with current expiry succeeds
  assert.equal(await claimComplianceAlert(unitId, 'insuranceExpiry', 'insuranceExpiryAlertSentAt', after.insuranceExpiry!, new Date()), true)
})

test('Payment.paidAt defaults to now, stores past dates, and rejects future Nairobi dates', async () => {
  const { nairobiDay, addDays, parseNairobiDay } = await import('../src/lib/dates')
  const pastDay = nairobiDay(addDays(new Date(), -5))
  const tomorrow = nairobiDay(addDays(new Date(), 1))

  const b = await bookingAt('APPROVED')
  // Reject future Nairobi date
  const bad = await act(b.id, 'payments', { ...bank(100_000), paidAt: tomorrow }, finance)
  assert.equal(bad.status, 400)
  assert.ok(bad.body.fields?.paidAt)

  // Past date persists on Payment.paidAt
  const past = await act(b.id, 'payments', { ...bank(300_000), paidAt: pastDay }, finance)
  assert.equal(past.status, 200)
  // Default (omitted) paidAt sets roughly now
  const nowPay = await act(b.id, 'payments', bank(460_000), finance)
  assert.equal(nowPay.status, 200)

  const info = await detail(b.id)
  assert.equal(nairobiDay(new Date(info.payments[0].paidAt)), pastDay)
  assert.ok(new Date(info.payments[0].paidAt).getTime() === parseNairobiDay(pastDay)!.getTime())
  assert.equal(nairobiDay(new Date(info.payments[1].paidAt)), nairobiDay())
})

test('refunds enforce role gate, unique normalized ref, net-cash cap, audit, system message, and billing updates', async () => {
  const { nairobiDay, addDays } = await import('../src/lib/dates')
  const b = await bookingAt('ACTIVE')
  // Pay month 2 as well so gross paid = 760,000 + 720,000 = 1,480,000
  assert.equal((await act(b.id, 'payments', bank(720_000), finance)).status, 200)
  const before = await detail(b.id)
  assert.equal(before.items[0].paidMonths, 2)

  // Role gate: OPERATIONS rejected
  const denied = await act(b.id, 'refunds', { method: 'BANK_EFT_RTGS', reference: 'REF001', amountKes: 100_000, reason: 'Ops attempt' }, operations)
  assert.equal(denied.status, 403)

  // Future refundedAt rejected
  const future = await act(b.id, 'refunds', { method: 'BANK_EFT_RTGS', reference: 'REF001', amountKes: 100_000, refundedAt: nairobiDay(addDays(new Date(), 1)), reason: 'Future date' }, finance)
  assert.equal(future.status, 400)
  assert.ok(future.body.fields?.refundedAt)

  // Cannot refund more than net paid (1,480,000)
  const tooMuch = await act(b.id, 'refunds', { method: 'BANK_EFT_RTGS', reference: 'REF001', amountKes: 1_480_001, reason: 'Too much' }, finance)
  assert.deepEqual([tooMuch.status, tooMuch.body.code], [400, 'REFUND_EXCEEDS_PAID'])

  // Partial refund by FINANCE succeeds, normalizes ref, persists eTIMS credit note ref
  const first = await act(b.id, 'refunds', { method: 'BANK_EFT_RTGS', reference: ' ref 001 ', amountKes: 200_000, reason: 'Partial credit payout', etimsCreditNoteRef: 'CN-2026-001' }, finance)
  assert.equal(first.status, 201)

  // Duplicate normalized ref rejected with 409
  const dup = await act(b.id, 'refunds', { method: 'BANK_EFT_RTGS', reference: 'REF001', amountKes: 50_000, reason: 'Dup ref' }, admin)
  assert.deepEqual([dup.status, dup.body.code], [409, 'DUPLICATE_REFUND'])

  // Second refund cannot exceed remaining net held (1,280,000)
  const tooMuchAfter = await act(b.id, 'refunds', { method: 'BANK_EFT_RTGS', reference: 'REF002', amountKes: 1_280_001, reason: 'Exceeds net' }, admin)
  assert.deepEqual([tooMuchAfter.status, tooMuchAfter.body.code], [400, 'REFUND_EXCEEDS_PAID'])

  // Verify billing, audit log, and system message updated
  const after = await detail(b.id)
  assert.equal(after.amountPaid, 1_480_000)
  assert.equal(after.totalRefunded, 200_000)
  assert.equal(after.netPaid, 1_280_000)
  assert.equal(after.refunds[0].mpesaOrBankRef, 'REF001')
  assert.equal(after.refunds[0].etimsCreditNoteRef, 'CN-2026-001')
  assert.equal(after.items[0].paidMonths, 1, 'refund drops covered months from 2 back to 1')
  assert.equal(after.nextPayment.amountKes, 200_000, 'next payment reflects remaining net paid')
  const [audit] = await query<{ action: string; metadata: Record<string, unknown> }>(
    `SELECT action, metadata FROM "AuditLog" WHERE "bookingId" = $1 AND action = 'REFUND_RECORDED'`,
    [b.id],
  )
  assert.ok(audit)
  assert.deepEqual([audit.metadata.reference, audit.metadata.amountKes, audit.metadata.etimsCreditNoteRef], ['REF001', 200_000, 'CN-2026-001'])
  assert.ok(after.messages.some((m: { author: string; body: string }) => m.author === 'SYSTEM' && /REF001/.test(m.body)))

  // Refund works on a CANCELLED booking with prior payments
  const cancelled = await bookingAt('APPROVED')
  assert.equal((await act(cancelled.id, 'payments', bank(200_000), finance)).status, 200)
  assert.equal((await act(cancelled.id, 'cancel', { reason: 'Client withdrew' }, admin)).status, 200)
  const cancelRefund = await act(cancelled.id, 'refunds', { method: 'BANK_EFT_RTGS', reference: 'REF-CANCEL-1', amountKes: 200_000, reason: 'Cancelled booking refund' }, finance)
  assert.equal(cancelRefund.status, 201)
  assert.equal((await detail(cancelled.id)).netPaid, 0)
})

test('eTIMS invoice ref PATCH and breakdown credit note ref persist with audit log', async () => {
  const b = await bookingAt('ACTIVE')
  await backdate(b.id, 10)

  // Role gate: OPERATIONS cannot update booking eTIMS invoice ref
  assert.equal((await app.call('PATCH', `/api/bookings/${b.id}/etims`, { etimsInvoiceRef: 'INV-1' }, operations)).status, 403)

  // FINANCE sets, ADMIN updates, and FINANCE clears
  const set = await app.call('PATCH', `/api/bookings/${b.id}/etims`, { etimsInvoiceRef: '  INV-2026-001  ' }, finance)
  assert.equal(set.status, 200)
  assert.equal(set.body.etimsInvoiceRef, 'INV-2026-001')

  const updated = await app.call('PATCH', `/api/bookings/${b.id}/etims`, { etimsInvoiceRef: 'INV-2026-002' }, admin)
  assert.equal(updated.status, 200)
  assert.equal(updated.body.etimsInvoiceRef, 'INV-2026-002')

  const cleared = await app.call('PATCH', `/api/bookings/${b.id}/etims`, { etimsInvoiceRef: '' }, finance)
  assert.equal(cleared.status, 200)
  assert.equal(cleared.body.etimsInvoiceRef, null)

  const logs = await query<{ metadata: Record<string, unknown> }>(
    `SELECT metadata FROM "AuditLog" WHERE "bookingId" = $1 AND action = 'ETIMS_REF_UPDATED' ORDER BY "createdAt"`,
    [b.id],
  )
  assert.equal(logs.length, 3)
  assert.deepEqual(logs.map((l) => [l.metadata.from, l.metadata.to]), [[null, 'INV-2026-001'], ['INV-2026-001', 'INV-2026-002'], ['INV-2026-002', null]])

  // Breakdown resolution with INVOICE_CREDIT persists etimsCreditNoteRef
  await onItem(b.id, 'breakdown', fault({ reportedOn: dayOf(new Date(Date.now() - 3 * DAY).toISOString()) }))
  const resolved = await onItem(b.id, 'breakdown/resolve', fixed({ compensation: 'INVOICE_CREDIT', etimsCreditNoteRef: 'CN-BRK-01' }))
  assert.equal(resolved.status, 200)
  assert.equal(resolved.body.items[0].breakdowns[0].etimsCreditNoteRef, 'CN-BRK-01')
})

test('phase 2b holdover billing: on-time return, required choice, CHARGE default/override, COMPLETED settlement, and WAIVE', async () => {
  // 1. On-time return succeeds without holdoverAction
  const onTime = await bookingAt('ACTIVE')
  const onTimeRes = await onItem(onTime.id, 'return', back)
  assert.equal(onTimeRes.status, 200)
  assert.deepEqual(
    [onTimeRes.body.status, onTimeRes.body.items[0].holdoverDays, onTimeRes.body.items[0].holdoverFeeKes, onTimeRes.body.items[0].holdoverWaiveReason],
    ['COMPLETED', 0, 0, null],
  )

  // 2. Overdue return with CHARGE (default fee) on a VAT-enabled booking
  const chargedDefault = await submit(await addUnit())
  await quote(chargedDefault.id, 40_000, { applyVat: true })
  await approve(chargedDefault.id)
  await act(chargedDefault.id, 'payments', bank(881_600))
  await onItem(chargedDefault.id, 'handover', handover)
  // Pay the remaining balance before return so only holdover remains unpaid after return
  const fullBefore = (await detail(chargedDefault.id)).totalQuoteAmount as number // 2,552,000
  await act(chargedDefault.id, 'payments', bank(fullBefore - 881_600))
  await query(`UPDATE "BookingItem" SET "endDate" = now() - interval '3 days' WHERE "bookingId" = $1`, [chargedDefault.id])

  // Missing holdoverAction rejected with 400
  const missing = await onItem(chargedDefault.id, 'return', back)
  assert.deepEqual([missing.status, missing.body.code], [400, 'HOLDOVER_REQUIRED'])

  // CHARGE with invalid override (0) rejected with 400
  const zeroFee = await onItem(chargedDefault.id, 'return', { ...back, holdoverAction: 'CHARGE', holdoverFeeKes: 0 })
  assert.equal(zeroFee.status, 400)
  assert.ok(zeroFee.body.fields?.holdoverFeeKes)

  // Check booking detail exposes overdueDays and suggestedHoldoverFeeKes
  const preDetail = await detail(chargedDefault.id)
  assert.deepEqual([preDetail.items[0].overdueDays, preDetail.items[0].suggestedHoldoverFeeKes], [3, 72_000])

  const chargedRes = await onItem(chargedDefault.id, 'return', { ...back, holdoverAction: 'CHARGE' })
  assert.equal(chargedRes.status, 200)
  // 2,200,000 + 72,000 = 2,272,000 net; VAT 16% = 363,520; total = 2,635,520
  const expectedTotal = Math.round((2_200_000 + 72_000) * 1.16)
  assert.deepEqual(
    [chargedRes.body.status, chargedRes.body.items[0].holdoverDays, chargedRes.body.items[0].holdoverFeeKes, chargedRes.body.totalQuoteAmount, chargedRes.body.vatAmount],
    ['COMPLETED', 3, 72_000, expectedTotal, Math.round((2_200_000 + 72_000) * 0.16)],
  )
  const afterCharge = await detail(chargedDefault.id)
  assert.equal(afterCharge.adjustments.holdoverFees, 72_000)
  assert.equal(afterCharge.nextPayment.amountKes, expectedTotal - fullBefore)
  assert.ok(afterCharge.messages.some((m: { author: string; body: string }) => m.author === 'SYSTEM' && /72,000/.test(m.body) && /3 days overdue/.test(m.body)))
  const [chargeLog] = await query<{ metadata: Record<string, unknown> }>(
    `SELECT metadata FROM "AuditLog" WHERE "bookingId" = $1 AND action = 'HOLDOVER_CHARGED'`,
    [chargedDefault.id],
  )
  assert.deepEqual([chargeLog.metadata.holdoverDays, chargeLog.metadata.holdoverFeeKes, chargeLog.metadata.suggestedFeeKes, chargeLog.metadata.total], [3, 72_000, 72_000, expectedTotal])

  // OPERATIONS cannot record settling payment on COMPLETED booking; FINANCE can
  assert.equal((await act(chargedDefault.id, 'payments', bank(expectedTotal - fullBefore), operations)).status, 403)
  assert.equal((await act(chargedDefault.id, 'payments', bank(expectedTotal - fullBefore), finance)).status, 200)
  const settled = await detail(chargedDefault.id)
  assert.equal(settled.totalQuoteAmount - settled.netPaid, 0)
  assert.equal(settled.nextPayment, null)

  // 3. Overdue return with CHARGE (custom override) and ADMIN settlement on COMPLETED booking
  const chargedCustom = await bookingAt('ACTIVE')
  const customBefore = (await detail(chargedCustom.id)).totalQuoteAmount as number
  await query(`UPDATE "BookingItem" SET "endDate" = now() - interval '2 days' WHERE "bookingId" = $1`, [chargedCustom.id])
  const customRes = await onItem(chargedCustom.id, 'return', { ...back, holdoverAction: 'CHARGE', holdoverFeeKes: 50_000 })
  assert.equal(customRes.status, 200)
  assert.deepEqual([customRes.body.status, customRes.body.items[0].holdoverDays, customRes.body.items[0].holdoverFeeKes, customRes.body.totalQuoteAmount], ['COMPLETED', 2, 50_000, customBefore + 50_000])
  assert.equal((await act(chargedCustom.id, 'payments', bank(50_000), admin)).status, 200)

  // Payment on CANCELLED booking is still rejected cleanly with 409
  const cancelled = await bookingAt('APPROVED')
  await act(cancelled.id, 'cancel', { reason: 'Client cancelled' }, admin)
  assert.deepEqual([(await act(cancelled.id, 'payments', bank(10_000), finance)).status, (await act(cancelled.id, 'payments', bank(10_000), finance)).body.code], [409, 'INVALID_TRANSITION'])

  // 4. Overdue return with WAIVE rejects blank reason, succeeds with trimmed reason, keeps total unchanged, logs HOLDOVER_WAIVED
  const waived = await bookingAt('ACTIVE')
  const waivedBefore = (await detail(waived.id)).totalQuoteAmount as number
  await query(`UPDATE "BookingItem" SET "endDate" = now() - interval '4 days' WHERE "bookingId" = $1`, [waived.id])
  const blankWaive = await onItem(waived.id, 'return', { ...back, holdoverAction: 'WAIVE', holdoverWaiveReason: '   ' })
  assert.equal(blankWaive.status, 400)
  assert.ok(blankWaive.body.fields?.holdoverWaiveReason)

  const waivedRes = await onItem(waived.id, 'return', { ...back, holdoverAction: 'WAIVE', holdoverWaiveReason: '  Approved delay  ' })
  assert.equal(waivedRes.status, 200)
  assert.deepEqual(
    [waivedRes.body.status, waivedRes.body.items[0].holdoverDays, waivedRes.body.items[0].holdoverFeeKes, waivedRes.body.items[0].holdoverWaiveReason, waivedRes.body.totalQuoteAmount],
    ['COMPLETED', 4, 0, 'Approved delay', waivedBefore],
  )
  const afterWaive = await detail(waived.id)
  assert.ok(afterWaive.messages.some((m: { author: string; body: string }) => m.author === 'SYSTEM' && /waived/.test(m.body)))
  const [waiveLog] = await query<{ metadata: Record<string, unknown> }>(
    `SELECT metadata FROM "AuditLog" WHERE "bookingId" = $1 AND action = 'HOLDOVER_WAIVED'`,
    [waived.id],
  )
  assert.deepEqual([waiveLog.metadata.holdoverDays, waiveLog.metadata.reason], [4, 'Approved delay'])
})

test('phase 3 daily short-term hire lifecycle: monthly cap, 100% upfront, expiry worker rules, extension, and daily-rate holdover', async () => {
  const { runLeaseExpirySweep } = await import('../src/lib/lease-expiry')
  const { inclusiveDays, nairobiDay } = await import('../src/lib/dates')

  // 1. Add a unit with a daily rate and a monthly-only unit
  const dailyUnit = await addUnit({ monthlyRateKes: 720_000, dailyRateKes: 40_000 })
  const monthlyOnly = await addUnit({ monthlyRateKes: 500_000, dailyRateKes: null })

  const catalog = (await app.call('GET', '/api/quote/fleet')).body as { id: string; dailyRateKes: number | null }[]
  assert.equal(catalog.find((u) => u.id === dailyUnit)?.dailyRateKes, 40_000)
  assert.equal(catalog.find((u) => u.id === monthlyOnly)?.dailyRateKes, null)

  // 2. Reject DAYS on a monthly-only unit, endDate < startDate, and duration > maxHireDays
  const start = soon(5)
  const end20 = soon(24) // 20 inclusive days (5..24)
  const rejectedMonthlyOnly = await app.call('POST', '/api/quote', request([{ fleetItemId: monthlyOnly, leaseUnit: 'DAYS', startDate: start, endDate: soon(7) }]))
  assert.deepEqual([rejectedMonthlyOnly.status, rejectedMonthlyOnly.body.code], [400, 'DAILY_RATE_UNAVAILABLE'])

  const rejectedRange = await app.call('POST', '/api/quote', request([{ fleetItemId: dailyUnit, leaseUnit: 'DAYS', startDate: soon(10), endDate: soon(8) }]))
  assert.equal(rejectedRange.status, 400)
  assert.ok(rejectedRange.body.fields['items.0.endDate'])

  const rejectedTooLong = await app.call('POST', '/api/quote', request([{ fleetItemId: dailyUnit, leaseUnit: 'DAYS', startDate: soon(5), endDate: soon(35) }]))
  assert.equal(rejectedTooLong.status, 400)
  assert.ok(rejectedTooLong.body.fields['items.0.endDate'])

  // 3. Submit 20-day hire (20 * 40,000 = 800,000 -> capped at 720,000 monthly rate)
  const b = await submit([{ fleetItemId: dailyUnit, leaseUnit: 'DAYS', startDate: start, endDate: end20 }])
  const requested = (await app.call('GET', `/api/bookings/${b.id}`, undefined, admin)).body
  assert.deepEqual(
    [requested.items[0].leaseUnit, requested.items[0].duration, requested.items[0].durationMonths, requested.items[0].dailyRateSnapshot, requested.items[0].monthlyCapApplied],
    ['DAYS', 20, 0, 40_000, true],
  )

  // 4. Staff quotes with adjusted dailyRate (45,000 -> raw 900,000 still capped at 720,000) + mobilization 30,000 + VAT
  const quotedRes = await act(b.id, 'quote', {
    items: [{ id: requested.items[0].id, dailyRate: 45_000, mobilizationFee: 30_000 }],
    applyVat: true,
  })
  assert.equal(quotedRes.status, 200)
  // Effective hire = 720,000 (capped), mob = 30,000, net = 750,000, VAT 16% = 120,000, total = 870,000
  const expectedTotal = Math.round(750_000 * 1.16)
  assert.equal(quotedRes.body.totalQuoteAmount, expectedTotal)

  // Revising only the monthly cap (720,000 -> 700,000 -> back to 720,000) records the monthly cap diff in revision changes
  const capReduced = await act(b.id, 'quote', {
    items: [{ id: requested.items[0].id, dailyRate: 45_000, monthlyRate: 700_000, mobilizationFee: 30_000 }],
    applyVat: true,
  })
  assert.equal(capReduced.status, 200)
  const capChanges = capReduced.body.revisions.at(-1).changes as string[]
  assert.ok(capChanges.some((c: string) => c === 'Monthly cap: KES 700,000, was KES 720,000.'), `expected monthly cap change in ${JSON.stringify(capChanges)}`)
  assert.equal((await act(b.id, 'quote', {
    items: [{ id: requested.items[0].id, dailyRate: 45_000, monthlyRate: 720_000, mobilizationFee: 30_000 }],
    applyVat: true,
  })).status, 200)

  // Public tracking exposes monthlyCapApplied and 100% upfrontDue
  const tracked = (await app.call('GET', `/api/quote/${b.ref}`, undefined, { 'x-tracking-key': b.key })).body
  assert.deepEqual(
    [tracked.machines[0].leaseUnit, tracked.machines[0].duration, tracked.machines[0].dailyRate, tracked.machines[0].monthlyCapApplied, tracked.quote.monthlyCapApplied, tracked.quote.upfrontDue],
    ['DAYS', 20, 45_000, true, true, expectedTotal],
  )

  // 5. Approve -> partial payment stays APPROVED; remaining payment covering 100% upfront moves to PAID
  assert.equal((await approve(b.id)).status, 200)
  const partial = await act(b.id, 'payments', bank(500_000))
  assert.deepEqual([partial.status, partial.body.booking.status, partial.body.outcome], [200, 'APPROVED', 'PARTIAL'])
  const full = await act(b.id, 'payments', bank(expectedTotal - 500_000))
  assert.deepEqual([full.status, full.body.booking.status, full.body.outcome], [200, 'PAID', 'PAID'])

  // 6. Handover -> ACTIVE, inclusive endDate = D + 19, paidThroughDate = endDate
  const active = await onItem(b.id, 'handover', handover)
  assert.equal(active.status, 200)
  const handedItem = active.body.items[0]
  assert.equal(inclusiveDays(new Date(handedItem.activatedAt), new Date(handedItem.endDate)), 20)
  assert.equal(handedItem.paidThroughDate, handedItem.endDate)

  // 7. Extend DAYS item by 5 days (20 -> 25 days, still capped at monthly rate -> total unchanged; reject cross-unit months and > 29 days)
  const crossUnitDays = await onItem(b.id, 'extend', { months: 1, endDate: handedItem.endDate })
  assert.equal(crossUnitDays.status, 400)
  const afterCrossUnitDays = (await app.call('GET', `/api/bookings/${b.id}`, undefined, admin)).body
  assert.deepEqual([afterCrossUnitDays.items[0].duration, afterCrossUnitDays.items[0].endDate, afterCrossUnitDays.totalQuoteAmount], [20, handedItem.endDate, expectedTotal])

  const tooFar = await onItem(b.id, 'extend', { days: 10, endDate: handedItem.endDate })
  assert.deepEqual([tooFar.status, tooFar.body.code], [400, 'MAX_DAYS_EXCEEDED'])
  const extended = await onItem(b.id, 'extend', { days: 5, endDate: handedItem.endDate })
  assert.equal(extended.status, 200)
  assert.equal(extended.body.items[0].duration, 25)
  assert.equal(inclusiveDays(new Date(extended.body.items[0].activatedAt), new Date(extended.body.items[0].endDate)), 25)

  // Also verify extending a MONTHS item with days is rejected before any mutation
  const monthlyBooking = await submit([{ fleetItemId: monthlyOnly, startDate: start, durationMonths: 2 }])
  assert.equal((await quote(monthlyBooking.id, 10_000)).status, 200)
  assert.equal((await approve(monthlyBooking.id)).status, 200)
  assert.equal((await act(monthlyBooking.id, 'payments', bank(510_000))).body.booking.status, 'PAID')
  const monthlyActive = await onItem(monthlyBooking.id, 'handover', handover)
  assert.equal(monthlyActive.status, 200)
  const monthlyBefore = monthlyActive.body.items[0]
  const crossUnitMonths = await onItem(monthlyBooking.id, 'extend', { days: 3, endDate: monthlyBefore.endDate })
  assert.equal(crossUnitMonths.status, 400)
  const monthlyAfter = (await app.call('GET', `/api/bookings/${monthlyBooking.id}`, undefined, admin)).body
  assert.deepEqual(
    [monthlyAfter.items[0].duration, monthlyAfter.items[0].durationMonths, monthlyAfter.items[0].endDate, monthlyAfter.totalQuoteAmount],
    [2, 2, monthlyBefore.endDate, monthlyActive.body.totalQuoteAmount],
  )

  // 8. Expiry worker skips PAYMENT_REMINDER and PAYMENT_LATE for DAYS items, sends EXPIRY_REMINDER for >1-day hires, and alerts LEASE_OVERDUE
  // Move paidThroughDate into past to prove PAYMENT_REMINDER / PAYMENT_LATE never fire for DAYS items
  await query(`UPDATE "BookingItem" SET "paidThroughDate" = now() - interval '2 days', "endDate" = now() + interval '3 days' WHERE "bookingId" = $1`, [b.id])
  await runLeaseExpirySweep()
  const afterSoon = await events(b.id)
  assert.ok(afterSoon.some((e) => e.startsWith('EXPIRY_REMINDER:')), `expected EXPIRY_REMINDER in ${afterSoon}`)
  assert.ok(!afterSoon.some((e) => e.startsWith('PAYMENT_REMINDER:') || e.startsWith('PAYMENT_LATE:')), `unexpected payment alert in ${afterSoon}`)

  // Also test 1-day hire skips EXPIRY_REMINDER
  const oneDayUnit = await addUnit({ monthlyRateKes: 400_000, dailyRateKes: 25_000 })
  const oneDay = await submit([{ fleetItemId: oneDayUnit, leaseUnit: 'DAYS', startDate: start, endDate: start }])
  assert.equal((await quote(oneDay.id, 10_000)).status, 200)
  assert.equal((await approve(oneDay.id)).status, 200)
  assert.equal((await act(oneDay.id, 'payments', bank(35_000))).body.booking.status, 'PAID')
  const oneDayActive = await onItem(oneDay.id, 'handover', handover)
  assert.equal(nairobiDay(new Date(oneDayActive.body.items[0].activatedAt)), nairobiDay(new Date(oneDayActive.body.items[0].endDate)))
  await runLeaseExpirySweep()
  const oneDayEvents = await events(oneDay.id)
  assert.ok(!oneDayEvents.some((e) => e.startsWith('EXPIRY_REMINDER:')), `1-day hire must skip EXPIRY_REMINDER: ${oneDayEvents}`)

  // 9. Move endDate into past (2 days overdue) -> sweep marks OVERDUE, and return suggests & charges holdover using dailyRateSnapshot (45,000 * 2 = 90,000)
  await query(`UPDATE "BookingItem" SET "endDate" = now() - interval '2 days' WHERE "bookingId" = $1`, [b.id])
  await runLeaseExpirySweep()
  const overdueDetail = (await app.call('GET', `/api/bookings/${b.id}`, undefined, admin)).body
  assert.equal(overdueDetail.status, 'OVERDUE')
  assert.deepEqual([overdueDetail.items[0].overdueDays, overdueDetail.items[0].suggestedHoldoverFeeKes], [2, 90_000])
  assert.ok((await events(b.id)).some((e) => e.startsWith('LEASE_OVERDUE:')))

  const returned = await onItem(b.id, 'return', { ...back, holdoverAction: 'CHARGE' })
  assert.equal(returned.status, 200)
  const finalExpected = Math.round((750_000 + 90_000) * 1.16)
  assert.deepEqual(
    [returned.body.status, returned.body.items[0].holdoverDays, returned.body.items[0].holdoverFeeKes, returned.body.totalQuoteAmount],
    ['COMPLETED', 2, 90_000, finalExpected],
  )
})
