import { z } from 'zod'
import { brand as writtenBrand } from '../content/brand'
import { business as writtenBusiness } from '../content/business'
import { copy as writtenCopy } from '../content/copy'
import { rules as writtenRules } from '../content/rules'
import { showcase as writtenShowcase } from '../content/showcase'
import { contrastProblems } from './lib/contrast'
import { fillCopy, unknownWords } from './lib/fill-copy'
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
  town: z.string().trim().min(1, 'The website needs this, as in "Based in Syokimau".'),
  region: z.string().trim().min(1, 'The website needs this, as in "truck hire in Nairobi".'),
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
  minHireDays: whole(1, 30), maxHireDays: whole(1, 30),
  maxMachinesPerRequest: whole(1, 50),
  startWithinMonths: whole(1, 36),
  holdHours: whole(1, 720),
  reminderDays: whole(1, 28),
  serviceIntervalHours: whole(50, 2000),
  lowBedTypes: z.array(type),
  usualMonthlyRates: z.record(type, z.tuple([z.number().positive(), z.number().positive()])),
  mpesaLimitsKes: z.object({ perPayment: whole(1, 100_000_000), perDay: whole(1, 100_000_000) }).strict(),
}).strict()
  .refine((r) => r.maxHireMonths >= r.minHireMonths, { path: ['maxHireMonths'], message: 'This must not be shorter than minHireMonths.' })
  .refine((r) => r.maxHireDays >= r.minHireDays, { path: ['maxHireDays'], message: 'This must not be shorter than minHireDays.' })

const text = z.string().trim().min(1, 'This needs some text.')
/** One sentence, or one for each kind of delivery. */
const line = z.union([text, z.object({ ONE_WAY: text, ROUND_TRIP: text }).strict()], { error: 'This needs some text, or a { ONE_WAY, ROUND_TRIP } pair.' })
const entries = z.array(z.object({ title: line, text: line }).strict()).min(1, 'Keep at least one.')
const deliveryWords = z.object({ term: text, lowBedTerm: text, note: z.string().trim() }).strict()
const copySchema = z.object({
  delivery: z.object({ ONE_WAY: deliveryWords, ROUND_TRIP: deliveryWords }).strict(),
  labels: z.object({
    machineTypes: z.record(type, text),
    statuses: z.record(z.enum(['PENDING_REVIEW', 'QUOTED', 'APPROVED', 'PAID', 'ACTIVE', 'OVERDUE', 'COMPLETED', 'REJECTED', 'CANCELLED']), text),
    progress: z.array(text).length(6, 'A booking has exactly 6 steps.'),
  }).strict(),
  whatsappGreeting: line, tagline: line,
  home: z.object({
    searchTitle: line, searchDescription: line, headline: line, introduction: z.array(line).min(1, 'Keep at least one.'), photoDescription: line, ratesNote: line,
    reasonsTitle: line, reasons: entries, stepsTitle: line, steps: entries,
    costsTitle: line, costs: z.array(z.object({ title: line, items: entries }).strict()).min(1, 'Keep at least one.'), shortestHire: line,
    callbackTitle: line, callbackText: line,
  }).strict(),
  fleet: z.object({ searchTitle: line, searchDescription: line, title: line, introduction: line, ratesNote: line }).strict(),
}).strict()

