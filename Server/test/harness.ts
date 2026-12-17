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
  MPESA_PAYBILL: '000000',
  TERMS_VERSION: 'DL-2026.2',
  AGREEMENTS_DIR: join(__dirname, 'fixtures/agreements'),
  STAFF_NOTIFICATION_EMAIL: 'ops@example.com',
  // Blank on purpose: dotenv will not overwrite them, so a real key in .env can never be used by a test.
  RESEND_API_KEY: '',
  AT_API_KEY: '',
  AT_USERNAME: '',
  STAFF_NOTIFICATION_PHONE: '',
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

/** The rules every test is written against, whatever src/lib/rules.ts says today. */
export const RULES = { vatRate: 0.16, deliveryBasis: 'ONE_WAY', breakdownCreditDivisor: 30 } as const

export async function startApp() {
  Object.assign((await import('../src/lib/rules')).rules, RULES)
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
