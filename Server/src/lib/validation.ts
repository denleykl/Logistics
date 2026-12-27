import { z } from 'zod'
import { addMonths, inclusiveDays, nairobiDay, parseNairobiDay } from './dates'
import { rules } from '../settings'
import { normalizeAnyPhone } from './phone'

const text = (label: string, max: number, min = 2) =>
  z.string({ error: `${label} is required.` }).trim().min(min, `${label} is required.`).max(max, `${label} is too long (${max} characters at most).`)
const optionalText = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters.`).optional().transform((v) => v || undefined)
const MAX_KES = 100_000_000
const kes = (label: string, min = 0) =>
  z.number({ error: `${label} must be a number.` }).int(`${label} must be a whole number of shillings.`).min(min, `${label} must be at least KES ${min.toLocaleString('en-KE')}.`).max(MAX_KES, `${label} is too large.`)
const meterReading = z.number({ error: 'Enter the meter reading.' }).min(0, 'The meter reading cannot be negative.').max(10_000_000, 'That meter reading is too large.')
const reason = (label: string) => text(label, 500, 3)

/** P for companies, A for individuals, then 9 digits and a check letter. */
export const KRA_PIN = /^[AP]\d{9}[A-Z]$/

const startDate = z.string({ error: 'Choose a start date.' }).transform((value, ctx) => {
  const date = parseNairobiDay(value)
  const today = parseNairobiDay(nairobiDay())!
  if (!date) ctx.addIssue({ code: 'custom', message: 'Choose a start date.' })
  else if (date < today) ctx.addIssue({ code: 'custom', message: 'The start date cannot be in the past.' })
  else if (date > addMonths(today, rules.startWithinMonths)) ctx.addIssue({ code: 'custom', message: `Choose a start date within the next ${rules.startWithinMonths} months.` })
  else return date
  return z.NEVER
})

const months = (n: number) => `${n} ${n === 1 ? 'month' : 'months'}`
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`
/** Whole months, up to the one limit that a first hire and an extension share. */
const monthsField = (missing: string, least: () => number, tooFew: (least: string) => string, tooMany: (most: string) => string) =>
  z.number({ error: missing }).int('Use whole months.').superRefine((value, ctx) => {
    if (value < least()) ctx.addIssue({ code: 'custom', message: tooFew(months(least())) })
    if (value > rules.maxHireMonths) ctx.addIssue({ code: 'custom', message: tooMany(months(rules.maxHireMonths)) })
  })
const daysField = (missing: string, least: () => number, tooFew: (least: string) => string, tooMany: (most: string) => string) =>
  z.number({ error: missing }).int('Use whole days.').superRefine((value, ctx) => {
    if (value < least()) ctx.addIssue({ code: 'custom', message: tooFew(days(least())) })
    if (value > rules.maxHireDays) ctx.addIssue({ code: 'custom', message: tooMany(days(rules.maxHireDays)) })
  })
const hireLength = monthsField('Choose a lease duration.', () => rules.minHireMonths, (n) => `The minimum lease is ${n}.`, (n) => `For leases over ${n}, please contact us.`)
const id = (message: string) => z.string({ error: message }).min(1, message).max(60)

