import { readdirSync, readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { Client } from 'pg'

/**
 * Tests rebuild the database from the migration files, so they need a throwaway one:
 *   createdb logistics_test
 *   TEST_DATABASE_URL=postgresql://localhost:5432/logistics_test npm test
 */
const url = process.env.TEST_DATABASE_URL
if (!url || !/test/i.test(new URL(url).pathname) || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
  console.error('Set TEST_DATABASE_URL to a local database whose name contains "test". Tests erase it.')
  process.exit(1)
}

Object.assign(process.env, {
  DATABASE_URL: url,
  JWT_SECRET: 'test-secret-that-is-long-enough-000000',
  PUBLIC_SITE_URL: 'https://example.co.ke',
  AGREEMENTS_DIR: join(__dirname, 'fixtures/agreements'),
  STAFF_NOTIFICATION_EMAIL: 'ops@example.com',
  // Blank on purpose: dotenv will not overwrite them, so a real key in .env can never be used by a test.
  RESEND_API_KEY: '',
  AT_API_KEY: '',
  AT_USERNAME: '',
  STAFF_NOTIFICATION_PHONE: '',
  ...Object.fromEntries(['MPESA_PAYBILL', 'BANK_NAME', 'BANK_BRANCH', 'BANK_ACCOUNT_NAME', 'BANK_ACCOUNT_NUMBER', 'BANK_SWIFT', 'COMPANY_NAME', 'COMPANY_PHONE', 'COMPANY_EMAIL', 'COMPANY_YARD', 'HOLD_HOURS', 'TERMS_VERSION'].map((name) => [name, ''])),
})
console.log = () => {}

const MIGRATIONS = join(__dirname, '../prisma/migrations')

export async function query<T extends object = Record<string, unknown>>(sql: string, params?: unknown[]) {
  const client = new Client({ connectionString: url })
  await client.connect()
  try {
    return (await client.query<T>(sql, params)).rows
  } finally {
    await client.end()
  }
}

/** Applies migrations [from, to) as single batches, exactly as `prisma migrate deploy` does. */
export async function migrate(from = 0, to = 99) {
  const names = readdirSync(MIGRATIONS).filter((n) => /^\d/.test(n)).sort().slice(from, to)
  for (const name of names) await query(readFileSync(join(MIGRATIONS, name, 'migration.sql'), 'utf8'))
}
export const resetDatabase = () => query('DROP SCHEMA IF EXISTS legacy_freight CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;')

/** What every test is written against, whatever content/ says today, so that editing it never breaks them. */
export const RULES = {
  liveAgreement: 'DL-2026.2', vatRate: 0.16, deliveryBasis: 'ONE_WAY' as const, breakdownCreditDivisor: 30,
  minHireMonths: 1, maxHireMonths: 36, minHireDays: 1, maxHireDays: 29, maxMachinesPerRequest: 10, startWithinMonths: 12, holdHours: 48, reminderDays: 7,
  serviceIntervalHours: 250, lowBedTypes: ['EARTHMOVING', 'HEAVY_EXCAVATION'] as ('EARTHMOVING' | 'HEAVY_EXCAVATION' | 'HEAVY_HAULAGE')[], mpesaLimitsKes: { perPayment: 250_000, perDay: 500_000 },
}
export const BUSINESS = {
  demo: false, name: 'Test Plant Hire', phone: '0722 111 222', whatsapp: '0722 111 222', email: 'hire@test.co.ke', yard: 'Syokimau', town: 'Syokimau', region: 'Nairobi', hours: '', mapUrl: '', heroPhoto: '', referencePrefix: 'LGS',
  payments: { paybill: '222222', bankName: 'Test Bank', bankBranch: '', bankAccountName: '', bankAccountNumber: '1234567890', bankSwift: '' },
}

export const COPY = {
  delivery: {
    ONE_WAY: { term: 'one-way delivery', lowBedTerm: 'one-way low-bed delivery', note: 'Return collection at the end of the hire is quoted separately.' },
    ROUND_TRIP: { term: 'delivery and collection', lowBedTerm: 'low-bed delivery and collection', note: '' },
  },
  labels: {
    machineTypes: { LIGHT_COMMERCIAL: 'Pickups', MEDIUM_CARGO: 'Cargo trucks', HEAVY_HAULAGE: 'Tippers', EARTHMOVING: 'Backhoe loaders', HEAVY_EXCAVATION: 'Excavators' },
    statuses: { PENDING_REVIEW: 'Pending review', QUOTED: 'Quoted', APPROVED: 'Approved', PAID: 'Paid', ACTIVE: 'Active', OVERDUE: 'Overdue', COMPLETED: 'Completed', REJECTED: 'Rejected', CANCELLED: 'Cancelled' },
    progress: ['Requested', 'Quoted', 'Reserved', 'Paid', 'On site', 'Returned'],
  },
}

/** Puts the test values in place. Returns the live objects, for tests that change one. */
export async function fixSettings() {
  const { rules, business, copy, showcase } = await import('../src/settings')
  Object.assign(showcase, { deployments: [], testimonials: [], yard: [], machines: {} })
  // Copied, so that a test may change a word without changing it for the next one.
  return { rules: Object.assign(rules, structuredClone(RULES)), business: Object.assign(business, structuredClone(BUSINESS)), copy: Object.assign(copy, structuredClone(COPY)), showcase }
}

export async function startApp() {
  await fixSettings()
  const { createApp } = await import('../src/app')
  const server = createApp().listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  let visitor = 0
  async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(base + path, {
      method,
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': `10.0.${Math.floor(visitor / 250)}.${(visitor++ % 250) + 1}`,
        ...headers,
      },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, body: (await res.json()) as any }
  }
  return { base, call, stop: () => new Promise((resolve) => server.close(resolve)) }
}
