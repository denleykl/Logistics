import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { migrate, query, resetDatabase, startApp } from './harness'

type App = Awaited<ReturnType<typeof startApp>>
let app: App
let admin: Record<string, string>
let operations: Record<string, string>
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
  clientName: 'Kamau Njoroge', companyName: 'Ruiru Civil Works Ltd', kraPin: 'p051234567x', clientEmail: 'Kamau@Example.com', clientPhone: '0712 345 678',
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
    ['APPROVED', () => act(b.id, 'approve')],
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
  await query(`INSERT INTO "StaffUser" (id, email, name, "passwordHash", role) VALUES ('adm', 'admin@test.com', 'Admin', $1, 'ADMIN'), ('ops', 'ops@test.com', 'Ops', $1, 'OPERATIONS'), ('off', 'off@test.com', 'Gone', $1, 'ADMIN')`, [hash])
  const login = async (email: string) => ({ authorization: `Bearer ${(await app.call('POST', '/api/auth/login', { email, password: PASSWORD })).body.token}` })
  admin = await login('Admin@Test.com ')
  operations = await login('ops@test.com')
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
    ['PENDING_REVIEW', true, 'DL-2026.2', 'P051234567X', '+254712345678', 'kamau@example.com', 720_000],
  )
  assert.ok(row.termsAcceptedAt)

  // Act 3
  const quoted = await quote(b.id)
  assert.deepEqual([quoted.body.status, quoted.body.totalQuoteAmount, quoted.body.vatAmount], ['QUOTED', 2_200_000, null])
  assert.equal(await availability(unit), 'AVAILABLE')

  // Act 4
  const approved = await act(b.id, 'approve')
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

  assert.deepEqual((await events(b.id)).filter((e) => !e.startsWith('NEW_REQUEST')).sort(), ['ACTIVE', 'APPROVED', 'COMPLETED', 'PAID', 'PAYMENT_RECEIVED', 'PENDING_REVIEW', 'QUOTED'].flatMap((e) => [`${e}:email`, `${e}:sms`]).sort())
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
  await bad({ kraPin: 'P05123456X' }, 'kraPin')
  await bad({ kraPin: 'B051234567X' }, 'kraPin')
  await bad({ clientPhone: '+1 555 123 4567' }, 'clientPhone')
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
  const results = await Promise.all(bookings.map((b) => act(b.id, 'approve')))
  assert.deepEqual(results.map((r) => r.status).sort(), [200, ...Array(9).fill(409)])
  assert.match(results.find((r) => r.status === 409)!.body.error, /already locked by LGS-/)

  // Cancelling releases it, and the next client can then be approved.
  const winner = bookings[results.findIndex((r) => r.status === 200)]
  const loser = bookings[results.findIndex((r) => r.status === 409)]
  assert.equal((await act(winner.id, 'cancel', { reason: 'Hold expired without payment' })).status, 200)
  assert.equal(await availability(unit), 'AVAILABLE')
  assert.equal((await act(loser.id, 'approve')).status, 200)
})

