import assert from 'node:assert/strict'
import { test } from 'node:test'
import { balanceSummary, bookingDueBreakdown, netPaid, nextPayment, overdueDays, owedBy, paidThrough, suggestedHoldoverFee, totalHoldover, totalRefunded, type BillableBooking, type BillableItem } from '../src/lib/billing'
import { addInclusiveDays, addMonths, daysBetween, inclusiveDays, nairobiDay, parseNairobiDay } from '../src/lib/dates'
import { normalizeKenyanPhone } from '../src/lib/phone'
import { calculateQuote, lineHire, upfrontDue } from '../src/lib/pricing'
import { poolConfig } from '../src/lib/prisma-config'
import { snapshotOf, whatChanged } from '../src/lib/quote-revisions'

test('phone numbers become +254', () => {
  for (const input of ['0712345678', '712345678', '254712345678', '+254712345678', '0712 345 678', '(0712) 345-678']) {
    assert.equal(normalizeKenyanPhone(input), '+254712345678', input)
  }
  assert.equal(normalizeKenyanPhone('0110 123 456'), '+254110123456')
  for (const bad of ['', '0812345678', '071234567', '07123456789', '+15551234567', '+2540712345678']) assert.equal(normalizeKenyanPhone(bad), null, bad)
})

const VAT = 0.16

test("Kamau's quote adds up, and so does one for several machines", () => {
  const line = (monthlyRateSnapshot: number, durationMonths: number, mobilizationFee: number, removedAt: Date | null = null) => ({ monthlyRateSnapshot, durationMonths, mobilizationFee, removedAt })
  const backhoe = line(720_000, 3, 40_000)
  assert.deepEqual(calculateQuote([backhoe], null), { rental: 2_160_000, mobilization: 40_000, vatAmount: null, total: 2_200_000, monthlyCapApplied: false })
  assert.deepEqual(calculateQuote([backhoe], VAT), { rental: 2_160_000, mobilization: 40_000, vatAmount: 352_000, total: 2_552_000, monthlyCapApplied: false })
  assert.equal(upfrontDue({ vatRate: null, items: [backhoe] }), 760_000)
  assert.equal(upfrontDue({ vatRate: VAT, items: [backhoe] }), 881_600)

  const fleet = [backhoe, line(620_000, 1, 25_000), line(620_000, 6, 25_000)]
  assert.equal(calculateQuote(fleet, VAT).total, Math.round((2_160_000 + 620_000 + 3_720_000 + 90_000) * 1.16))
  assert.equal(upfrontDue({ vatRate: null, items: fleet }), 720_000 + 620_000 + 620_000 + 90_000)
  assert.equal(upfrontDue({ vatRate: null, items: [...fleet, line(1_250_000, 1, 75_000, new Date())] }), 2_050_000, 'a removed machine costs nothing')
})

