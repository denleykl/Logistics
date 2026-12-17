import { z } from 'zod'
import { business as writtenBusiness } from '../content/business'
import { rules as writtenRules } from '../content/rules'
import { normalizeKenyanPhone } from './lib/phone'

/**
 * Server/content/, checked. Everything that needs a business detail or a rule gets it from here: billing,
 * validation, emails and SMS directly, and the website and PDFs through GET /api/site.
 * Keys, addresses and everything else about this one installation are in config.ts.
 */
const optional = (check: (value: string) => boolean, message: string) => z.string().trim().refine((v) => v === '' || check(v), message)
const whole = (min: number, max: number) => z.number().int('Use a whole number.').min(min, `Use at least ${min}.`).max(max, `Use ${max} at most.`)
const link = optional((v) => /^https:\/\/\S+$/.test(v) && URL.canParse(v), "Use a full https:// address, or '' to leave it out.")
/** A landline is fine for calls. 0712 345 678, 020 234 5678 or +254... */
const toDial = (phone: string) => /^(?:\+?254|0)(\d{8,9})$/.exec(phone.replace(/[\s\-()]/g, ''))?.[1] ?? null

const paymentsSchema = z.object({
  paybill: optional((v) => /^\d{5,7}$/.test(v), "A Paybill number has 5 to 7 digits. Use '' to leave it out."),
  bankName: z.string().trim(), bankBranch: z.string().trim(), bankAccountName: z.string().trim(),
  bankAccountNumber: optional((v) => /^[\d\s-]{6,30}$/.test(v), "This does not look like an account number. Use '' to leave it out."),
  bankSwift: optional((v) => /^[A-Z0-9]{8}([A-Z0-9]{3})?$/.test(v), "A SWIFT code has 8 or 11 capital letters and digits. Use '' to leave it out."),
}).strict()

const businessSchema = z.object({
  demo: z.boolean(),
  name: z.string().trim().min(1, 'The business needs a name.').max(40, 'Use 40 characters at most, so that SMS stay short.'),
  phone: optional((v) => toDial(v) !== null, "Use a Kenyan number like '0712 345 678', or '' to leave it out."),
  whatsapp: optional((v) => normalizeKenyanPhone(v) !== null, "Use a Kenyan mobile number like '0712 345 678', or '' to leave it out."),
  email: optional((v) => z.email().safeParse(v).success, "This is not an email address. Use '' to leave it out."),
  yard: z.string().trim(), hours: z.string().trim(),
  mapUrl: link, heroPhoto: link,
  referencePrefix: z.string().regex(/^[A-Z]{2,5}$/, 'Use 2 to 5 capital letters.'),
  payments: paymentsSchema,
}).strict()

const type = z.enum(['LIGHT_COMMERCIAL', 'MEDIUM_CARGO', 'HEAVY_HAULAGE', 'EARTHMOVING', 'HEAVY_EXCAVATION'])
const rulesSchema = z.object({
  liveAgreement: z.string().min(1, 'Name a file in agreements/.'),
  vatRate: z.number().gt(0, 'Write 16% as 0.16.').lt(1, 'Write 16% as 0.16.'),
  deliveryBasis: z.enum(['ONE_WAY', 'ROUND_TRIP'], { error: "Use 'ONE_WAY' or 'ROUND_TRIP'." }),
  breakdownCreditDivisor: whole(1, 31),
  minHireMonths: whole(1, 60), maxHireMonths: whole(1, 60),
  maxMachinesPerRequest: whole(1, 50),
  startWithinMonths: whole(1, 36),
  holdHours: whole(1, 720),
  reminderDays: whole(1, 28),
  serviceIntervalHours: whole(50, 2000),
  lowBedTypes: z.array(type),
  usualMonthlyRates: z.record(type, z.tuple([z.number().positive(), z.number().positive()])),
  mpesaLimitsKes: z.object({ perPayment: whole(1, 100_000_000), perDay: whole(1, 100_000_000) }).strict(),
}).strict().refine((r) => r.maxHireMonths >= r.minHireMonths, { path: ['maxHireMonths'], message: 'This must not be shorter than minHireMonths.' })

export type Business = z.infer<typeof businessSchema>
export type Rules = z.infer<typeof rulesSchema>
export type PaymentDetails = z.infer<typeof paymentsSchema>

/** 0700 000 000, 000000, hire@example.com: fine in a demonstration, and never in a real company. */
const isMadeUp = (value: string) => /^(254|0)?7?0+$/.test(value.replace(/[\s\-+]/g, '')) || /@example\./.test(value) || /\bdemo\b/i.test(value)

const problemsIn = (error: z.ZodError | undefined) => (error?.issues ?? []).map((i) => `${i.path.join('.') || 'the file'}: ${i.code === 'unrecognized_keys' ? `there is no setting called ${i.keys.join(', ')}. Check the spelling.` : i.message}`)