const quoteItemSchema = z
  .object({
    fleetItemId: id('Choose a machine.'),
    leaseUnit: z.enum(['MONTHS', 'DAYS'], { error: 'Choose months or days.' }).default('MONTHS'),
    startDate,
    endDate: z.string().optional(),
    durationMonths: z.number({ error: 'Choose a lease duration.' }).optional(),
    duration: z.number({ error: 'Choose a lease duration.' }).optional(),
  })
  .transform((item, ctx) => {
    if (item.leaseUnit === 'DAYS') {
      if (item.endDate !== undefined) {
        const end = parseNairobiDay(item.endDate)
        if (!end) {
          ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'Choose an end date.' })
          return z.NEVER
        }
        const span = inclusiveDays(item.startDate, end)
        if (span < 1) {
          ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'The end date cannot be before the start date.' })
          return z.NEVER
        }
        if (span < rules.minHireDays) {
          ctx.addIssue({ code: 'custom', path: ['endDate'], message: `The minimum daily hire is ${days(rules.minHireDays)}.` })
          return z.NEVER
        }
        if (span > rules.maxHireDays) {
          ctx.addIssue({ code: 'custom', path: ['endDate'], message: `Short-term hires run for ${days(rules.maxHireDays)} at most. Choose a monthly lease for longer hires.` })
          return z.NEVER
        }
        if (item.duration !== undefined && item.duration !== span) {
          ctx.addIssue({ code: 'custom', path: ['duration'], message: 'Duration does not match the selected start and end dates.' })
          return z.NEVER
        }
        return { fleetItemId: item.fleetItemId, leaseUnit: 'DAYS' as const, startDate: item.startDate, duration: span, durationMonths: 0 }
      }
      if (item.duration === undefined) {
        ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'Choose an end date.' })
        return z.NEVER
      }
      if (!Number.isInteger(item.duration)) {
        ctx.addIssue({ code: 'custom', path: ['duration'], message: 'Use whole days.' })
        return z.NEVER
      }
      if (item.duration < rules.minHireDays) {
        ctx.addIssue({ code: 'custom', path: ['duration'], message: `The minimum daily hire is ${days(rules.minHireDays)}.` })
        return z.NEVER
      }
      if (item.duration > rules.maxHireDays) {
        ctx.addIssue({ code: 'custom', path: ['duration'], message: `Short-term hires run for ${days(rules.maxHireDays)} at most. Choose a monthly lease for longer hires.` })
        return z.NEVER
      }
      return { fleetItemId: item.fleetItemId, leaseUnit: 'DAYS' as const, startDate: item.startDate, duration: item.duration, durationMonths: 0 }
    }

    const rawMonths = item.duration ?? item.durationMonths
    const checked = hireLength.safeParse(rawMonths)
    if (!checked.success) {
      for (const issue of checked.error.issues) {
        ctx.addIssue({ code: 'custom', path: ['durationMonths'], message: issue.message })
      }
      return z.NEVER
    }
    return { fleetItemId: item.fleetItemId, leaseUnit: 'MONTHS' as const, startDate: item.startDate, duration: checked.data, durationMonths: checked.data }
  })

export const quoteRequestSchema = z.object({
  /** Each machine has its own dates. The contact details are given once. */
  items: z
    .array(quoteItemSchema, { error: 'Choose at least one machine.' })
    .min(1, 'Choose at least one machine.')
    .superRefine((items, ctx) => {
      const most = rules.maxMachinesPerRequest
      if (items.length > most) ctx.addIssue({ code: 'custom', message: `For more than ${most} machines, please contact us and we will plan it with you.` })
    })
    .refine((items) => new Set(items.map((i) => i.fleetItemId)).size === items.length, 'The same machine is listed twice.'),
  clientName: text('Your name', 120),
  companyName: text('Company name', 160),
  clientEmail: z.string({ error: 'Email is required.' }).trim().toLowerCase().pipe(z.email('Enter a valid email address.').max(200)),
  clientPhone: z.string({ error: 'Phone number is required.' }).transform((value, ctx) => {
    const phone = normalizeAnyPhone(value)
    if (phone) return phone
    ctx.addIssue({ code: 'custom', message: 'Enter a mobile number like 0712 345 678, or +44 7911 123456 from outside Kenya.' })
    return z.NEVER
  }),
  siteLocation: text('Delivery site', 200, 3),
  termsAccepted: z.literal(true, { error: 'You must accept the Dry-Lease Terms & Conditions.' }),
  termsVersion: z.string({ error: 'Terms version is missing. Reload the page.' }).max(40),
})

export const inquirySchema = z.object({
  name: z.string({ error: 'Please tell us your name.' }).trim().min(2, 'Please tell us your name.').max(120, 'Please shorten your name a little.'),
  phone: z.string({ error: 'Add a number we can reach you on.' }).transform((value, ctx) => {
    const phone = normalizeAnyPhone(value)
    if (phone) return phone
    ctx.addIssue({ code: 'custom', message: 'That number does not look right. Try it like 0712 345 678.' })
    return z.NEVER
  }),
  message: z.string({ error: 'Tell us a little about the job.' }).trim().min(3, 'Tell us a little about the job.').max(1000, 'Keep this under 1,000 characters. We can cover the rest on the phone.'),
  /** Hidden on the page. People leave it empty and form-filling bots do not. */
  website: z.string().max(500).optional(),
})
export const listInquiriesSchema = z.object({ view: z.enum(['open', 'handled']).default('open') })
export const updateInquirySchema = z.object({ handled: z.boolean() })

export const loginSchema = z.object({
  email: z.string({ error: 'Enter your email.' }).trim().toLowerCase().min(1, 'Enter your email.').max(200),
  password: z.string({ error: 'Enter your password.' }).min(1, 'Enter your password.').max(200),
})