test('receipts cover the oldest month due, across machines that started on different days', () => {
  const item = (id: string, start: string | null, over: Partial<BillableItem> = {}): BillableItem => ({
    id, monthlyRateSnapshot: 300_000, durationMonths: 3, mobilizationFee: 10_000, removedAt: null, returnedAt: null, breakdowns: [],
    activatedAt: start ? parseNairobiDay(start) : null, ...over,
  })
  const log = (over: object) => ({ creditKes: 0, transportKes: 0, daysAdded: 0, resolvedAt: parseNairobiDay('2027-01-12'), ...over })
  const through = (b: BillableBooking) => b.items.map((i) => { const { months, date } = paidThrough(b, i); return `${i.id} ${months} ${date ? nairobiDay(date) : '-'}` })
  const booking = (amountPaid: number, items: BillableItem[], vatRate: number | null = null): BillableBooking => ({ amountPaid, items, vatRate })
  const early = item('a', '2027-01-05')
  const later = item('b', '2027-01-20')

  assert.deepEqual(through(booking(620_000, [early, later])), ['a 1 2027-02-05', 'b 1 2027-02-20'])
  assert.deepEqual(through(booking(919_999, [early, later])), ['a 1 2027-02-05', 'b 1 2027-02-20'], 'a month counts only when it is covered in full')
  assert.deepEqual(through(booking(920_000, [early, later])), ['a 2 2027-03-05', 'b 1 2027-02-20'])
  assert.deepEqual(through(booking(1_220_000, [early, later])), ['a 2 2027-03-05', 'b 2 2027-03-20'])
  assert.deepEqual(through(booking(920_000, [early, item('b', null)])), ['a 2 2027-03-05', 'b 1 -'], 'a machine still at the yard does not take the next payment')
  assert.deepEqual(through(booking(920_000, [item('a', '2027-01-05', { returnedAt: parseNairobiDay('2027-01-30') }), later])), ['a 1 2027-02-05', 'b 2 2027-03-20'], 'nor does one that went back early')

  // What is owed, and when.
  const b = booking(700_000, [early, later])
  assert.equal(owedBy(b, parseNairobiDay('2027-02-04')!), 0)
  assert.equal(owedBy(b, parseNairobiDay('2027-02-05')!), 220_000, 'the 80,000 already in hand counts')
  assert.equal(owedBy(b, parseNairobiDay('2027-02-20')!), 520_000)
  assert.deepEqual([nextPayment(b, parseNairobiDay('2027-02-01')!)].map((n) => [n!.amountKes, nairobiDay(n!.dueDate), n!.late]), [[220_000, '2027-02-05', false]])
  assert.deepEqual([nextPayment(b, parseNairobiDay('2027-02-21')!)].map((n) => [n!.amountKes, n!.late]), [[520_000, true]])

  // Breakdowns: added days push later months back, a credit is spent on the next month, client transport is owed at once.
  assert.deepEqual(through(booking(310_000, [item('a', '2027-01-05', { breakdowns: [log({ daysAdded: 4 })] })])), ['a 1 2027-02-09'])
  assert.deepEqual(through(booking(590_000, [item('a', '2027-01-05', { breakdowns: [log({ creditKes: 20_000 })] })])), ['a 2 2027-03-05'])
  assert.equal(owedBy(booking(310_000, [item('a', '2027-01-05', { breakdowns: [log({ transportKes: 25_000 })] })]), parseNairobiDay('2027-01-15')!), 25_000)

  // With VAT, odd rates and rounding: the quoted total always pays for everything, and a shilling less does not.
  const odd = [item('a', '2027-01-31', { monthlyRateSnapshot: 333_333, durationMonths: 7 }), item('b', '2027-01-31', { monthlyRateSnapshot: 210_003, durationMonths: 5, mobilizationFee: 777 })]
  const { total } = calculateQuote(odd, VAT)
  assert.deepEqual(through(booking(total, odd, VAT)), ['a 7 2027-08-31', 'b 5 2027-06-30'])
  assert.equal(nextPayment(booking(total, odd, VAT), new Date()), null)
  assert.equal(paidThrough(booking(total - 1, odd, VAT), odd[0]).months, 6)
})

test('refunds reduce net paid totals, overpayments, and remaining balances without changing FIFO allocation', () => {
  const item = (id: string, start: string | null, over: Partial<BillableItem> = {}): BillableItem => ({
    id, monthlyRateSnapshot: 300_000, durationMonths: 3, mobilizationFee: 10_000, removedAt: null, returnedAt: null, breakdowns: [],
    activatedAt: start ? parseNairobiDay(start) : null, ...over,
  })
  const early = item('a', '2027-01-05')
  const later = item('b', '2027-01-20')

  const overpaid = { totalQuoteAmount: 1_820_000, amountPaid: 2_000_000, refunds: [{ amountKes: 100_000 }] }
  assert.equal(totalRefunded(overpaid), 100_000)
  assert.equal(netPaid(overpaid), 1_900_000)
  assert.deepEqual(balanceSummary(overpaid), { grossPaid: 2_000_000, refunded: 100_000, netPaid: 1_900_000, remaining: 0, overpayment: 80_000 })

  const partiallyRefunded = { totalQuoteAmount: 1_820_000, amountPaid: 1_220_000, refunds: [{ amountKes: 300_000 }] }
  assert.deepEqual(balanceSummary(partiallyRefunded), { grossPaid: 1_220_000, refunded: 300_000, netPaid: 920_000, remaining: 900_000, overpayment: 0 })

  const b: BillableBooking = { amountPaid: 1_220_000, refunds: [{ amountKes: 300_000 }], items: [early, later], vatRate: null }
  // Net paid = 920,000 covers month 1 of both (620,000) and month 2 of early (300,000), leaving later at month 1.
  assert.deepEqual(
    b.items.map((i) => { const { months, date } = paidThrough(b, i); return `${i.id} ${months} ${date ? nairobiDay(date) : '-'}` }),
    ['a 2 2027-03-05', 'b 1 2027-02-20'],
  )
  assert.equal(owedBy(b, parseNairobiDay('2027-02-20')!), 300_000)
  assert.deepEqual([nextPayment(b, parseNairobiDay('2027-02-01')!)].map((n) => [n!.amountKes, nairobiDay(n!.dueDate)]), [[300_000, '2027-02-20']])
})

