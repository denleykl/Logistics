import type { BookingStatus, Inquiry } from '@prisma/client'
import { config } from '../config'
import type { BookingWithItem, PaymentOutcome } from './booking-state-machine'
import { formatDate, formatDateTime } from './dates'
import { sendEmail, type DeliveryResult } from './email'
import { paymentInstructions } from './payment-instructions'
import { formatKes, upfrontDue } from './pricing'
import { prisma } from './prisma'
import { sendSms } from './sms'
import { trackingUrl } from './tracking'

export type ClientEvent =
  | Extract<BookingStatus, 'PENDING_REVIEW' | 'QUOTED' | 'APPROVED' | 'PAID' | 'ACTIVE' | 'COMPLETED' | 'REJECTED' | 'CANCELLED'>
  | 'PAYMENT_RECEIVED' // a part payment, or a later month
  | 'EXPIRY_REMINDER'
export type StaffEvent = 'NEW_REQUEST' | 'LEASE_OVERDUE'

export interface Receipt {
  reference: string
  amountKes: number
  outcome: PaymentOutcome
}

/** One message, written once and rendered to HTML, plain text and SMS. */
interface Message {
  subject: string
  heading: string
  intro: string[]
  rows?: [label: string, value: string][]
  total?: [label: string, value: string]
  outro?: string[]
  /** Payment details, in their own table after the closing text. */
  payment?: [label: string, value: string][]
  action?: { label: string; url: string }
  /** Plain GSM characters only: a single dash or curly quote doubles the SMS cost. */
  sms: string
}

const { company } = config
const unitName = (b: BookingWithItem) => `${b.fleetItem.name} (${b.fleetItem.registrationOrAssetCode})`
const months = (n: number) => `${n} ${n === 1 ? 'month' : 'months'}`
const meter = (b: BookingWithItem, value: number | null) =>
  value === null ? 'Not recorded' : `${value.toLocaleString('en-KE')} ${b.fleetItem.meterUnit === 'HOURS' ? 'hours' : 'km'}`
const contactLine = () => {
  const ways = [company.phone && `call ${company.phone}`, company.email && `email ${company.email}`].filter(Boolean)
  return ways.length ? `Questions? ${capitalise(ways.join(' or '))}.` : 'Questions? Reply to this email.'
}
const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function paymentRows(b: BookingWithItem): [string, string][] {
  const how = paymentInstructions(b.referenceCode)
  const rows: [string, string][] = []
  if (how.mpesa) rows.push(['M-Pesa Paybill', how.mpesa.paybill], ['M-Pesa account number', b.referenceCode])
  if (how.bank) {
    rows.push(
      ['Bank (EFT or RTGS)', [how.bank.bankName, how.bank.branch].filter(Boolean).join(', ') || 'See account below'],
      ['Bank account name', how.bank.accountName],
      ['Bank account number', how.bank.accountNumber],
    )
    if (how.bank.swift) rows.push(['SWIFT code', how.bank.swift])
    rows.push(['Bank payment reference', b.referenceCode])
  }
  return rows
}

function paymentSms(b: BookingWithItem) {
  const { paybill, bankAccountNumber, bankName } = config.payments
  if (paybill) return `Paybill ${paybill}, Acc ${b.referenceCode}.`
  if (bankAccountNumber) return `${bankName ?? 'Bank'} ${bankAccountNumber}, ref ${b.referenceCode}.`
  return 'We will send payment details.'
}

const noPaymentDetails = 'Our finance team will send you payment details. Do not pay anyone until you have them from us.'

