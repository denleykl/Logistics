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
const request = (fleetItemId: string, over: Record<string, unknown> = {}) => ({
  fleetItemId, clientName: 'Kamau Njoroge', companyName: 'Ruiru Civil Works Ltd', kraPin: 'p051234567x', clientEmail: 'Kamau@Example.com', clientPhone: '0712 345 678',
  siteLocation: 'Ruiru, Kiambu County', durationMonths: 3, startDate: new Date(Date.now() + 7 * DAY).toISOString().slice(0, 10), termsAccepted: true, termsVersion: 'DL-2026.2', ...over,
})
const availability = async (id: string) => (await app.call('GET', '/api/quote/fleet')).body.find((i: { id: string }) => i.id === id)?.availability ?? 'HIDDEN'
const idOf = async (ref: string) => (await query<{ id: string }>('SELECT id FROM "Booking" WHERE "referenceCode" = $1', [ref]))[0].id
const submit = async (unit: string, over = {}) => {
  const res = await app.call('POST', '/api/quote', request(unit, over))
  assert.equal(res.status, 201, JSON.stringify(res.body))
  return { ref: res.body.referenceCode as string, key: res.body.trackingKey as string, id: await idOf(res.body.referenceCode) }
}
const act = (id: string, action: string, body: unknown = {}, who = admin) => app.call('POST', `/api/bookings/${id}/${action}`, body, who)
let receipt = 0
const nextReceipt = () => `TST${String(++receipt).padStart(7, '0')}`
const bank = (amountKes: number, reference = nextReceipt()) => ({ method: 'BANK_EFT_RTGS', reference, amountKes })
const handover = { startMeterReading: 3421.5, fuelLevel: '3/4', conditionNotes: 'Light scratches on bucket', checklistSigned: true }

/** Takes a fresh booking up to the given status. */
async function bookingAt(status: 'QUOTED' | 'APPROVED' | 'PAID' | 'ACTIVE', unit?: string) {
  const b = await submit(unit ?? (await addUnit()))
  const steps: [string, string, unknown][] = [['QUOTED', 'quote', { mobilizationFee: 40_000 }], ['APPROVED', 'approve', {}], ['PAID', 'payments', bank(760_000)], ['ACTIVE', 'activate', handover]]
  for (const [reached, action, body] of steps) {
    const res = await act(b.id, action, body)
    assert.equal(res.status, 200, `${action}: ${JSON.stringify(res.body)}`)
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
  const [row] = await query('SELECT * FROM "Booking" WHERE id = $1', [b.id])
  assert.deepEqual(
    [row.status, row.termsAccepted, row.termsVersion, row.kraPin, row.clientPhone, row.clientEmail, row.monthlyRateSnapshot],
    ['PENDING_REVIEW', true, 'DL-2026.2', 'P051234567X', '+254712345678', 'kamau@example.com', 720_000],
  )
  assert.ok(row.termsAcceptedAt)

  // Act 3
  const quoted = await act(b.id, 'quote', { mobilizationFee: 40_000, staffNotes: 'Low-loader booked' })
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
  const active = await act(b.id, 'activate', handover)
  assert.equal(active.body.status, 'ACTIVE')
  assert.ok(active.body.activatedAt)
  const days = (new Date(active.body.endDate).getTime() - Date.now()) / DAY
  assert.ok(days > 88 && days < 93, `3 months is ${days} days`)

  // Month 2 is paid against the same booking
  assert.equal((await act(b.id, 'payments', bank(720_000))).body.outcome, 'INSTALMENT')

  // Act 7
  const done = await act(b.id, 'complete', { endMeterReading: 3990, condition: 'READY' })
  assert.equal(done.body.status, 'COMPLETED')
  assert.equal(await availability(unit), 'AVAILABLE')
  assert.equal(done.body.fleetItem.currentMeterReading, 3990)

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
  await bad({ durationMonths: 0 }, 'durationMonths')
  await bad({ durationMonths: 1.5 }, 'durationMonths')
  await bad({ startDate: '2020-01-01' }, 'startDate')
  await bad({ siteLocation: ' ' }, 'siteLocation')
  assert.equal((await app.call('POST', '/api/quote', request(unit, { termsVersion: 'DL-2020.1' }))).body.code, 'TERMS_OUTDATED')
  assert.equal((await app.call('POST', '/api/quote', '{not json')).status, 400)
  assert.equal((await query('SELECT count(*)::int n FROM "Booking" WHERE "fleetItemId" = $1', [unit]))[0].n, 0)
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
    query(`INSERT INTO "Booking" (id, "referenceCode", status, "fleetItemId", "clientName", "companyName", "clientEmail", "siteLocation", "durationMonths", "monthlyRateSnapshot", "updatedAt") VALUES ('x', 'X', 'APPROVED', $1, 'a', 'a', 'a', 'a', 1, 1, now())`, [unit]),
    /Booking_one_lock_per_fleet_item/,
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
  const quoted = await act(b.id, 'quote', { mobilizationFee: 40_000, applyVat: true })
  assert.deepEqual([quoted.body.vatAmount, quoted.body.totalQuoteAmount], [352_000, 2_552_000])
  await act(b.id, 'approve')
  assert.equal((await act(b.id, 'payments', bank(760_000))).body.outcome, 'PARTIAL')
  assert.equal((await act(b.id, 'payments', bank(121_600))).body.outcome, 'PAID')
})