test('lost days are calendar days in Nairobi', () => {
  assert.equal(daysBetween(new Date('2027-01-04T20:00:00Z'), new Date('2027-01-05T05:00:00Z')), 1, 'Monday night to Tuesday morning')
  assert.equal(daysBetween(new Date('2027-01-05T05:00:00Z'), new Date('2027-01-05T20:30:00Z')), 0)
})

test('overdueDays and suggestedHoldoverFee handle Nairobi days, lessor-fault holds, and rounding', () => {
  assert.equal(overdueDays({ endDate: null }, new Date('2027-02-10T10:00:00Z')), 0)
  // Same Nairobi calendar day or earlier -> 0
  assert.equal(overdueDays({ endDate: new Date('2027-02-10T01:00:00Z') }, new Date('2027-02-10T20:00:00Z')), 0)
  assert.equal(overdueDays({ endDate: new Date('2027-02-12T10:00:00Z') }, new Date('2027-02-10T10:00:00Z')), 0)
  // Crosses UTC/EAT midnight boundary: 2027-02-09 22:00 UTC is 2027-02-10 01:00 EAT
  assert.equal(overdueDays({ endDate: new Date('2027-02-09T20:00:00Z') }, new Date('2027-02-09T22:00:00Z')), 1)
  assert.equal(overdueDays({ endDate: new Date('2027-02-07T09:00:00Z') }, new Date('2027-02-10T09:00:00Z')), 3)

  // Open lessor-fault breakdown started before endDate pauses the entire overdue window
  assert.equal(
    overdueDays(
      {
        endDate: new Date('2027-02-07T09:00:00Z'),
        breakdowns: [{ resolvedAt: null, lessorFault: true, reportedAt: new Date('2027-02-06T09:00:00Z') }],
      },
      new Date('2027-02-10T09:00:00Z'),
    ),
    0,
  )
  // Open lessor-fault breakdown started 2 days after endDate excludes 1 hold day -> 2 overdue
  assert.equal(
    overdueDays(
      {
        endDate: new Date('2027-02-07T09:00:00Z'),
        breakdowns: [{ resolvedAt: null, lessorFault: true, reportedAt: new Date('2027-02-09T09:00:00Z') }],
      },
      new Date('2027-02-10T09:00:00Z'),
    ),
    2,
  )
  // Client-fault open breakdown and resolved lessor-fault breakdown do NOT reduce overdue days
  assert.equal(
    overdueDays(
      {
        endDate: new Date('2027-02-07T09:00:00Z'),
        breakdowns: [{ resolvedAt: null, lessorFault: false, reportedAt: new Date('2027-02-06T09:00:00Z') }],
      },
      new Date('2027-02-10T09:00:00Z'),
    ),
    3,
  )
  assert.equal(
    overdueDays(
      {
        endDate: new Date('2027-02-07T09:00:00Z'),
        breakdowns: [{ resolvedAt: new Date('2027-02-09T09:00:00Z'), lessorFault: true, reportedAt: new Date('2027-02-06T09:00:00Z') }],
      },
      new Date('2027-02-10T09:00:00Z'),
    ),
    3,
  )

  assert.equal(suggestedHoldoverFee(720_000, 0, 30), 0)
  assert.equal(suggestedHoldoverFee(720_000, 3, 30), 72_000)
  assert.equal(suggestedHoldoverFee(500_000, 2, 30), Math.round((500_000 / 30) * 2))
  assert.equal(suggestedHoldoverFee(720_000, 3, 26), Math.round((720_000 / 26) * 3))
})