export function clientMessage(event: ClientEvent, b: BookingWithItem, receipt?: Receipt): Message {
  const url = trackingUrl(b.referenceCode)
  const ref = b.referenceCode
  const hello = `Hello ${b.clientName},`
  const view = { label: 'View your booking', url }
  const due = upfrontDue(b)
  const paid = b.amountPaid ?? 0

  switch (event) {
    case 'PENDING_REVIEW':
      return {
        subject: `${ref}: thank you, we have your request`,
        heading: 'Thank you. We have your request',
        intro: [hello, 'We are working out transport to your site and will send your full quote next. There is nothing to pay at this stage.'],
        rows: [
          ['Reference', ref],
          ['Machine', unitName(b)],
          ['Monthly rate', formatKes(b.monthlyRateSnapshot)],
          ['Lease duration', months(b.durationMonths)],
          ...(b.startDate ? ([['Target start', formatDate(b.startDate)]] as [string, string][]) : []),
          ['Delivery site', b.siteLocation],
        ],
        outro: ['The machine is not reserved yet. Once you are happy with the quote, tell us and we will reserve it for you.', contactLine()],
        action: { label: 'Track your request', url },
        sms: `${company.name}: thank you. We have your request ${ref} for the ${b.fleetItem.name}. Your quote comes next, nothing to pay yet. Follow it here: ${url}`,
      }
    case 'QUOTED':
      return {
        subject: `${ref}: your quote is ready, ${formatKes(b.totalQuoteAmount ?? 0)}`,
        heading: 'Your quote is ready',
        intro: [hello, `Here is the full price for the ${unitName(b)}, delivered to ${b.siteLocation}. Take your time, and call us if anything is unclear.`],
        rows: [
          [`${months(b.durationMonths)} × ${formatKes(b.monthlyRateSnapshot)}`, formatKes(b.durationMonths * b.monthlyRateSnapshot)],
          ['Transport to your site (mobilization)', formatKes(b.mobilizationFee ?? 0)],
          ...(b.vatAmount === null ? [] : ([['VAT (16%)', formatKes(b.vatAmount)]] as [string, string][])),
        ],
        total: ['Total', formatKes(b.totalQuoteAmount ?? 0)],
        outro: [
          `When you are ready, reply with your LPO or call us and we will reserve the machine. The first month plus transport (${formatKes(due)}) is then due before delivery.`,
          paymentRows(b).length ? 'To keep your money safe, please pay only after we confirm that the machine is reserved for you, and only to these details:' : noPaymentDetails,
        ],
        payment: paymentRows(b),
        action: { label: 'See your quote', url },
        sms: `${company.name}: your quote ${ref} is ready: ${formatKes(b.totalQuoteAmount ?? 0)} for ${months(b.durationMonths)}, transport included. See it here: ${url}`,
      }
    case 'APPROVED': {
      const deadline = b.holdExpiresAt ? formatDateTime(b.holdExpiresAt) : null
      const rows = paymentRows(b)
      return {
        subject: `${ref}: machine reserved${deadline ? `, pay by ${deadline}` : ''}`,
        heading: 'Your machine is reserved',
        intro: [hello, `The ${unitName(b)} is now held for you${deadline ? ` until ${deadline}` : ''}. After that it may go to another client, so if you need more time, please call us before then.`],
        rows: [['Due now (first month + transport)', formatKes(due)]],
        outro: rows.length ? (config.payments.paybill ? [paymentInstructions(ref).mpesa!.limitNote] : []) : [noPaymentDetails],
        payment: rows,
        action: view,
        sms: `${company.name}: ${b.fleetItem.name} reserved under ${ref}. Pay ${formatKes(due)}${deadline ? ` by ${deadline}` : ''}. ${paymentSms(b)}`,
      }
    }
    case 'PAYMENT_RECEIVED': {
      const partial = receipt?.outcome === 'PARTIAL'
      const remaining = Math.max(0, partial ? due - paid : (b.totalQuoteAmount ?? 0) - paid)
      const remainingLabel = partial ? 'Still due before delivery' : 'Balance on the quote'
      return {
        subject: `${ref}: payment of ${formatKes(receipt?.amountKes ?? 0)} received`,
        heading: 'Payment received',
        intro: [hello, 'Thank you. Your payment has arrived safely and is on your booking.'],
        rows: [
          ['Receipt', receipt?.reference ?? ''],
          ['Amount', formatKes(receipt?.amountKes ?? 0)],
          ['Paid so far', formatKes(paid)],
        ],
        total: [remainingLabel, formatKes(remaining)],
        action: view,
        sms: `${company.name}: received ${formatKes(receipt?.amountKes ?? 0)} (${receipt?.reference}) for ${ref}. ${remainingLabel}: ${formatKes(remaining)}.`,
      }
    }
    case 'PAID':
      return {
        subject: `${ref}: payment receipt`,
        heading: 'Payment confirmed',
        intro: [hello, `Thank you. Your first payment for the ${unitName(b)} is complete. We will call you to agree a delivery time that suits your site.`],
        rows: [
          ['Receipt', b.paymentReference ?? ''],
          ['Date', b.paidAt ? formatDate(b.paidAt) : ''],
          ['Company', b.companyName],
          ...(b.kraPin ? ([['KRA PIN', b.kraPin]] as [string, string][]) : []),
          ['Delivery site', b.siteLocation],
        ],
        total: ['Total received', formatKes(paid)],
        outro: ['On delivery day, please have your licensed operator there, and someone who can check the machine with us and sign for it.'],
        action: view,
        sms: `${company.name}: payment complete for ${ref}, ${formatKes(paid)} received. Receipt ${b.paymentReference}. We will call to schedule delivery.`,
      }
    case 'ACTIVE':
      return {
        subject: `${ref}: your lease has started`,
        heading: 'Your lease has started',
        intro: [hello, `The ${unitName(b)} is with your team at ${b.siteLocation}. We wish you a smooth job.`],
        rows: [
          ['Lease ends', b.endDate ? formatDate(b.endDate) : ''],
          ['Starting meter', meter(b, b.startMeterReading)],
          ...(b.fleetItem.meterUnit === 'HOURS' && b.startMeterReading !== null
            ? ([['Next 250-hour service due by', meter(b, b.startMeterReading + 250)]] as [string, string][])
            : []),
        ],
        outro: [
          'Every working day: grease the machine, check engine oil, coolant and hydraulic fluid, and refuel.',
          'We carry out the 250-hour service. Tell us as the meter gets close so we can schedule it around your work.',
          `If anything does not look or sound right, stop the machine and tell us straight away. ${contactLine()}`,
        ],
        action: view,
        sms: `${company.name}: lease ${ref} has started and ends ${b.endDate ? formatDate(b.endDate) : ''}. Grease and check fluids daily. Call us before the 250-hour service is due.`,
      }
    case 'EXPIRY_REMINDER':
      return {
        subject: `${ref}: your lease ends on ${b.endDate ? formatDate(b.endDate) : ''}`,
        heading: `Your lease ends on ${b.endDate ? formatDate(b.endDate) : ''}`,
        intro: [hello, `Would you like to keep the ${unitName(b)} for longer, or shall we arrange to collect it? Either is fine. Just let us know.`],
        outro: [
          'To keep it: contact us before the end date so we can confirm the new dates with you.',
          'To return it: have the machine clean, accessible and ready to load on the end date. We will arrange collection with you.',
          contactLine(),
        ],
        action: view,
        sms: `${company.name}: lease ${ref} (${b.fleetItem.name}) ends ${b.endDate ? formatDate(b.endDate) : ''}. Contact us to renew or arrange collection.${company.phone ? ` ${company.phone}` : ''}`,
      }
    case 'COMPLETED':
      return {
        subject: `${ref}: lease complete`,
        heading: 'Your lease is complete',
        intro: [hello, `The ${unitName(b)} is back at our yard and off hire. Thank you for leasing with us.`],
        rows: [
          ['Starting meter', meter(b, b.startMeterReading)],
          ['Closing meter', meter(b, b.endMeterReading)],
        ],
        action: view,
        sms: `${company.name}: lease ${ref} is complete and ${b.fleetItem.name} is off hire. Thank you for leasing with us.`,
      }
    case 'REJECTED':
      return {
        subject: `${ref}: we cannot offer this lease`,
        heading: 'We cannot offer this lease',
        intro: [hello, `Thank you for coming to us. We looked at your request for the ${unitName(b)}, and we are sorry that we cannot go ahead with it.`],
        rows: [['Reason', b.closureReason ?? '']],
        outro: ['Another machine or different dates may well work. We are glad to help you find one.', contactLine()],
        action: { label: 'See available machines', url: `${config.publicSiteUrl}/fleet` },
        sms: `${company.name}: we cannot go ahead with request ${ref}. Reason: ${b.closureReason ?? 'see email'}`,
      }
    case 'CANCELLED':
      return {
        subject: `${ref}: booking cancelled`,
        heading: 'Your booking is cancelled',
        intro: [hello, `Booking ${ref} for the ${unitName(b)} has been cancelled and the machine is no longer reserved for you.`],
        rows: [['Reason', b.closureReason ?? '']],
        outro: [...(paid > 0 ? [`We have ${formatKes(paid)} from you on this booking. Our finance team will contact you about it.`] : []), contactLine()],
        action: { label: 'See available machines', url: `${config.publicSiteUrl}/fleet` },
        sms: `${company.name}: booking ${ref} is cancelled. Reason: ${b.closureReason ?? 'see email'}`,
      }
  }
}

