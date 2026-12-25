import 'dotenv/config'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from 'pg'
import { poolConfig } from '../lib/prisma-config'

/**
 * npm run db:doctor
 *
 * Read-only. Looks at what is really in the database, compares it with the migration history, and
 * prints the exact commands that bring the two back in line.
 */
const MIGRATIONS = readdirSync(join(__dirname, '../../prisma/migrations')).filter((name) => /^\d{14}_/.test(name)).sort()
const [INIT, LEASING, DRY_LEASE, INQUIRIES, ITEMS, FIELD_WORK, AGREEMENTS, DELIVERY_LABEL, REVISIONS, THREADS, PHASE1, PHASE2A, PHASE2B, PHASE3] = MIGRATIONS

/** Columns that exist only after each migration. */
const FINGERPRINTS: [migration: string, columns: string[]][] = [
  [PHASE3, ['FleetItem.dailyRateKes', 'BookingItem.leaseUnit', 'BookingItem.duration', 'BookingItem.dailyRateSnapshot']],
  [PHASE2B, ['BookingItem.holdoverDays', 'BookingItem.holdoverFeeKes', 'BookingItem.holdoverWaiveReason']],
  [PHASE2A, ['Refund.mpesaOrBankRef', 'Refund.refundedAt', 'Refund.etimsCreditNoteRef', 'Payment.paidAt', 'Booking.etimsInvoiceRef', 'BreakdownLog.etimsCreditNoteRef']],
  [PHASE1, ['Booking.holdExpiryAlertSentAt', 'FleetItem.insuranceExpiryAlertSentAt', 'FleetItem.ntsaExpiryAlertSentAt', 'FleetOutage.source', 'FleetOutage.endedAt']],
  [THREADS, ['BookingMessage.author', 'BookingMessage.revisionId']],
  [REVISIONS, ['QuoteRevision.snapshot', 'Booking.clientType', 'Booking.quoteOutdatedAt', 'Booking.declinedByClientAt']],
  [DELIVERY_LABEL, ['BookingItem.deliveryLabel']],
  [AGREEMENTS, ['AgreementVersion.contentHash', 'Booking.vatRate', 'Booking.deliveryBasis', 'Booking.breakdownCreditDivisor']],
  [FIELD_WORK, ['BookingItem.paidThroughDate', 'BreakdownLog.resolvedAt', 'SwappedUnit.onSiteTo']],
  [ITEMS, ['BookingItem.fleetItemId', 'BookingItem.removedAt', 'Booking.vatEnabled']],
  [INQUIRIES, ['Inquiry.handledAt']],
  [DRY_LEASE, ['FleetItem.registrationOrAssetCode', 'Booking.termsVersion', 'Payment.mpesaOrBankRef', 'AuditLog.action', 'StaffUser.isActive', 'ReferenceCounter.lastValue']],
  [LEASING, ['Booking.referenceCode', 'Booking.leaseMonths', 'Booking.heldFromStatus', 'Vehicle.monthlyRate', 'Vehicle.category', 'Driver.status', 'PaymentTransaction.transactionCode', 'ActivityLog.action', 'NotificationLog.event', 'BookingStatusHistory.from']],
  [INIT, ['Booking.customerName', 'Vehicle.plate', 'Driver.name', 'StaffUser.passwordHash']],
]

const heading = (text: string) => console.log(`\n${text}`)
const step = (text: string) => console.log(`    ${text}`)
const deploy = () => {
  step('npm run db:migrate')
  step('npm run db:seed')
}

function checkUrls(): string | null {
  const { DATABASE_URL: app, DIRECT_URL: direct } = process.env
  for (const [name, value] of [['DATABASE_URL', app], ['DIRECT_URL', direct]] as const) {
    if (!value || !URL.canParse(value)) {
      heading(`${name} is missing or is not a valid URL. Special characters in the password must be percent-encoded.`)
      return null
    }
  }
  const [a, d] = [new URL(app!), new URL(direct!)]
  console.log(`DATABASE_URL  ${a.hostname}:${a.port || 5432}\nDIRECT_URL    ${d.hostname}:${d.port || 5432}`)
  if (d.port === '6543') {
    heading('DIRECT_URL points at port 6543, the transaction pooler. Migrations hang or fail there. Use the same address with port 5432.')
    return null
  }
  return direct!
}