test('holdover fees integrate with calculateQuote, balanceSummary, owedBy, and nextPayment without altering FIFO paidThrough', () => {
  const item = (id: string, start: string | null, over: Partial<BillableItem> = {}): BillableItem => ({
    id, monthlyRateSnapshot: 300_000, durationMonths: 2, mobilizationFee: 10_000, removedAt: null, returnedAt: null, breakdowns: [],
    activatedAt: start ? parseNairobiDay(start) : null, ...over,
  })
  const returnedLate = item('a', '2027-01-05', { returnedAt: parseNairobiDay('2027-03-08'), holdoverFeeKes: 30_000 })
  const active = item('b', '2027-01-05')

  // Quote totals include holdoverFeeKes with VAT applied once
  assert.deepEqual(calculateQuote([returnedLate, active], null), { rental: 1_200_000, mobilization: 20_000, vatAmount: null, total: 1_250_000, monthlyCapApplied: false })
  assert.deepEqual(calculateQuote([returnedLate, active], VAT), { rental: 1_200_000, mobilization: 20_000, vatAmount: 200_000, total: 1_450_000, monthlyCapApplied: false })
  assert.equal(totalHoldover({ items: [returnedLate, active, { removedAt: new Date(), holdoverFeeKes: 99_999 }] }), 30_000)

  // balanceSummary avoids double counting when totalQuoteAmount is already set, and computes total when omitted
  assert.deepEqual(
    balanceSummary({ totalQuoteAmount: 1_450_000, amountPaid: 1_500_000, refunds: [{ amountKes: 100_000 }], vatRate: VAT, items: [returnedLate, active] }),
    { grossPaid: 1_500_000, refunded: 100_000, netPaid: 1_400_000, remaining: 50_000, overpayment: 0 },
  )
  assert.deepEqual(
    balanceSummary({ totalQuoteAmount: null, amountPaid: 1_220_000, vatRate: null, items: [returnedLate, active] }),
    { grossPaid: 1_220_000, refunded: 0, netPaid: 1_220_000, remaining: 30_000, overpayment: 0 },
  )

  // FIFO paidThrough ignores holdover so it never steals months from active machines
  const bNoVat: BillableBooking = { amountPaid: 1_220_000, items: [returnedLate, active], vatRate: null }
  assert.deepEqual(
    bNoVat.items.map((i) => `${i.id}:${paidThrough(bNoVat, i).months}`),
    ['a:2', 'b:2'],
  )
  // owedBy includes holdover from its return day onwards
  assert.equal(owedBy(bNoVat, parseNairobiDay('2027-03-07')!), 0)
  assert.equal(owedBy(bNoVat, parseNairobiDay('2027-03-08')!), 30_000)
  assert.deepEqual(
    [nextPayment(bNoVat, parseNairobiDay('2027-03-10')!)].map((n) => [n!.amountKes, nairobiDay(n!.dueDate), n!.late]),
    [[30_000, '2027-03-08', true]],
  )

  // With VAT and a refund
  const bVat: BillableBooking = { amountPaid: 1_450_000, refunds: [{ amountKes: 34_800 }], items: [returnedLate, active], vatRate: VAT }
  assert.equal(owedBy(bVat, parseNairobiDay('2027-03-08')!), 34_800)
  assert.deepEqual(
    [nextPayment(bVat, parseNairobiDay('2027-03-08')!)].map((n) => [n!.amountKes, nairobiDay(n!.dueDate), n!.late]),
    [[34_800, '2027-03-08', false]],
  )
})

test('lease months are calendar months in Nairobi', () => {
  const end = (day: string, months: number) => nairobiDay(addMonths(parseNairobiDay(day)!, months))
  assert.equal(end('2027-01-05', 3), '2027-04-05')
  assert.equal(end('2027-01-31', 1), '2027-02-28')
  assert.equal(end('2028-01-31', 1), '2028-02-29')
  assert.equal(end('2026-11-30', 3), '2027-02-28')
  // 01:00 on 1 March in Nairobi is still 28 February in UTC.
  assert.equal(nairobiDay(addMonths(new Date('2027-02-28T22:00:00Z'), 1)), '2027-04-01')
  assert.equal(parseNairobiDay('2027-02-30'), null)
})