test('the database itself refuses a double booking', async () => {
  const unit = await addUnit()
  await bookingAt('APPROVED', unit)
  // The unit is locked, so make the second request directly.
  await assert.rejects(
    query(`INSERT INTO "BookingItem" (id, "bookingId", "fleetItemId", "itemStatus", "durationMonths", "monthlyRateSnapshot", "updatedAt") SELECT 'x', id, $1, 'RESERVED', 1, 1, now() FROM "Booking" LIMIT 1`, [unit]),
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
  await act(b.id, 'approve')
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
  await act(b.id, 'approve')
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

  assert.equal((await act(b.id, 'approve')).status, 200)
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
  assert.equal((await onItem(b.id, 'return', back, 1)).body.status, 'ACTIVE')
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

  const refused = await act(booking.id, 'approve')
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
  const approved = await act(booking.id, 'approve')
  assert.equal(approved.status, 200)
  assert.deepEqual([await availability(a), await availability(spareB), await availability(c)], ['LEASED', 'LEASED', 'AVAILABLE'])
  assert.equal((await onItem(booking.id, 'swap', { fleetItemId: b }, 0)).status, 409, 'no swapping once approved')
  assert.ok(!(await events(booking.id)).some((e) => e.startsWith('MACHINE_REMOVED')), 'it was never reserved, so there is nothing to tell the client')
})

test('a reserved machine can be released before delivery, with a reason, and the sums follow', async () => {
  const units = [await addUnit(), await addUnit(), await addUnit()]
  const b = await submit(units.map((u) => machine(u)))
  await quote(b.id, 40_000, { applyVat: true })
  await act(b.id, 'approve')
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
  assert.equal((await act(b.id, 'approve')).body.code, 'UNIT_BLACKLISTED')
  await app.call('POST', `/api/fleet/${unit}/clear`, {}, admin)
  await act(b.id, 'approve')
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
  assert.equal((await onItem(late.id, 'return', back)).status, 200, 'an overdue lease can still be completed')

  // Nothing deliverable: the claim is released, so the next sweep tries again and succeeds.
  await query(`UPDATE "BookingItem" SET "endDate" = now() + interval '2 days' WHERE "bookingId" = $1`, [far.id])
  await query(`UPDATE "Booking" SET "clientEmail" = '', "clientPhone" = 'broken' WHERE id = $1`, [far.id])
  assert.equal((await runLeaseExpirySweep())!.reminded, 0)
  await query(`UPDATE "Booking" SET "clientPhone" = '+254712345678' WHERE id = $1`, [far.id])
  assert.equal((await runLeaseExpirySweep())!.reminded, 1)
  assert.equal((await runLeaseExpirySweep())!.reminded, 0)
})

test('client text is escaped in emails', async () => {
  const { renderHtml } = await import('../src/lib/notifications')
  const html = renderHtml({ subject: 's', heading: '<script>alert(1)</script>', intro: ['"Kamau" & Sons'], rows: [['<b>', '<img src=x>']], sms: '' })
  assert.ok(!/<script>|<img|<b>/.test(html))
})

test('every SMS uses the cheap character set and fits in two segments', async () => {
  const { clientMessage } = await import('../src/lib/notifications')
  const { withItems } = await import('../src/lib/booking-state-machine')
  const { prisma } = await import('../src/lib/prisma')
  const several = await submit([machine(await addUnit()), machine(await addUnit({ name: 'CAT 320 Hydraulic Excavator with long reach boom' }))])
  await quote(several.id)
  await act(several.id, 'approve')
  await act(several.id, 'payments', bank(2_000_000))
  for (const { id } of [await bookingAt('ACTIVE'), several]) {
    const booking = await prisma.booking.findUniqueOrThrow({ where: { id }, include: withItems })
    const last = booking.items.slice(-1)
    for (const event of ['PENDING_REVIEW', 'QUOTED', 'APPROVED', 'PAID', 'PAYMENT_RECEIVED', 'ACTIVE', 'EXPIRY_REMINDER', 'COMPLETED', 'REJECTED', 'CANCELLED', 'MACHINE_RETURNED', 'MACHINE_REMOVED'] as const) {
      const aboutOne = ['ACTIVE', 'MACHINE_RETURNED', 'MACHINE_REMOVED'].includes(event)
      const message = clientMessage(event, booking, { receipt: { reference: 'SGH8K92LMN', amountKes: 250_000, outcome: 'PARTIAL' }, ...(aboutOne ? { items: last, reason: 'Not needed' } : {}) })
      assert.match(message.sms, /^[A-Za-z0-9 .,:;?!&()'"%+\-*=/@#_\n]+$/, `${event}: ${message.sms}`)
      assert.ok(message.sms.length <= 306, `${event} is ${message.sms.length} characters`)
      assert.ok(!/undefined|null|NaN/.test(JSON.stringify(message)), `${event}: ${JSON.stringify(message)}`)
    }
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