async function main() {
  const url = checkUrls()
  if (!url) return

  const db = new Client(poolConfig(url, process.env.DATABASE_CA_CERT))
  await db.connect()
  try {
    const columns = new Set(
      (await db.query<{ c: string }>(`select table_name || '.' || column_name as c from information_schema.columns where table_schema = 'public'`)).rows.map((r) => r.c),
    )
    const hasHistory = columns.has('_prisma_migrations.migration_name')
    const history = hasHistory
      ? (await db.query<{ migration_name: string; done: boolean }>(`select migration_name, finished_at is not null as done from _prisma_migrations where rolled_back_at is null`)).rows
      : []
    const recorded = new Set(history.filter((r) => r.done).map((r) => r.migration_name))
    const failed = history.filter((r) => !r.done && !recorded.has(r.migration_name)).map((r) => r.migration_name)

    // What the tables themselves say, newest first.
    const actual = FINGERPRINTS.find(([, wanted]) => wanted.every((c) => columns.has(c)))?.[0] ?? null
    const reached = actual ? MIGRATIONS.slice(0, MIGRATIONS.indexOf(actual) + 1) : []
    // A newer migration whose columns are only partly there means something interrupted or bypassed it.
    const newer = FINGERPRINTS.slice(0, actual ? FINGERPRINTS.findIndex(([m]) => m === actual) : undefined)
    const partial = newer.find(([, wanted]) => wanted.some((c) => columns.has(c)))

    heading(`Tables match:    ${actual ?? 'none of the migrations'}`)
    console.log(`History records: ${recorded.size ? [...recorded].sort().join(', ') : 'nothing'}`)

    if (partial) {
      heading(`Some, but not all, of ${partial[0]} is present. These are missing:`)
      for (const c of partial[1].filter((c) => !columns.has(c))) step(c)
      heading('This database was changed by hand or by an interrupted `db push`, so no command is safe to suggest blindly.')
      console.log('If the data is disposable, rebuild it (this DELETES EVERYTHING in the public schema):')
      step('npx prisma migrate reset')
      console.log('Otherwise back it up, add the missing columns listed above, and run this again.')
      return
    }

    const fixes: string[] = failed.map((m) => `npx prisma migrate resolve --rolled-back ${m}`)
    const unrecorded = reached.filter((m) => !recorded.has(m))
    const phantom = [...recorded].filter((m) => MIGRATIONS.includes(m) && !reached.includes(m))

    // Verify database-level hardening artifacts that column fingerprints alone cannot confirm.
    const issues: { label: string; repair: string[] }[] = []
    if (reached.includes(PHASE1)) {
      const outageIdx = await db.query(`select 1 from pg_indexes where schemaname = 'public' and tablename = 'FleetOutage' and indexname = 'FleetOutage_one_open_per_fleet_item'`)
      if (!outageIdx.rowCount) {
        issues.push({
          label: 'Missing partial unique index FleetOutage_one_open_per_fleet_item on FleetOutage.',
          repair: [
            'Copy and run from prisma/migrations/20261223090000_phase1_compliance_holds_outages/migration.sql:',
            'CREATE UNIQUE INDEX "FleetOutage_one_open_per_fleet_item" ON "FleetOutage" ("fleetItemId") WHERE "endedAt" IS NULL;',
          ],
        })
      }
      const outageRls = await db.query<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relname = 'FleetOutage'`)
      if (!outageRls.rows[0]?.relrowsecurity) {
        issues.push({
          label: 'Row Level Security (RLS) is NOT enabled on FleetOutage.',
          repair: ['ALTER TABLE "FleetOutage" ENABLE ROW LEVEL SECURITY;'],
        })
      }
      const missingOutages = await db.query<{ id: string; registrationOrAssetCode: string }>(
        `select f."id", f."registrationOrAssetCode"
         from "FleetItem" f
         where (f."isBlacklisted" = true or f."blacklistedAt" is not null)
           and not exists (
             select 1 from "FleetOutage" o where o."fleetItemId" = f."id" and o."endedAt" is null
           )
         order by f."registrationOrAssetCode"`,
      )
      if (missingOutages.rowCount) {
        issues.push({
          label: `${missingOutages.rowCount} blacklisted FleetItem row(s) are missing an open FleetOutage record: ${missingOutages.rows.map((r) => r.registrationOrAssetCode).join(', ')}.`,
          repair: [
            'Run this backfill SQL in the Supabase SQL editor:',
            'INSERT INTO "FleetOutage" ("id", "fleetItemId", "reason", "source", "startedAt")',
            `SELECT gen_random_uuid()::text, f."id", COALESCE(NULLIF(btrim(f."blacklistReason"), ''), 'Blacklisted prior to outage tracking'), 'MANUAL_BLACKLIST'::"FleetOutageSource", COALESCE(f."blacklistedAt", f."updatedAt", now())`,
            'FROM "FleetItem" f',
            'WHERE (f."isBlacklisted" = true OR f."blacklistedAt" IS NOT NULL)',
            '  AND NOT EXISTS (SELECT 1 FROM "FleetOutage" o WHERE o."fleetItemId" = f."id" AND o."endedAt" IS NULL);',
          ],
        })
      }
    }
    if (reached.includes(PHASE2A)) {
      const refundRls = await db.query<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relname = 'Refund'`)
      if (!refundRls.rows[0]?.relrowsecurity) {
        issues.push({
          label: 'Row Level Security (RLS) is NOT enabled on Refund.',
          repair: ['ALTER TABLE "Refund" ENABLE ROW LEVEL SECURITY;'],
        })
      }
    }
    if (reached.includes(PHASE2B)) {
      const checks = await db.query<{ conname: string }>(
        `select conname from pg_constraint where conrelid = 'public."BookingItem"'::regclass and conname in ('BookingItem_holdoverDays_nonnegative', 'BookingItem_holdoverFeeKes_nonnegative')`,
      )
      const found = new Set(checks.rows.map((r) => r.conname))
      if (!found.has('BookingItem_holdoverDays_nonnegative')) {
        issues.push({
          label: 'Missing CHECK constraint BookingItem_holdoverDays_nonnegative on BookingItem.',
          repair: ['ALTER TABLE "BookingItem" ADD CONSTRAINT "BookingItem_holdoverDays_nonnegative" CHECK ("holdoverDays" >= 0);'],
        })
      }
      if (!found.has('BookingItem_holdoverFeeKes_nonnegative')) {
        issues.push({
          label: 'Missing CHECK constraint BookingItem_holdoverFeeKes_nonnegative on BookingItem.',
          repair: ['ALTER TABLE "BookingItem" ADD CONSTRAINT "BookingItem_holdoverFeeKes_nonnegative" CHECK ("holdoverFeeKes" >= 0);'],
        })
      }
    }
    if (reached.includes(PHASE3)) {
      const leaseUnitType = await db.query(`select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace where n.nspname = 'public' and t.typname = 'LeaseUnit'`)
      if (!leaseUnitType.rowCount) {
        issues.push({
          label: 'Missing enum type LeaseUnit.',
          repair: [`CREATE TYPE "LeaseUnit" AS ENUM ('MONTHS', 'DAYS');`],
        })
      }
      const fleetCheck = await db.query(
        `select 1 from pg_constraint where conrelid = 'public."FleetItem"'::regclass and conname = 'FleetItem_dailyRateKes_positive'`,
      )
      if (!fleetCheck.rowCount) {
        issues.push({
          label: 'Missing CHECK constraint FleetItem_dailyRateKes_positive on FleetItem.',
          repair: ['ALTER TABLE "FleetItem" ADD CONSTRAINT "FleetItem_dailyRateKes_positive" CHECK ("dailyRateKes" IS NULL OR "dailyRateKes" >= 1);'],
        })
      }
      const itemChecks = await db.query<{ conname: string }>(
        `select conname from pg_constraint where conrelid = 'public."BookingItem"'::regclass and conname in ('BookingItem_duration_positive', 'BookingItem_dailyRateSnapshot_positive')`,
      )
      const found = new Set(itemChecks.rows.map((r) => r.conname))
      if (!found.has('BookingItem_duration_positive')) {
        issues.push({
          label: 'Missing CHECK constraint BookingItem_duration_positive on BookingItem.',
          repair: ['ALTER TABLE "BookingItem" ADD CONSTRAINT "BookingItem_duration_positive" CHECK ("duration" >= 1);'],
        })
      }
      if (!found.has('BookingItem_dailyRateSnapshot_positive')) {
        issues.push({
          label: 'Missing CHECK constraint BookingItem_dailyRateSnapshot_positive on BookingItem.',
          repair: ['ALTER TABLE "BookingItem" ADD CONSTRAINT "BookingItem_dailyRateSnapshot_positive" CHECK ("dailyRateSnapshot" IS NULL OR "dailyRateSnapshot" >= 1);'],
        })
      }
    }
    if (issues.length) {
      heading('Required schema/data artifacts are missing. Do NOT run `migrate resolve --applied` until these are repaired:')
      for (const issue of issues) {
        step(`- ${issue.label}`)
        for (const line of issue.repair) step(`    ${line}`)
      }
      heading('After repairing them, run:')
      step('npm run db:doctor')
      return
    }

    if (phantom.length) {
      heading('The history says these were applied, but their tables and columns are not there:')
      phantom.forEach(step)
      console.log('Remove the false records in the Supabase SQL editor, then continue below:')
      step(`DELETE FROM "_prisma_migrations" WHERE migration_name IN (${phantom.map((m) => `'${m}'`).join(', ')});`)
    }
    if (unrecorded.length) fixes.push(...unrecorded.map((m) => `npx prisma migrate resolve --applied ${m}`))

    if (reached.length === MIGRATIONS.length && !fixes.length) {
      const { rowCount } = await db.query(`select 1 from pg_indexes where schemaname = 'public' and indexname = 'BookingItem_one_lock_per_fleet_item'`)
      if (!rowCount) {
        heading('The double-booking index is missing (it is not created by `db push`). Copy the CREATE UNIQUE INDEX statement from prisma/migrations/20261217090000_booking_items/migration.sql into the SQL editor and run it.')
        return
      }
      const locks = await db.query(`select 1 from pg_trigger where tgname in ('AgreementVersion_locked', 'AgreementVersion_not_emptied', 'Booking_accepted_agreement', 'QuoteRevision_kept')`)
      if (locks.rowCount !== 4) {
        heading('The locks on accepted agreements and quote versions are missing (they are not created by `db push`). Copy the CREATE FUNCTION and CREATE TRIGGER statements from prisma/migrations/20261219090000_agreements_and_quote_rules/migration.sql and 20261221090000_quote_revisions/migration.sql into the SQL editor and run them.')
        return
      }
      const staff = await db.query<{ n: number }>('select count(*)::int as n from "StaffUser" where "isActive"')
      heading(staff.rows[0].n ? 'Everything is up to date. Nothing to do.' : 'The schema is up to date, but there are no staff accounts. Run:')
      if (!staff.rows[0].n) step('npm run db:seed')
      return
    }
    heading('Run these in order:')
    fixes.forEach(step)
    if (reached.length < MIGRATIONS.length) deploy()
    else step('npm run db:doctor')
    return
  } finally {
    await db.end()
  }
}

main()
  .then(() => console.log(''))
  .catch((error: Error & { code?: string }) => {
    console.error(`\nCould not connect: ${error.message || error.code}\nCheck the host, password and that the Supabase project is not paused.\n`)
    process.exitCode = 1
  })
