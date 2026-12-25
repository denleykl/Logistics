import assert from 'node:assert/strict'
import { join } from 'node:path'
import { before, test } from 'node:test'
import { BUSINESS, fixSettings, RULES } from './harness'

type Settings = typeof import('../src/settings')
let settings: Settings
const usualMonthlyRates = { LIGHT_COMMERCIAL: [1, 2], MEDIUM_CARGO: [1, 2], HEAVY_HAULAGE: [1, 2], EARTHMOVING: [1, 2], HEAVY_EXCAVATION: [1, 2] }
const read = (business: object = {}, rules: object = {}, env: Record<string, string> = {}) => settings.readSettings({ ...BUSINESS, ...business }, { ...RULES, usualMonthlyRates, ...rules }, env)
const DEMO = { demo: true, phone: '0700 000 000', whatsapp: '0700 000 000', email: 'hire@example.com', payments: { ...BUSINESS.payments, paybill: '000000', bankName: 'Demo Bank', bankAccountNumber: '0000000000' } }

before(async () => {
  await fixSettings()
  settings = await import('../src/settings')
})

test('every contact and payment detail can be left out', () => {
  const empty = read({ phone: '', whatsapp: '', email: '', yard: '', hours: '', payments: { paybill: '', bankName: '', bankBranch: '', bankAccountName: '', bankAccountNumber: '', bankSwift: '' } })
  assert.deepEqual(empty.problems, [])
})

test('a wrong value is named, with what to do about it', () => {
  for (const [business, rules, message] of [
    [{ phone: '12345' }, {}, /content\/business\.ts, phone: Use a Kenyan number/],
    [{ whatsapp: '020 234 5678' }, {}, /whatsapp: Use a Kenyan mobile/],
    [{ referencePrefix: 'lgs1' }, {}, /referencePrefix: Use 2 to 5 capital letters/],
    [{ heroPhoto: 'http://x.co/a.jpg' }, {}, /heroPhoto: Use a full https/],
    [{ phon: '0722 111 222' }, {}, /there is no setting called phon/],
    [{ payments: { ...BUSINESS.payments, paybill: '12' } }, {}, /payments\.paybill: A Paybill number has/],
    [{}, { vatRate: 16 }, /content\/rules\.ts, vatRate: Write 16% as 0\.16/],
    [{}, { minHireMonths: 3, maxHireMonths: 2 }, /maxHireMonths: This must not be shorter/],
    [{}, { minHireDays: 5, maxHireDays: 3 }, /maxHireDays: This must not be shorter/],
    [{}, { deliveryBasis: 'BOTH' }, /deliveryBasis: Use 'ONE_WAY' or 'ROUND_TRIP'/],
    [{}, { lowBedTypes: ['TRUCK'] }, /lowBedTypes\.0/],
  ] as const) assert.match(read(business, rules).problems.join('\n'), message)
})

test('made-up details are fine in a demonstration and refused in a real company', () => {
  assert.deepEqual(read(DEMO).problems, [])
  const real = read({ ...DEMO, demo: false }).problems.join('\n')
  for (const key of ['phone', 'whatsapp', 'email', 'payments.paybill', 'payments.bankName', 'payments.bankAccountNumber']) assert.match(real, new RegExp(`${key}: ".+" is still the made-up value`))
  assert.deepEqual(read({ payments: { ...BUSINESS.payments, bankAccountNumber: '01100000001234' } }).problems, [], 'a real account number may have many zeros')
  assert.match(read({}, {}, { MPESA_PAYBILL: '000000' }).problems.join(), /^\.env, MPESA_PAYBILL: "000000" is still/)
})

test('payment details in .env replace the whole block, so two accounts never mix', () => {
  const { business, problems } = read(DEMO, {}, { MPESA_PAYBILL: '333333' })
  assert.deepEqual(problems, [])
  assert.deepEqual(business.payments, { paybill: '333333', bankName: '', bankBranch: '', bankAccountName: '', bankAccountNumber: '', bankSwift: '' })
  assert.match(read({}, {}, { BANK_SWIFT: 'nope' }).problems.join(), /^\.env, BANK_SWIFT: A SWIFT code/)
})