export const sendQuoteSchema = z.object({
  items: z
    .array(
      z.object({
        id: id('Reload the booking.'),
        mobilizationFee: kes('Mobilization fee'),
        monthlyRate: kes('Monthly rate', 1).optional(),
        dailyRate: kes('Daily rate', 1).optional(),
        startDate: startDate.optional(),
        durationMonths: hireLength.optional(),
        duration: z.number({ error: 'Choose a lease duration.' }).int('Use whole numbers.').min(1, 'Use at least 1.').optional(),
      }),
    )
    .min(1, 'Reload the booking.'),
  applyVat: z.boolean().default(false),
  /** Why this quote is as it is, or why it changed. The client reads it. */
  note: optionalText(600),
})

/** What we need for the invoice. Asked when a quote is accepted, not before. Whether a PIN is needed is decided with the booking in hand. */
const taxDetails = {
  clientType: z.enum(['KENYAN', 'FOREIGN', 'TAX_EXEMPT'], { error: 'Choose what kind of client you are.' }),
  kraPin: z.string().transform((v) => v.replace(/\s/g, '').toUpperCase()).refine((v) => v === '' || KRA_PIN.test(v), 'Enter a valid KRA PIN, like P051234567X.').optional().transform((v) => v || undefined),
  taxReference: optionalText(60),
  revision: z.number({ error: 'Reload the page.' }).int().min(1),
}
export const acceptSchema = z.object(taxDetails)
export const declineSchema = z.object({ reason: z.string({ error: 'Please tell us why, in a few words.' }).trim().min(3, 'Please tell us why, in a few words.').max(500, 'Keep this under 500 characters.') })
/** Plain text only: no control or invisible direction characters, and no walls of empty lines. Pages and emails escape it when they show it. */
export const cleanMessage = (value: string) =>
  value
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u200B\u200E\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/g, '')
    .replace(/ +\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

/** From the client or from staff. Length is judged after cleaning, so invisible characters cannot pass as a message. */
export const messageSchema = z.object({ body: z.string({ error: 'Write a message first.' }).max(10_000, 'Keep this under 2,000 characters.').transform(cleanMessage).pipe(z.string().min(1, 'Write a message first.').max(2000, 'Keep this under 2,000 characters.')) })
export const recordAcceptanceSchema = z.object({
  ...taxDetails,
  via: z.enum(['PHONE', 'LPO'], { error: 'Choose how the client accepted.' }),
  note: text('Who accepted, or the LPO number,', 300, 3),
})
export const swapSchema = z.object({ fleetItemId: id('Choose a machine.') })
export const removeSchema = z.object({ reason: optionalText(500) })

const optionalPastDate = z
  .union([z.literal(''), z.null(), z.string()])
  .optional()
  .transform((value, ctx) => {
    if (value === undefined || value === null || value === '') return undefined
    const today = nairobiDay()
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const date = parseNairobiDay(value)
      if (!date) {
        ctx.addIssue({ code: 'custom', message: 'Enter a valid date.' })
        return z.NEVER
      }
      if (value > today) {
        ctx.addIssue({ code: 'custom', message: 'This date cannot be in the future.' })
        return z.NEVER
      }
      return value === today ? new Date() : date
    }
    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) {
      ctx.addIssue({ code: 'custom', message: 'Enter a valid date.' })
      return z.NEVER
    }
    if (nairobiDay(parsed) > today) {
      ctx.addIssue({ code: 'custom', message: 'This date cannot be in the future.' })
      return z.NEVER
    }
    return parsed
  })

const cleanReference = (v: string) => v.replace(/\s/g, '').toUpperCase()
const referenceCheck = (value: { method: 'MPESA_PAYBILL' | 'BANK_EFT_RTGS'; reference: string }, ctx: z.RefinementCtx) => {
  const valid = value.method === 'MPESA_PAYBILL' ? /^[A-Z0-9]{10}$/ : /^[A-Z0-9/-]{5,40}$/
  if (valid.test(value.reference)) return
  ctx.addIssue({
    code: 'custom',
    path: ['reference'],
    message: value.method === 'MPESA_PAYBILL' ? 'M-Pesa receipt codes have 10 letters and numbers, like SGH8K92LMN.' : 'Enter the bank reference as it appears on the statement.',
  })
}

export const paymentSchema = z
  .object({
    method: z.enum(['MPESA_PAYBILL', 'BANK_EFT_RTGS'], { error: 'Choose M-Pesa or bank transfer.' }),
    reference: z.string({ error: 'Enter the receipt code.' }).transform(cleanReference),
    amountKes: kes('Amount', 1),
    paidAt: optionalPastDate,
  })
  .superRefine(referenceCheck)