test('database connections: local is plain, remote is always encrypted', () => {
  assert.equal(poolConfig('postgresql://u:p@localhost:5432/db').ssl, false)
  const supabase = poolConfig('postgresql://u:p@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=5&sslmode=require')
  assert.deepEqual(supabase.ssl, { rejectUnauthorized: false })
  assert.equal(supabase.max, 5)
  assert.ok(!/pgbouncer|connection_limit|sslmode/.test(supabase.connectionString!))
  assert.deepEqual(poolConfig('postgresql://u:p@db.example.com/db', 'CERT').ssl, { ca: 'CERT', rejectUnauthorized: true })
})

test('inclusive Nairobi day counting and end-of-day semantics for daily hires', () => {
  const mon = parseNairobiDay('2026-12-21')!
  const wed = parseNairobiDay('2026-12-23')!
  assert.equal(inclusiveDays(mon, mon), 1, 'same-day hire is 1 inclusive day')
  assert.equal(inclusiveDays(mon, wed), 3, 'Monday to Wednesday is 3 inclusive days')
  // 23:00 EAT Monday (20:00Z) to 01:00 EAT Wednesday (22:00Z Tuesday) is still 3 Nairobi days
  assert.equal(inclusiveDays(new Date('2026-12-21T20:00:00Z'), new Date('2026-12-22T22:00:00Z')), 3)

  const oneDayEnd = addInclusiveDays(mon, 1)
  assert.equal(nairobiDay(oneDayEnd), '2026-12-21')
  assert.equal(inclusiveDays(mon, oneDayEnd), 1)
  assert.equal(overdueDays({ endDate: oneDayEnd }, new Date('2026-12-21T15:00:00+03:00')), 0)
  assert.equal(overdueDays({ endDate: oneDayEnd }, new Date('2026-12-22T00:01:00+03:00')), 1)

  const threeDayEnd = addInclusiveDays(new Date('2026-12-21T10:30:00+03:00'), 3)
  assert.equal(nairobiDay(threeDayEnd), '2026-12-23')
  assert.equal(inclusiveDays(mon, threeDayEnd), 3)
  assert.equal(overdueDays({ endDate: threeDayEnd }, new Date('2026-12-23T23:00:00+03:00')), 0)
  assert.equal(overdueDays({ endDate: threeDayEnd }, new Date('2026-12-24T08:00:00+03:00')), 1)
})

