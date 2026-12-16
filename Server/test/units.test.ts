import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addMonths, nairobiDay, parseNairobiDay } from '../src/lib/dates'
import { normalizeKenyanPhone } from '../src/lib/phone'
import { calculateQuote, upfrontDue } from '../src/lib/pricing'
import { poolConfig } from '../src/lib/prisma-config'

test('phone numbers become +254', () => {
  for (const input of ['0712345678', '712345678', '254712345678', '+254712345678', '0712 345 678', '(0712) 345-678']) {
    assert.equal(normalizeKenyanPhone(input), '+254712345678', input)
  }
  assert.equal(normalizeKenyanPhone('0110 123 456'), '+254110123456')
  for (const bad of ['', '0812345678', '071234567', '07123456789', '+15551234567', '+2540712345678']) assert.equal(normalizeKenyanPhone(bad), null, bad)
})

test("Kamau's quote adds up", () => {
  const input = { monthlyRate: 720_000, months: 3, mobilizationFee: 40_000 }
  assert.deepEqual(calculateQuote({ ...input, applyVat: false }), { rental: 2_160_000, subtotal: 2_200_000, vatAmount: null, total: 2_200_000 })
  assert.deepEqual(calculateQuote({ ...input, applyVat: true }), { rental: 2_160_000, subtotal: 2_200_000, vatAmount: 352_000, total: 2_552_000 })
  assert.equal(upfrontDue({ monthlyRateSnapshot: 720_000, mobilizationFee: 40_000, vatAmount: null }), 760_000)
  assert.equal(upfrontDue({ monthlyRateSnapshot: 720_000, mobilizationFee: 40_000, vatAmount: 352_000 }), 881_600)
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