function staffMessage(event: StaffEvent, b: BookingWithItem): Message {
  const url = `${config.publicSiteUrl}/staff?booking=${b.id}`
  const people: [string, string][] = [
    ['Client', `${b.clientName}, ${b.companyName}`],
    ['Phone', b.clientPhone ?? 'Not recorded'],
    ['Email', b.clientEmail],
    ['Machine', unitName(b)],
    ['Site', b.siteLocation],
  ]
  if (event === 'NEW_REQUEST') {
    return {
      subject: `New request ${b.referenceCode}: ${b.fleetItem.name}, ${months(b.durationMonths)}`,
      heading: 'New quote request',
      intro: [`${b.referenceCode} is waiting for review.`],
      rows: [...people, ['KRA PIN', b.kraPin ?? 'Not recorded'], ['Duration', months(b.durationMonths)]],
      action: { label: 'Open in the dashboard', url },
      sms: `New request ${b.referenceCode}: ${b.fleetItem.name}, ${months(b.durationMonths)}, ${b.companyName}, ${b.siteLocation}.`,
    }
  }
  return {
    subject: `Overdue: ${b.referenceCode}, ${b.fleetItem.name}`,
    heading: 'Lease overdue',
    intro: [`${b.referenceCode} ended on ${b.endDate ? formatDate(b.endDate) : 'an unknown date'} and the machine has not been off-hired.`],
    rows: people,
    action: { label: 'Open in the dashboard', url },
    sms: `OVERDUE ${b.referenceCode}: ${b.fleetItem.name} at ${b.siteLocation}. Client ${b.clientName} ${b.clientPhone ?? ''}`,
  }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
/** Every value goes through this, because names, companies and sites are typed by the public. */
const esc = (value: string) => value.replace(/[&<>"']/g, (c) => ENTITIES[c])

export function renderHtml(m: Message): string {
  const p = (text: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#2b333b">${esc(text)}</p>`
  const row = ([k, v]: [string, string], strong = false) =>
    `<tr><td style="padding:10px 12px 10px 0;border-top:1px solid #d9dee3;font-size:14px;color:${strong ? '#14191e' : '#56616c'};${strong ? 'font-weight:700' : ''}">${esc(k)}</td>` +
    `<td align="right" style="padding:10px 0;border-top:1px solid #d9dee3;font-size:${strong ? 17 : 14}px;font-weight:${strong ? 700 : 600};color:#14191e">${esc(v)}</td></tr>`
  const tableOf = (rows: [string, string][] = [], total?: [string, string]) =>
    rows.length || total
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 20px">${rows.map((r) => row(r)).join('')}${total ? row(total, true) : ''}</table>`
      : ''
  const button = m.action
    ? `<a href="${esc(m.action.url)}" style="display:inline-block;margin:6px 0 4px;padding:13px 22px;background:#ffb000;color:#14191e;font-size:15px;font-weight:700;text-decoration:none;border-radius:4px">${esc(m.action.label)}</a>`
    : ''
  const footer = [company.name, company.yard, company.phone, company.email].filter(Boolean).map((s) => esc(s!)).join('<br>')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(m.subject)}</title></head>
<body style="margin:0;padding:24px 12px;background:#e9ecef;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;margin:0 auto;background:#fff">
<tr><td style="padding:18px 28px;background:#1d242b;border-bottom:5px solid #ffb000;color:#fff;font-size:18px;font-weight:700">${esc(company.name)}</td></tr>
<tr><td style="padding:28px"><h1 style="margin:0 0 16px;font-size:23px;line-height:1.25;color:#14191e">${esc(m.heading)}</h1>
${m.intro.map(p).join('')}${tableOf(m.rows, m.total)}${(m.outro ?? []).map(p).join('')}${tableOf(m.payment)}${button}</td></tr>
<tr><td style="padding:18px 28px;background:#f4f6f7;font-size:12px;line-height:1.6;color:#56616c">${footer}</td></tr>
</table></body></html>`
}

export const renderText = (m: Message) =>
  [
    m.heading,
    '',
    ...m.intro,
    '',
    ...[...(m.rows ?? []), ...(m.total ? [m.total] : [])].map(([k, v]) => `${k}: ${v}`),
    '',
    ...(m.outro ?? []),
    ...(m.payment ?? []).map(([k, v]) => `${k}: ${v}`),
    ...(m.action ? ['', `${m.action.label}: ${m.action.url}`] : []),
  ]
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

// ---------------------------------------------------------------------------
// Delivery
// ---------------------------------------------------------------------------

async function deliver(event: string, about: { bookingId: string; label: string } | { inquiryId: string; label: string }, message: Message, email: string | null | undefined, phone: string | null | undefined) {
  const attempts = await Promise.all([
    email ? sendEmail({ to: email, subject: message.subject, html: renderHtml(message), text: renderText(message) }).then((result) => ({ channel: 'email', to: email, result })) : null,
    phone ? sendSms(phone, message.sms).then((result) => ({ channel: 'sms', to: phone, result })) : null,
  ])
  const made = attempts.filter((a): a is { channel: string; to: string; result: DeliveryResult } => a !== null)
  for (const { channel, result } of made) {
    if (result.status === 'FAILED') console.error(`[notify] ${event} ${channel} for ${about.label} failed: ${result.error}`)
  }
  await prisma.auditLog.createMany({
    data: made.map(({ channel, to, result }) => ({
      bookingId: 'bookingId' in about ? about.bookingId : null,
      action: `NOTIFICATION_${result.status}`,
      metadata: { event, ...('inquiryId' in about ? { inquiryId: about.inquiryId } : {}), channel, to, ...(result.status === 'FAILED' ? { error: result.error } : {}) },
    })),
  })
  return made.some((a) => a.result.status !== 'FAILED')
}

/** Sends email and SMS to the client. Resolves true if at least one was accepted. */
export const notifyClient = (event: ClientEvent, b: BookingWithItem, receipt?: Receipt) =>
  deliver(event, { bookingId: b.id, label: b.referenceCode }, clientMessage(event, b, receipt), b.clientEmail, b.clientPhone)

/** Alerts staff. With no staff contact configured it logs once and counts as handled, so the worker does not loop. */
async function alertStaff(event: string, about: Parameters<typeof deliver>[1], message: Message, urgent: boolean) {
  const { staffInbox } = config.email
  const { staffPhone } = config.sms
  if (!staffInbox && !staffPhone) {
    console.warn(`[notify] no STAFF_NOTIFICATION_EMAIL or STAFF_NOTIFICATION_PHONE set. ${message.sms}`)
    return true
  }
  // SMS only for what cannot wait.
  return deliver(event, about, message, staffInbox, urgent ? staffPhone : null)
}

export const notifyStaff = (event: StaffEvent, b: BookingWithItem) =>
  alertStaff(event, { bookingId: b.id, label: b.referenceCode }, staffMessage(event, b), event === 'LEASE_OVERDUE')

/** Someone is waiting by the phone, so this one also goes by SMS. */
export const notifyInquiry = (inquiry: Inquiry) =>
  alertStaff('NEW_INQUIRY', { inquiryId: inquiry.id, label: `the callback for ${inquiry.name}` }, {
    subject: `Callback: ${inquiry.name}`,
    heading: 'Someone would like a call back',
    intro: [inquiry.message],
    rows: [['Name', inquiry.name], ['Phone', inquiry.phone]],
    action: { label: 'Open callbacks', url: `${config.publicSiteUrl}/staff/callbacks` },
    sms: `Callback request: ${inquiry.name}, ${inquiry.phone}.`,
  }, true)

const pending = new Set<Promise<unknown>>()

/**
 * Sends without holding up the HTTP response. The status change is already committed, so a slow or
 * failing provider must not make it look as though the action itself failed.
 */
export function inBackground(task: Promise<unknown>) {
  const tracked = task.catch((error) => console.error('[notify]', error)).finally(() => pending.delete(tracked))
  pending.add(tracked)
}

/** Waits for messages still being sent. Used on shutdown and in tests. */
export const flushNotifications = async () => {
  while (pending.size) await Promise.all(pending)
}
