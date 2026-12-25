import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { fixSettings } from './harness'

type Notifications = typeof import('../src/lib/notifications')
let n: Notifications
let settings: typeof import('../src/settings')
/** Only characters that cost one each in the standard SMS alphabet. */
const GSM = /^[A-Za-z0-9 @$_!"#%&'()*+,\-./:;<=>?]+$/

const at = (day: string) => new Date(`${day}T09:30:00Z`)
const unit = { name: 'CAT 320 Hydraulic Excavator', registrationOrAssetCode: 'KHMA 552E', category: 'HEAVY_EXCAVATION', meterUnit: 'HOURS' }
const log = { id: 'l', category: 'MECHANICAL_HYDRAULIC', lessorFault: true, reportedAt: at('2026-09-20'), resolvedAt: null as Date | null, daysAdded: 0, creditKes: 0, transportKes: 0, downtimeDays: 12 }
const item = {
  id: 'i', fleetItem: unit, itemStatus: 'ON_SITE', durationMonths: 12, startDate: at('2026-09-20'), endDate: at('2027-09-28'), activatedAt: at('2026-09-20'), paidThroughDate: at('2026-12-28'),
  monthlyRateSnapshot: 21_250_000, mobilizationFee: 75_000, deliveryLabel: 'One-way low-bed delivery', removedAt: null, returnedAt: null, startMeterReading: 5000, endMeterReading: 6000, breakdowns: [], swaps: [],
}
const revision = { number: 1, snapshot: {}, changes: [], note: null, acceptedAt: null, acceptedVia: null, acceptanceEndedAt: null }
/** Eight-digit amounts, a long machine name, and long names and places as people type them. */
const booking = {
  id: 'b', referenceCode: 'LGS-2026-0418', clientName: 'Christopher Wamalwa Simiyu', companyName: 'Highlands Roads and Civil Works Ltd', clientPhone: '+254712345678', clientEmail: 'k@x.co',
  siteLocation: 'Nakuru, Njoro road, behind the Total petrol station', vatEnabled: true, vatRate: 0.16, deliveryBasis: 'ONE_WAY', vatAmount: 2_412_000, totalQuoteAmount: 65_656_000, amountPaid: 24_737_000,
  paymentReference: 'SGH8K92LMN', paidAt: at('2026-09-20'), holdExpiresAt: at('2026-09-28'), closureReason: `A very long reason that staff typed. ${'More. '.repeat(70)}`, items: [item], revisions: [revision], status: 'ACTIVE', breakdownCreditDivisor: 30,
}
const closed = (over: object) => ({ ...log, resolvedAt: at('2026-10-02'), ...over })

function everyText(b: typeof booking = booking): [name: string, sms: string][] {
  const client = (event: string, details: object = {}, about: object = b) => [event, n.clientMessage(event as never, about as never, details as never).sms!] as [string, string]
  const staff = (event: string) => [`staff ${event}`, n.staffMessage(event as never, b as never, b.items as never).sms!] as [string, string]
  const items = b.items
  return [
    ...['PENDING_REVIEW', 'QUOTED', 'APPROVED', 'PAID', 'EXPIRY_REMINDER', 'COMPLETED', 'REJECTED', 'CANCELLED'].map((e) => client(e)),
    client('QUOTED', {}, { ...b, revisions: [revision, { ...revision, number: 2 }] }),
    ...['PARTIAL', 'INSTALMENT'].map((outcome) => client('PAYMENT_RECEIVED', { receipt: { reference: 'SGH8K92LMN', amountKes: 21_250_000, outcome } }, { ...b, amountPaid: 11_450_000 })),
    ...['ACTIVE', 'PAYMENT_REMINDER', 'MACHINE_RETURNED', 'MACHINE_REMOVED'].map((e) => client(e, { items })),
    client('LEASE_EXTENDED', { items, months: 12 }),
    ...['MECHANICAL_HYDRAULIC', 'ROUTINE_SERVICE'].map((category) => client('BREAKDOWN_REPORTED', { items: [{ ...items[0], breakdowns: [{ ...log, category }] }] })),
    ...[{ daysAdded: 12 }, { creditKes: 10_500_000 }, {}].flatMap((over) => [
      client('BREAKDOWN_RESOLVED', { items, breakdown: closed(over) }),
      client('UNIT_REPLACED', { items: [{ ...items[0], swaps: [{ breakdownId: 'l', fleetItem: { ...unit, registrationOrAssetCode: 'KHMA 777F' } }] }], breakdown: closed(over) }),
    ]),
    ...['NEW_REQUEST', 'HOLD_EXPIRED', 'PAYMENT_LATE', 'LEASE_OVERDUE'].map(staff),
    ['staff insurance expired', n.complianceExpiryMessage({ id: 'u', ...unit }, 'INSURANCE', at('2026-09-10'), at('2026-09-20')).sms!],
    ['staff insurance expiring', n.complianceExpiryMessage({ id: 'u', ...unit }, 'INSURANCE', at('2026-09-28'), at('2026-09-20')).sms!],
    ['staff ntsa expired', n.complianceExpiryMessage({ id: 'u', ...unit }, 'NTSA', at('2026-09-10'), at('2026-09-20')).sms!],
    ['staff ntsa expiring', n.complianceExpiryMessage({ id: 'u', ...unit }, 'NTSA', at('2026-09-28'), at('2026-09-20')).sms!],
    ['staff callback', n.inquiryMessage({ name: 'Christopher Wamalwa Simiyu wa Highlands Roads and Civil Works Limited, Nakuru branch', phone: '+254712345678', message: 'x' }).sms!],
  ]
}
/** The fixed test settings, with a name as long as today's. */
async function reset() {
  await fixSettings()
  settings.business.name = 'Logistics'
}
function fitsOneSegment(texts: [string, string][]) {
  for (const [name, sms] of texts) {
    assert.ok(sms.length <= 160, `${name} is ${sms.length} characters: ${sms}`)
    assert.match(sms, GSM, name)
    assert.ok(!/undefined|null|NaN/.test(sms), `${name}: ${sms}`)
  }
}

before(async () => {
  await fixSettings()
  const { config } = await import('../src/config')
  Object.assign(config, { publicSiteUrl: 'https://hire.example.com' }) // makes a booking link of 69 characters
  settings = await import('../src/settings')
  n = await import('../src/lib/notifications')
  await reset()
})

test('every production SMS fits one segment with the longest values we expect', async () => {
  const { trackingUrl } = await import('../src/lib/tracking')
  assert.equal(trackingUrl('LGS-2026-0418').length, 69)
  fitsOneSegment(everyText())
  // Paying by bank takes the most room of all.
  Object.assign(settings.business.payments, { paybill: '', bankName: 'Standard Chartered Bank Kenya', bankAccountNumber: '01100000012345' })
  fitsOneSegment(everyText())
  await reset()
})

test('in a demonstration every SMS that asks for money says not to pay', async () => {
  settings.business.demo = true
  try {
    const texts = everyText()
    fitsOneSegment(texts)
    const asking = texts.filter(([name]) => ['APPROVED', 'PAYMENT_REMINDER'].includes(name))
    assert.equal(asking.length, 2)
    for (const [, sms] of asking) assert.match(sms, /Demo only, please do not pay\./)
    assert.ok(!texts.some(([, sms]) => /Paybill|222222/.test(sms)))
  } finally {
    await reset()
  }
})

test('texts take the name and the service interval from the settings, and keep what matters', async () => {
  settings.business.name = 'Signon'
  settings.rules.serviceIntervalHours = 500
  const of = (event: string) => everyText().find(([name]) => name === event)![1]
  for (const [name, sms] of everyText()) if (!name.startsWith('staff')) assert.match(sms, /^Signon: .*LGS-2026-0418/, name)
  assert.match(of('ACTIVE'), /500-hour service/)
  assert.match(of('APPROVED'), /KES 24,737,000 by 28 Sep 2026 12:30 EAT/)
  for (const event of ['PENDING_REVIEW', 'QUOTED', 'MACHINE_REMOVED']) assert.match(of(event), /\/quote\/LGS-2026-0418\?k=[\w-]{22}$/)
  // Free text of any length goes by email.
  for (const event of ['REJECTED', 'CANCELLED']) assert.match(of(event), /The reason is in our email/)
  const mail = n.renderText(n.clientMessage('REJECTED', booking as never))
  assert.match(mail, /A very long reason that staff typed/)
  await reset()
})

test('names typed with curly quotes, accents or emoji, or far too long, still go out as one plain segment', () => {
  const messy = { ...unit, name: 'Café “Élan” — Bulldozer [D6] 🚜 with winch, ripper, air conditioning and a very long description indeed' }
  fitsOneSegment(everyText({ ...booking, companyName: 'Société “Générale” des Travaux — Nairobi', clientName: 'Zoë 😀 O’Brien-Wanjikũ of the Northern Corridor Consortium', items: [{ ...item, fleetItem: messy }] } as typeof booking))
})

test('daily short-term hire SMS templates all fit within 160 GSM-7 characters', () => {
  const dailyItem = {
    ...item,
    leaseUnit: 'DAYS' as const,
    duration: 29,
    durationMonths: 0,
    dailyRateSnapshot: 950_000,
  }
  const dailyBooking = { ...booking, items: [dailyItem] }
  const texts: [string, string][] = [
    ...(['PENDING_REVIEW', 'QUOTED', 'APPROVED', 'PAID', 'EXPIRY_REMINDER', 'COMPLETED'] as const).map(
      (event): [string, string] => [`daily ${event}`, n.clientMessage(event, dailyBooking as never).sms!],
    ),
    ['daily ACTIVE', n.clientMessage('ACTIVE', dailyBooking as never, { items: [dailyItem] as never }).sms!],
    ['daily LEASE_EXTENDED', n.clientMessage('LEASE_EXTENDED', dailyBooking as never, { items: [dailyItem] as never, days: 29 }).sms!],
    ['daily staff NEW_REQUEST', n.staffMessage('NEW_REQUEST', dailyBooking as never, [dailyItem] as never).sms!],
    ['daily staff LEASE_OVERDUE', n.staffMessage('LEASE_OVERDUE', dailyBooking as never, [dailyItem] as never).sms!],
  ]
  fitsOneSegment(texts)
  assert.match(texts.find(([name]) => name === 'daily LEASE_EXTENDED')![1], /extended by 29 days/)
  assert.match(texts.find(([name]) => name === 'daily staff NEW_REQUEST')![1], /29 days/)
})