const ENV_NAMES: Record<keyof PaymentDetails, string> = {
  paybill: 'MPESA_PAYBILL', bankName: 'BANK_NAME', bankBranch: 'BANK_BRANCH', bankAccountName: 'BANK_ACCOUNT_NAME', bankAccountNumber: 'BANK_ACCOUNT_NUMBER', bankSwift: 'BANK_SWIFT',
}

/** Payment details from Server/.env replace the ones in business.ts all together, so real and made-up ones never mix. */
function paymentsFrom(env: NodeJS.ProcessEnv): PaymentDetails | null {
  const details = Object.fromEntries(Object.entries(ENV_NAMES).map(([key, name]) => [key, env[name]?.trim() ?? ''])) as PaymentDetails
  return Object.values(details).some(Boolean) ? details : null
}

/** Settings that used to be in Server/.env. One that still says something different must not be dropped in silence. */
const MOVED: [name: string, where: string, now: (b: Business, r: Rules) => string][] = [
  ['COMPANY_NAME', 'name in content/business.ts', (b) => b.name],
  ['COMPANY_PHONE', 'phone in content/business.ts', (b) => b.phone],
  ['COMPANY_EMAIL', 'email in content/business.ts', (b) => b.email],
  ['COMPANY_YARD', 'yard in content/business.ts', (b) => b.yard],
  ['HOLD_HOURS', 'holdHours in content/rules.ts', (_, r) => String(r.holdHours)],
  ['TERMS_VERSION', 'liveAgreement in content/rules.ts', (_, r) => r.liveAgreement],
]

/** Checks the two files against each other, against .env, and against common mistakes. Exported for tests. */
export function readSettings(rawBusiness: unknown, rawRules: unknown, env: NodeJS.ProcessEnv): { business: Business; rules: Rules; problems: string[] } {
  const b = businessSchema.safeParse(rawBusiness)
  const r = rulesSchema.safeParse(rawRules)
  const problems = [
    ...problemsIn(b.error).map((p) => `content/business.ts, ${p}`),
    ...problemsIn(r.error).map((p) => `content/rules.ts, ${p}`),
  ]
  if (!b.success || !r.success) return { business: rawBusiness as Business, rules: rawRules as Rules, problems }

  const fromEnv = paymentsFrom(env)
  const checked = paymentsSchema.safeParse(fromEnv ?? b.data.payments)
  problems.push(...(checked.error?.issues ?? []).map((i) => `.env, ${ENV_NAMES[i.path[0] as keyof PaymentDetails]}: ${i.message}`))
  const payments = checked.data ?? b.data.payments
  const business = { ...b.data, payments }

  if (!business.demo) {
    const { payments: pay, ...details } = business
    const leftOver = [...Object.entries(details), ...Object.entries(pay).map(([k, v]) => [fromEnv ? ENV_NAMES[k as keyof PaymentDetails] : `payments.${k}`, v] as const)].filter(([, v]) => typeof v === 'string' && isMadeUp(v))
    problems.push(...leftOver.map(([key, value]) => `${fromEnv && Object.values(ENV_NAMES).includes(key) ? '.env' : 'content/business.ts'}, ${key}: "${value}" is still the made-up value. Put your own, or '' to leave it out. (demo is false, so these must be real.)`))
  }
  for (const [name, where, now] of MOVED) {
    const old = env[name]?.trim()
    const current = now(business, r.data)
    if (old && old !== current) problems.push(`.env, ${name}: this has moved to ${where}, which says "${current}". Put the value you want there, and delete ${name} from .env.`)
  }
  return { business, rules: r.data, problems }
}

const settings = readSettings(writtenBusiness, writtenRules, process.env)
if (settings.problems.length) {
  console.error(`\nThe server cannot start. Fix these in Server/:\n${settings.problems.map((p) => `  - ${p}`).join('\n')}\n`)
  process.exit(1)
}
export const { business, rules } = settings

export const DEMO_NOTE = 'This is a demonstration. The contact and payment details are not real, so please do not call or send money.'

/** What the website may know. Payment details are not here: they are given only with a booking that can be paid. */
export function publicSite() {
  const { demo, name, phone, whatsapp, email, yard, hours, mapUrl, heroPhoto, referencePrefix } = business
  const mobile = whatsapp && normalizeKenyanPhone(whatsapp)!.slice(1)
  const hello = encodeURIComponent('Hello, I would like to ask about hiring a machine.')
  return {
    business: {
      name, phone, email, yard, hours, mapUrl, heroPhoto,
      // Someone may own the made-up number. A demonstration shows it and never calls it.
      phoneLink: phone && !demo ? `tel:+254${toDial(phone)}` : null,
      whatsappLink: mobile ? `https://wa.me/${demo ? '' : mobile}?text=${hello}` : null,
      demoNote: demo ? DEMO_NOTE : null,
      exampleReference: `${referencePrefix}-2026-0418`,
    },
    rules: { minHireMonths: rules.minHireMonths, maxHireMonths: rules.maxHireMonths },
  }
}
