import 'dotenv/config'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * What belongs to this one installation: addresses, keys and passwords, from Server/.env, checked once at
 * startup. Business details and rules are in content/ (see settings.ts).
 * A missing value stops the process with a message that says what to fix.
 */
const problems: string[] = []
const warnings: string[] = []

const read = (name: string) => process.env[name]?.trim() || undefined

function required(name: string, hint: string): string {
  const value = read(name)
  if (!value) problems.push(`${name} is not set. ${hint}`)
  return value ?? ''
}

function integer(name: string, fallback: number, min = 1): number {
  const raw = read(name)
  if (!raw) return fallback
  const value = Number(raw)
  if (!Number.isInteger(value) || value < min) {
    problems.push(`${name} must be a whole number of at least ${min} (got "${raw}").`)
    return fallback
  }
  return value
}

/** Server/, wherever this file runs from: src/ while developing, dist/src/ after a build. Agreements are always read from here. */
function serverFolder(from = __dirname): string {
  return existsSync(join(from, 'package.json')) ? from : serverFolder(dirname(from))
}

const isProduction = process.env.NODE_ENV === 'production'

const jwtSecret = required('JWT_SECRET', 'Generate one with `openssl rand -hex 32` and put the same value in client/.env.local.')
if (jwtSecret.startsWith('replace-with')) problems.push('JWT_SECRET still has the placeholder value from .env.example.')
else if (jwtSecret && jwtSecret.length < 32) warnings.push('JWT_SECRET is short. Use at least 32 characters (`openssl rand -hex 32`).')

const clientOrigin = read('CLIENT_ORIGIN') ?? 'http://localhost:3000'

export const config = {
  isProduction,
  port: integer('PORT', 4000),
  databaseUrl: required('DATABASE_URL', 'Use the Supabase transaction pooler string (port 6543).'),
  databaseCaCert: read('DATABASE_CA_CERT'),
  jwtSecret,
  clientOrigin,
  publicSiteUrl: (read('PUBLIC_SITE_URL') ?? clientOrigin).replace(/\/+$/, ''),
  /** Tests point this at their own copies, so adding an agreement never breaks them. */
  agreementsDir: read('AGREEMENTS_DIR') ?? join(serverFolder(), 'content/agreements'),
  expirySweepMinutes: integer('EXPIRY_SWEEP_MINUTES', 15),

  email: {
    resendApiKey: read('RESEND_API_KEY'),
    /** An address alone gets the business name from content/business.ts in front of it. */
    from: read('EMAIL_FROM') ?? 'onboarding@resend.dev',
    staffInbox: read('STAFF_NOTIFICATION_EMAIL'),
  },
  sms: {
    username: read('AT_USERNAME'),
    apiKey: read('AT_API_KEY'),
    senderId: read('AT_SENDER_ID'),
    staffPhone: read('STAFF_NOTIFICATION_PHONE'),
  },
} as const

if (isProduction) {
  if (!config.email.resendApiKey) warnings.push('RESEND_API_KEY is not set: emails are only written to this log.')
  if (!config.sms.apiKey) warnings.push('AT_API_KEY is not set: SMS are only written to this log.')
  if (!config.email.staffInbox) warnings.push('STAFF_NOTIFICATION_EMAIL is not set: staff will not be alerted to new requests or overdue leases.')
}

if (problems.length) {
  console.error(`\nThe server cannot start. Fix Server/.env:\n${problems.map((p) => `  - ${p}`).join('\n')}\n`)
  process.exit(1)
}
for (const warning of warnings) console.warn(`[config] ${warning}`)