test('daily pricing applies monthly cap, 100% upfront, mixed DAYS + MONTHS totals, and daily holdover fee', () => {
  const shortHire: BillableItem = {
    id: 'd1', leaseUnit: 'DAYS', duration: 3, durationMonths: 0,
    monthlyRateSnapshot: 720_000, dailyRateSnapshot: 40_000, mobilizationFee: 25_000,
    removedAt: null, activatedAt: parseNairobiDay('2027-01-10'), endDate: addInclusiveDays(parseNairobiDay('2027-01-10')!, 3),
    returnedAt: null, breakdowns: [],
  }
  const cappedHire: BillableItem = {
    ...shortHire, id: 'd2', duration: 20,
    endDate: addInclusiveDays(parseNairobiDay('2027-01-10')!, 20),
  }
  const monthlyHire: BillableItem = {
    id: 'm1', leaseUnit: 'MONTHS', duration: 3, durationMonths: 3,
    monthlyRateSnapshot: 300_000, dailyRateSnapshot: null, mobilizationFee: 15_000,
    removedAt: null, activatedAt: parseNairobiDay('2027-01-10'), returnedAt: null, breakdowns: [],
  }

  // Uncapped 3-day hire: 3 * 40,000 = 120,000 + 25,000 mob = 145,000 (100% upfront)
  assert.deepEqual(lineHire(shortHire), { rawHire: 120_000, hireSubtotal: 120_000, monthlyCapApplied: false })
  assert.deepEqual(calculateQuote([shortHire], null), { rental: 120_000, mobilization: 25_000, vatAmount: null, total: 145_000, monthlyCapApplied: false })
  assert.equal(upfrontDue({ vatRate: null, items: [shortHire] }), 145_000)
  assert.deepEqual(calculateQuote([shortHire], VAT), { rental: 120_000, mobilization: 25_000, vatAmount: 23_200, total: 168_200, monthlyCapApplied: false })
  assert.equal(upfrontDue({ vatRate: VAT, items: [shortHire] }), 168_200)

  // Capped 20-day hire: raw 800,000 -> capped at 720,000 + 25,000 mob = 745,000 (100% upfront)
  assert.deepEqual(lineHire(cappedHire), { rawHire: 800_000, hireSubtotal: 720_000, monthlyCapApplied: true })
  assert.deepEqual(calculateQuote([cappedHire], null), { rental: 720_000, mobilization: 25_000, vatAmount: null, total: 745_000, monthlyCapApplied: true })
  assert.equal(upfrontDue({ vatRate: null, items: [cappedHire] }), 745_000)
  assert.equal(upfrontDue({ vatRate: VAT, items: [cappedHire] }), Math.round(745_000 * 1.16))

  // Mixed DAYS + MONTHS booking: upfront = 100% of DAYS item + month 1 of MONTHS item + all mobilization
  assert.deepEqual(calculateQuote([shortHire, monthlyHire], null), {
    rental: 120_000 + 900_000, mobilization: 40_000, vatAmount: null, total: 1_060_000, monthlyCapApplied: false,
  })
  assert.equal(upfrontDue({ vatRate: null, items: [shortHire, monthlyHire] }), 120_000 + 25_000 + 300_000 + 15_000)
  assert.equal(upfrontDue({ vatRate: VAT, items: [shortHire, monthlyHire] }), Math.round((120_000 + 25_000 + 300_000 + 15_000) * 1.16))

  // Billing: once upfront is paid, DAYS item is paid through its full endDate (no recurring instalments)
  const dailyPaid: BillableBooking = { vatRate: null, amountPaid: 145_000, items: [shortHire] }
  assert.equal(paidThrough(dailyPaid, shortHire).months, 3)
  assert.equal(nairobiDay(paidThrough(dailyPaid, shortHire).date!), '2027-01-12')
  assert.equal(owedBy(dailyPaid, parseNairobiDay('2027-01-12')!), 0)
  assert.equal(nextPayment(dailyPaid, parseNairobiDay('2027-01-11')!), null)

  // Overdue holdover fee for DAYS uses dailyRateSnapshot, falling back to monthlyRateSnapshot / divisor if absent
  assert.equal(suggestedHoldoverFee(720_000, 3, 30, { leaseUnit: 'DAYS', dailyRateSnapshot: 40_000 }), 120_000)
  assert.equal(suggestedHoldoverFee(720_000, 3, 30, { leaseUnit: 'DAYS', dailyRateSnapshot: null }), 72_000)
  assert.equal(suggestedHoldoverFee(720_000, 3, 30, { leaseUnit: 'MONTHS', dailyRateSnapshot: 40_000 }), 72_000)

  // Null dailyRateSnapshot on DAYS falls back to fleetItem.dailyRateKes when available
  const fallbackDaily = {
    leaseUnit: 'DAYS' as const,
    duration: 3,
    durationMonths: 0,
    monthlyRateSnapshot: 720_000,
    dailyRateSnapshot: null,
    fleetItem: { dailyRateKes: 40_000 },
    mobilizationFee: 10_000,
    removedAt: null,
  }
  assert.deepEqual(lineHire(fallbackDaily), { rawHire: 120_000, hireSubtotal: 120_000, monthlyCapApplied: false })
  assert.equal(calculateQuote([fallbackDaily], null).total, 130_000)
  assert.equal(upfrontDue({ vatRate: null, items: [fallbackDaily] }), 130_000)
})