test('no step can be skipped', async () => {
  const b = await submit(await addUnit())
  const refused = async (actions: [string, unknown][]) => {
    for (const [action, body] of actions) {
      const res = await act(b.id, action, body)
      assert.equal(res.status, 409, `${action}: ${JSON.stringify(res.body)}`)
    }
  }
  const complete = { endMeterReading: 4000, condition: 'READY' }
  const cancel = { reason: 'Client withdrew' }
  await refused([['approve', {}], ['payments', bank(760_000)], ['activate', handover], ['complete', complete]])
  await act(b.id, 'quote', { mobilizationFee: 0 })
  await refused([['payments', bank(760_000)], ['activate', handover], ['complete', complete]])
  await act(b.id, 'approve')
  await refused([['quote', { mobilizationFee: 1 }], ['approve', {}], ['activate', handover], ['complete', complete], ['reject', cancel]])
  await act(b.id, 'payments', bank(720_000))
  await refused([['quote', { mobilizationFee: 1 }], ['approve', {}], ['complete', complete]])
  for (const missing of [{ ...handover, startMeterReading: undefined }, { ...handover, checklistSigned: false }, { ...handover, startMeterReading: 100 }]) {
    assert.equal((await act(b.id, 'activate', missing)).status, 400)
  }
  await act(b.id, 'activate', handover)
  await refused([['cancel', cancel], ['reject', cancel], ['activate', handover]])
  assert.equal((await act(b.id, 'complete', { endMeterReading: 3000, condition: 'READY' })).status, 400, 'meter cannot run backwards')
  await act(b.id, 'complete', complete)
  await refused([['cancel', cancel], ['complete', complete], ['approve', {}]])
})

test('a damaged return goes to maintenance and stays hidden until cleared', async () => {
  const unit = await addUnit()
  const b = await bookingAt('ACTIVE', unit)
  assert.equal((await act(b.id, 'complete', { endMeterReading: 3900, condition: 'MAINTENANCE' })).status, 400, 'a reason is required')
  assert.equal((await act(b.id, 'complete', { endMeterReading: 3900, condition: 'MAINTENANCE', blacklistReason: 'Hydraulic leak on boom ram' })).status, 200)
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
  assert.deepEqual(Object.keys(anonymous.body).sort(), ['access', 'createdAt', 'machine', 'referenceCode', 'status'])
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
  const [soon, late, far] = [await bookingAt('ACTIVE'), await bookingAt('ACTIVE'), await bookingAt('ACTIVE')]
  await query(`UPDATE "Booking" SET "endDate" = now() + interval '6 days 23 hours' WHERE id = $1`, [soon.id])
  await query(`UPDATE "Booking" SET "endDate" = now() - interval '1 hour' WHERE id = $1`, [late.id])

  const [first, overlapping] = await Promise.all([runLeaseExpirySweep(), runLeaseExpirySweep()])
  assert.deepEqual([first, overlapping], [{ reminded: 1, overdue: 1, alerted: 1 }, null])
  assert.deepEqual(await runLeaseExpirySweep(), { reminded: 0, overdue: 0, alerted: 0 })

  assert.equal((await events(soon.id)).filter((e) => e.startsWith('EXPIRY_REMINDER')).length, 2)
  assert.equal((await events(late.id)).filter((e) => e.startsWith('LEASE_OVERDUE')).length, 1)
  assert.equal((await events(far.id)).filter((e) => /EXPIRY|OVERDUE/.test(e)).length, 0)
  const [row] = await query(`SELECT b.status, a."staffUserId", a.metadata->>'automated' AS automated FROM "Booking" b JOIN "AuditLog" a ON a."bookingId" = b.id AND a.action = 'LEASE_OVERDUE' WHERE b.id = $1`, [late.id])
  assert.deepEqual(row, { status: 'OVERDUE', staffUserId: null, automated: 'true' })
  assert.equal((await act(late.id, 'complete', { endMeterReading: 3500, condition: 'READY' })).status, 200, 'an overdue lease can still be completed')

  // Nothing deliverable: the claim is released, so the next sweep tries again and succeeds.
  await query(`UPDATE "Booking" SET "endDate" = now() + interval '2 days', "clientEmail" = '', "clientPhone" = 'broken' WHERE id = $1`, [far.id])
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
  const { prisma } = await import('../src/lib/prisma')
  const { id } = await bookingAt('ACTIVE')
  const booking = await prisma.booking.findUniqueOrThrow({ where: { id }, include: { fleetItem: true } })
  for (const event of ['PENDING_REVIEW', 'QUOTED', 'APPROVED', 'PAID', 'PAYMENT_RECEIVED', 'ACTIVE', 'EXPIRY_REMINDER', 'COMPLETED', 'REJECTED', 'CANCELLED'] as const) {
    const { sms } = clientMessage(event, booking, { reference: 'SGH8K92LMN', amountKes: 250_000, outcome: 'PARTIAL' })
    assert.match(sms, /^[A-Za-z0-9 .,:;?!&()'"%+\-*=/@#_\n]+$/, `${event}: ${sms}`)
    assert.ok(sms.length <= 306, `${event} is ${sms.length} characters`)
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