const colour = z.string().regex(/^#[0-9a-f]{6}$/i, 'Write the colour as #rrggbb, like #ffb000.')
const brandSchema = z.object({
  colours: z.object({
    accent: colour, accentPress: colour, accentText: colour, accentInk: colour, accentWash: colour,
    ink: colour, charcoal: colour, muted: colour, faint: colour, line: colour, fog: colour, paper: colour,
    good: colour, goodWash: colour, bad: colour, badWash: colour,
  }).strict(),
  mark: z.object({ size: z.number().positive(), path: z.string().regex(/^[Mm][\d\s,.a-zA-Z+-]+$/, 'Use the d="..." part of an SVG path.') }).strict(),
}).strict()

/** A file the website serves from Client/public/showcase/, or a full address. `kinds` are the file endings allowed. */
const media = (kinds: string) => optional(
  (v) => (/^https:\/\/\S+$/.test(v) && URL.canParse(v)) || new RegExp(`^/showcase/(?:[\\w-]+/)*[\\w-]+(?:\\.[\\w-]+)*\\.(?:${kinds})$`, 'i').test(v),
  `Use '/showcase/name.${kinds.split('|')[0]}' for a file in Client/public/showcase/, a full https:// address, or '' to leave it out. File names take letters, numbers and dashes, no spaces.`,
)
const photo = media('jpg|jpeg|png|webp|avif').default('')
const document = media('pdf|jpg|jpeg|png|webp').default('')
const maybe = (max: number) => z.string().trim().max(max, `Use ${max} characters at most.`).default('')
const short = (max: number) => text.max(max, `Use ${max} characters at most.`)
const showcaseSchema = z.object({
  deploymentsTitle: text,
  deployments: z.array(z.object({ title: short(100), place: short(80), period: maybe(40), machine: maybe(80), photo }).strict()).max(12, 'Keep the 12 best at most.'),
  testimonialsTitle: text,
  testimonials: z.array(z.object({ quote: short(400), name: short(80), role: maybe(80), company: maybe(100) }).strict()).max(6, 'Keep the 6 best at most.'),
  yardTitle: text,
  yard: z.array(z.object({ title: short(100), text: short(300), photo, document }).strict()).max(6, 'Keep 6 at most.'),
  machines: z.record(
    z.string().trim().min(2).transform((v) => v.toUpperCase().replace(/\s+/g, ' ')),
    z.object({ photo, year: whole(1970, 2100).optional(), operatingWeight: maybe(40), attachments: maybe(200), specSheet: document }).strict(),
  ),
}).strict()

export type ShowcaseInput = z.input<typeof showcaseSchema>
export type Showcase = z.output<typeof showcaseSchema>
export type Copy = z.infer<typeof copySchema>
export type Brand = z.infer<typeof brandSchema>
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

/** The text and the look. `warnings` are for a person to judge; `problems` stop the server. Exported for tests. */
export function readPresentation(rawCopy: unknown, rawBrand: unknown): { copy: Copy; brand: Brand; problems: string[]; warnings: string[] } {
  const c = copySchema.safeParse(rawCopy)
  const b = brandSchema.safeParse(rawBrand)
  return {
    copy: c.data ?? (rawCopy as Copy), brand: b.data ?? (rawBrand as Brand),
    problems: [
      ...problemsIn(c.error).map((p) => `content/copy.ts, ${p}`),
      ...(c.data ? unknownWords(c.data).map((word) => `content/copy.ts: {${word}} is not one of the words that can be filled in. They are listed at the top of the file.`) : []),
      ...problemsIn(b.error).map((p) => `content/brand.ts, ${p}`),
    ],
    warnings: b.data ? contrastProblems(b.data.colours) : [],
  }
}

/** Past jobs and proof. Exported for tests. */
export function readShowcase(raw: unknown): { showcase: Showcase; problems: string[] } {
  const s = showcaseSchema.safeParse(raw)
  return { showcase: s.data ?? (raw as Showcase), problems: problemsIn(s.error).map((p) => `content/showcase.ts, ${p}`) }
}

const settings = readSettings(writtenBusiness, writtenRules, process.env)
const presentation = readPresentation(writtenCopy, writtenBrand)
const proof = readShowcase(writtenShowcase)
const problems = [...settings.problems, ...presentation.problems, ...proof.problems]
if (problems.length) {
  console.error(`\nThe server cannot start. Fix these in Server/:\n${problems.map((p) => `  - ${p}`).join('\n')}\n`)
  process.exit(1)
}
for (const warning of presentation.warnings) console.warn(`[brand] ${warning}`)
export const { business, rules } = settings
export const { copy, brand } = presentation
export const { showcase } = proof

export const DEMO_NOTE = 'This is a demonstration. The contact and payment details are not real, so please do not call or send money.'

/** What the website may know. Payment details are not here: they are given only with a booking that can be paid. */
export function publicSite() {
  const { demo, name, phone, whatsapp, email, yard, hours, mapUrl, heroPhoto, referencePrefix } = business
  const mobile = whatsapp && normalizeKenyanPhone(whatsapp)!.slice(1)
  const { delivery, labels, whatsappGreeting, ...pages } = fillCopy(copy, business, rules)
  const hello = encodeURIComponent(whatsappGreeting)
  const { term, note } = delivery[rules.deliveryBasis]
  /** A part with nothing in it is null, and the website leaves it out. */
  const part = <T>(title: string, items: T[]) => (items.length ? { title, items } : null)
  return {
    business: {
      name, phone, email, yard, hours, mapUrl, heroPhoto,
      // Someone may own the made-up number. A demonstration shows it and never calls it.
      phoneLink: phone && !demo ? `tel:+254${toDial(phone)}` : null,
      whatsappLink: mobile ? `https://wa.me/${demo ? '' : mobile}?text=${hello}` : null,
      demoNote: demo ? DEMO_NOTE : null,
      exampleReference: `${referencePrefix}-2026-0418`,
    },
    rules: { minHireMonths: rules.minHireMonths, maxHireMonths: rules.maxHireMonths, minHireDays: rules.minHireDays, maxHireDays: rules.maxHireDays },
    /** For machines not quoted yet. A booking brings its own words. */
    delivery: { term, note: note || null },
    copy: pages,
    labels,
    brand,
    showcase: {
      deployments: part(showcase.deploymentsTitle, showcase.deployments),
      testimonials: part(showcase.testimonialsTitle, showcase.testimonials),
      yard: part(showcase.yardTitle, showcase.yard),
    },
  }
}