export const refundSchema = z
  .object({
    method: z.enum(['MPESA_PAYBILL', 'BANK_EFT_RTGS'], { error: 'Choose M-Pesa or bank transfer.' }),
    reference: z.string({ error: 'Enter the refund reference.' }).transform(cleanReference),
    amountKes: kes('Refund amount', 1),
    refundedAt: optionalPastDate,
    reason: reason('A reason'),
    etimsCreditNoteRef: optionalText(80),
  })
  .superRefine(referenceCheck)

export const etimsSchema = z.object({
  etimsInvoiceRef: z
    .union([z.null(), z.string()])
    .transform((v) => (v === null ? null : v.trim() || null))
    .refine((v) => v === null || v.length <= 80, 'Keep this under 80 characters.'),
})

/** The same checks at delivery and at return, so the two can be compared. */
const condition = {
  fuel: z.enum(['Empty', '1/4', '1/2', '3/4', 'Full'], { error: 'Choose the fuel level.' }),
  tyresOrTracks: z.enum(['Good', 'Worn', 'Damaged'], { error: 'Choose the condition of the tyres or tracks.' }),
  hydraulics: z.enum(['Good', 'Weak', 'Leaking'], { error: 'Choose the condition of the hydraulics.' }).optional(),
  notes: optionalText(2000),
}

export const handoverSchema = z.object({
  ...condition,
  startMeterReading: meterReading,
  checklistSigned: z.literal(true, { error: 'Confirm that the client signed the handover checklist.' }),
})

export const returnSchema = z
  .object({
    ...condition,
    endMeterReading: meterReading,
    outcome: z.enum(['READY', 'MAINTENANCE'], { error: 'Choose what happens to the machine next.' }),
    blacklistReason: optionalText(500),
    holdoverAction: z.enum(['CHARGE', 'WAIVE'], { error: 'Choose whether to charge or waive the holdover fee.' }).optional(),
    holdoverFeeKes: kes('Holdover fee', 1).optional(),
    holdoverWaiveReason: optionalText(500),
  })
  .superRefine((v, ctx) => {
    if (v.outcome === 'MAINTENANCE' && !v.blacklistReason) {
      ctx.addIssue({ code: 'custom', path: ['blacklistReason'], message: 'Say what needs repair or inspection.' })
    }
    if (v.holdoverAction === 'WAIVE' && !v.holdoverWaiveReason) {
      ctx.addIssue({ code: 'custom', path: ['holdoverWaiveReason'], message: 'Give a reason for waiving the holdover fee.' })
    }
  })

export const extendSchema = z
  .object({
    months: monthsField('Choose how many months.', () => 1, (n) => `Add at least ${n}.`, (n) => `Add ${n} at most.`).optional(),
    days: daysField('Choose how many days.', () => 1, (n) => `Add at least ${n}.`, (n) => `Add ${n} at most.`).optional(),
    /** The end date staff were looking at, so a second click cannot extend the lease again. */
    endDate: z.iso.datetime({ error: 'Reload the booking.' }).transform((v) => new Date(v)),
  })
  .superRefine((v, ctx) => {
    if (v.months === undefined && v.days === undefined) {
      ctx.addIssue({ code: 'custom', path: ['months'], message: 'Choose how many months or days to add.' })
    }
    if (v.months !== undefined && v.days !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['days'], message: 'Extend by months or days, not both.' })
    }
  })

const pastDay = z.string({ error: 'Choose a date.' }).transform((value, ctx) => {
  const date = parseNairobiDay(value)
  if (!date) ctx.addIssue({ code: 'custom', message: 'Choose a date.' })
  else if (value > nairobiDay()) ctx.addIssue({ code: 'custom', message: 'This date is in the future.' })
  else return date
  return z.NEVER
})

export const breakdownSchema = z
  .object({
    reportedOn: pastDay,
    category: z.enum(['MECHANICAL_HYDRAULIC', 'ELECTRICAL', 'OPERATOR_SITE_DAMAGE', 'ROUTINE_SERVICE'], { error: 'Choose what kind of problem it is.' }),
    lessorFault: z.boolean({ error: 'Say whether this is our fault.' }),
    notes: z.string({ error: 'Say what is wrong.' }).trim().min(3, 'Say what is wrong.').max(500, 'Keep this under 500 characters.'),
    notifyClient: z.boolean().default(true),
  })
  .refine((v) => !(v.lessorFault && v.category === 'OPERATOR_SITE_DAMAGE'), { path: ['lessorFault'], message: 'Damage by the operator or site is not our fault. Choose another kind of problem, or change this.' })