test('an old .env line that says something else stops the server, and one that agrees does not', () => {
  assert.deepEqual(read({}, {}, { COMPANY_NAME: 'Test Plant Hire', COMPANY_PHONE: '', HOLD_HOURS: '48', TERMS_VERSION: 'DL-2026.2' }).problems, [])
  const { problems } = read({}, {}, { COMPANY_NAME: 'Other Ltd', HOLD_HOURS: '24', TERMS_VERSION: 'DL-2026.3' })
  assert.deepEqual(problems.map((p) => p.split(':')[0]), ['.env, COMPANY_NAME', '.env, HOLD_HOURS', '.env, TERMS_VERSION'])
})

test('the website gets contacts without payment details, and a demonstration never calls anyone', async () => {
  const { business } = settings
  const real = settings.publicSite()
  assert.deepEqual([real.business.phoneLink, real.business.demoNote, real.rules], ['tel:+254722111222', null, { minHireMonths: 1, maxHireMonths: 36, minHireDays: 1, maxHireDays: 29 }])
  assert.match(real.business.whatsappLink!, /^https:\/\/wa\.me\/254722111222\?/)
  assert.ok(!/222222|1234567890|Test Bank/.test(JSON.stringify(real)))
  Object.assign(business, DEMO)
  try {
    const demo = settings.publicSite().business
    assert.deepEqual([demo.phone, demo.phoneLink], ['0700 000 000', null])
    assert.match(demo.whatsappLink!, /^https:\/\/wa\.me\/\?/)
    assert.match(demo.demoNote!, /not real/)
    Object.assign(business, { phone: '', whatsapp: '' })
    assert.deepEqual([settings.publicSite().business.phoneLink, settings.publicSite().business.whatsappLink], [null, null])
  } finally {
    Object.assign(business, BUSINESS)
  }
})

test('a rule that the live agreement contradicts is pointed out, with its clause', async () => {
  const { disagreements } = await import('../src/lib/rule-check')
  const { readAgreementFiles } = await import('../src/lib/agreement-files')
  const files = readAgreementFiles(join(__dirname, 'fixtures/agreements'))
  const about = (version: string, over: object) => disagreements(files.find((f) => f.version === version)!.file!.terms, { ...settings.rules, deliveryBasis: 'ROUND_TRIP', ...over }).join('\n')
  for (const version of ['DL-2026.2', 'DL-2026.3']) assert.equal(about(version, {}), '')
  assert.match(about('DL-2026.2', { deliveryBasis: 'ONE_WAY' }), /^DL-2026\.2 clause 7\.1 says "Transport to and from the site"/)
  assert.match(about('DL-2026.2', { vatRate: 0.18 }), /clause 2\.1 says "VAT at 16%", but in content\/rules\.ts vatRate is 18%/)
  assert.match(about('DL-2026.2', { minHireMonths: 2 }), /clause 1\.2 /)
  assert.match(about('DL-2026.2', { serviceIntervalHours: 500 }), /clause 4\.2 /)
  assert.equal(about('DL-2026.2', { breakdownCreditDivisor: 26 }), '', 'the live agreement does not mention it')
  assert.match(about('DL-2026.3', { breakdownCreditDivisor: 26 }), /clause 5\.3 /)
})

test('the active content agreement aligns cleanly with content/rules.ts', async () => {
  const { disagreements } = await import('../src/lib/rule-check')
  const { readAgreementFiles } = await import('../src/lib/agreement-files')
  const { rules: writtenRules } = await import('../content/rules')
  assert.equal(writtenRules.liveAgreement, 'DL-2026.3')
  assert.equal(writtenRules.deliveryBasis, 'ONE_WAY')
  const files = readAgreementFiles(join(__dirname, '../content/agreements'))
  const live = files.find((f) => f.version === 'DL-2026.3')!.file!.terms
  assert.deepEqual(disagreements(live, { ...settings.rules, ...writtenRules } as typeof settings.rules), [])
  assert.match(disagreements(live, { ...settings.rules, ...writtenRules, deliveryBasis: 'ROUND_TRIP' } as typeof settings.rules).join('\n'), /^DL-2026\.3 clause 8\.1 says "One-way delivery to the site"/)
})