test('bookingDueBreakdown allocates payments before selecting daysLate dates for holdovers and cancelled bookings', () => {
  const now = parseNairobiDay('2027-02-10')!
  const itemA: BillableItem = {
    id: 'a',
    monthlyRateSnapshot: 300_000,
    durationMonths: 1,
    mobilizationFee: 10_000,
    removedAt: null,
    activatedAt: parseNairobiDay('2026-12-05'),
    returnedAt: parseNairobiDay('2027-01-10'),
    holdoverFeeKes: 20_000,
    breakdowns: [],
  }
  const itemB: BillableItem = {
    id: 'b',
    monthlyRateSnapshot: 300_000,
    durationMonths: 2,
    mobilizationFee: 10_000,
    removedAt: null,
    activatedAt: parseNairobiDay('2027-01-05'),
    returnedAt: null,
    holdoverFeeKes: 0,
    breakdowns: [],
  }

  // Upfronts (620,000) + Item A holdover (20,000 due 2027-01-10) are ALREADY PAID;
  // only Item B Month 2 (300,000 due 2027-02-05) is unpaid -> daysLate must be 5, not 31.
  const paidHoldover = bookingDueBreakdown(
    { status: 'ACTIVE', vatRate: null, totalQuoteAmount: 940_000, amountPaid: 640_000, items: [itemA, itemB] },
    now,
  )
  assert.equal(paidHoldover.dueNowKes, 300_000)
  assert.equal(paidHoldover.daysLate, 5)

  // If Item A holdover is only partially paid (630,000 < 640,000), daysLate stays 31 from 2027-01-10.
  const unpaidHoldover = bookingDueBreakdown(
    { status: 'ACTIVE', vatRate: null, totalQuoteAmount: 940_000, amountPaid: 630_000, items: [itemA, itemB] },
    now,
  )
  assert.equal(unpaidHoldover.dueNowKes, 310_000)
  assert.equal(unpaidHoldover.daysLate, 31)

  // Same check with 16% VAT: upfronts + Item A holdover = withVat(640_000, 0.16) = 742_400 paid -> only Feb 5 unpaid (5 days late)
  const paidHoldoverVat = bookingDueBreakdown(
    { status: 'ACTIVE', vatRate: VAT, totalQuoteAmount: Math.round(940_000 * 1.16), amountPaid: Math.round(640_000 * 1.16), items: [itemA, itemB] },
    now,
  )
  assert.equal(paidHoldoverVat.dueNowKes, Math.round(300_000 * 1.16))
  assert.equal(paidHoldoverVat.daysLate, 5)

  // Cancelled booking: activated Jan 1 (300,000 upfront PAID), breakdown transport resolved Jan 25 (25,000 UNPAID).
  // daysLate on Feb 10 must be 16 (from Jan 25), not 40 (from Jan 1).
  const cancelledItem: BillableItem = {
    id: 'c1',
    monthlyRateSnapshot: 300_000,
    durationMonths: 1,
    mobilizationFee: 0,
    removedAt: null,
    activatedAt: parseNairobiDay('2027-01-01'),
    returnedAt: parseNairobiDay('2027-01-26'),
    holdoverFeeKes: 0,
    breakdowns: [{ creditKes: 0, transportKes: 25_000, daysAdded: 0, resolvedAt: parseNairobiDay('2027-01-25') }],
  }
  const cancelled = bookingDueBreakdown(
    { status: 'CANCELLED', vatRate: null, totalQuoteAmount: 325_000, amountPaid: 300_000, items: [cancelledItem] },
    now,
  )
  assert.equal(cancelled.eligible, true)
  assert.equal(cancelled.dueNowKes, 25_000)
  assert.equal(cancelled.daysLate, 16)
})

test('whatChanged reports monthly cap changes on capped daily hires even when daily rate is unchanged', () => {
  const baseLine = {
    id: 'item-1',
    leaseUnit: 'DAYS' as const,
    duration: 20,
    durationMonths: 0,
    monthlyRateSnapshot: 720_000,
    dailyRateSnapshot: 45_000,
    mobilizationFee: 30_000,
    removedAt: null,
    startDate: parseNairobiDay('2027-02-01'),
    deliveryLabel: 'Delivery',
    fleetItem: { name: 'CAT 320', registrationOrAssetCode: 'KAA 001A' },
  }
  const terms = { vatRate: null, deliveryBasis: 'ONE_WAY' as const, breakdownCreditDivisor: 30 }
  const before = snapshotOf([baseLine], terms)
  const after = snapshotOf([{ ...baseLine, monthlyRateSnapshot: 650_000 }], terms)
  const changes = whatChanged(before, after)
  assert.ok(changes.some((c) => c === 'Monthly cap: KES 650,000, was KES 720,000.'), `expected monthly cap diff in ${JSON.stringify(changes)}`)
  assert.ok(!changes.some((c) => /Daily rate/i.test(c)))

  // Uncapped daily hire: changing monthlyRate without cap applying does not emit a monthly cap diff
  const uncappedBefore = snapshotOf([{ ...baseLine, duration: 3, monthlyRateSnapshot: 720_000 }], terms)
  const uncappedAfter = snapshotOf([{ ...baseLine, duration: 3, monthlyRateSnapshot: 650_000 }], terms)
  assert.deepEqual(whatChanged(uncappedBefore, uncappedAfter), [])
})