export const resolveSchema = z.object({
  resolvedOn: pastDay,
  lessorFault: z.boolean({ error: 'Say whether this was our fault.' }),
  compensation: z.enum(['EXTEND_END_DATE', 'INVOICE_CREDIT']).default('EXTEND_END_DATE'),
  etimsCreditNoteRef: optionalText(80),
})

export const replaceSchema = resolveSchema.extend({
  ...condition,
  fleetItemId: id('Choose a replacement.'),
  endMeterReading: meterReading,
  startMeterReading: meterReading,
  transportKes: kes('Transport').default(0),
  checklistSigned: z.literal(true, { error: 'Confirm that the client signed for the replacement.' }),
})

export const closeSchema = z.object({ reason: reason('A reason') })
export const notesSchema = z.object({ staffNotes: z.string().trim().max(4000) })
export const blacklistSchema = z.object({ reason: reason('A reason') })

const optionalDay = z
  .union([z.literal(''), z.null(), z.string()])
  .optional()
  .transform((value, ctx) => {
    if (value === undefined) return undefined
    if (!value) return null
    const date = parseNairobiDay(value)
    if (date) return date
    ctx.addIssue({ code: 'custom', message: 'Enter a valid date.' })
    return z.NEVER
  })

const fleetFields = {
  name: text('Name', 120),
  category: z.enum(['LIGHT_COMMERCIAL', 'MEDIUM_CARGO', 'HEAVY_HAULAGE', 'EARTHMOVING', 'HEAVY_EXCAVATION'], { error: 'Choose a category.' }),
  registrationOrAssetCode: text('Registration or asset code', 20).transform((v) => v.toUpperCase().replace(/\s+/g, ' ')),
  specs: z.record(z.string().trim().min(1).max(40), z.string().trim().min(1).max(80)).refine((v) => Object.keys(v).length <= 10, 'Use 10 specs at most.'),
  monthlyRateKes: kes('Monthly rate', 1),
  dailyRateKes: kes('Daily rate', 1).nullable().optional(),
  estimatedMobilizationKes: kes('Estimated mobilization'),
  meterUnit: z.enum(['HOURS', 'KM'], { error: 'Choose hours or km.' }),
  currentMeterReading: meterReading.nullable().optional(),
  inspectionExpiry: optionalDay,
  insuranceExpiry: optionalDay,
  imageUrl: z.union([z.literal('').transform(() => null), z.null(), z.url({ protocol: /^https$/, error: 'Use a full https:// image address.' }).max(500)]).optional(),
}
export const createFleetSchema = z.object({ ...fleetFields, specs: fleetFields.specs.default({}), estimatedMobilizationKes: fleetFields.estimatedMobilizationKes.default(0) })
export const updateFleetSchema = z.object(fleetFields).partial().refine((v) => Object.keys(v).length > 0, 'Nothing to update.')

export const listBookingsSchema = z.object({
  status: z.enum(['PENDING_REVIEW', 'QUOTED', 'APPROVED', 'PAID', 'ACTIVE', 'OVERDUE', 'COMPLETED', 'REJECTED', 'CANCELLED']).optional(),
  attention: z.enum(['overdue', 'expired_holds', 'due_now']).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
})

const staffRoleSchema = z.enum(['ADMIN', 'OPERATIONS', 'FINANCE'], { error: 'Choose Admin, Operations, or Finance.' })
const staffEmailSchema = z
  .string({ error: 'Email is required.' })
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address.').max(200, 'Email is too long (200 characters at most).'))
const staffPasswordSchema = z
  .string({ error: 'Password is required.' })
  .min(10, 'Password must be at least 10 characters.')
  .max(200, 'Password is too long (200 characters at most).')

export const createStaffSchema = z.object({
  name: text('Full name', 120),
  email: staffEmailSchema,
  role: staffRoleSchema,
  password: staffPasswordSchema,
})

export const updateStaffSchema = z
  .object({
    name: text('Full name', 120).optional(),
    role: staffRoleSchema.optional(),
    active: z.boolean({ error: 'Choose active or disabled.' }).optional(),
  })
  .refine((v) => v.name !== undefined || v.role !== undefined || v.active !== undefined, 'Nothing to update.')

export const resetStaffPasswordSchema = z.object({
  password: staffPasswordSchema,
})
