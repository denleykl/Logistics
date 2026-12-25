import type { BookingStatus, BreakdownLog, FleetItem, Inquiry } from '@prisma/client'
import { config } from '../config'
import { brand, business, DEMO_NOTE, rules } from '../settings'
import { netPaid, nextPayment, owedBy } from './billing'
import { openBreakdown, unitLabel, type BookingWithItems, type ItemWithUnit, type PaymentOutcome } from './booking-state-machine'
import type { ComplianceKind } from './compliance'
import { formatDate, formatDateTime, nairobiDay, shortDate, shortDateTime } from './dates'
import { capitalise, deliveryOf, quotedLabel } from './delivery'
import { sendEmail, type DeliveryResult } from './email'
import { isKenyan } from './phone'
import { paymentInstructions } from './payment-instructions'
import { formatKes, lineDuration, lineHire, lineUnit, liveItems, percent, upfrontDue } from './pricing'
import { prisma } from './prisma'
import { currentRevision } from './quote-revisions'
import { sendSms } from './sms'
import { cut, fit, plain } from './sms-text'
import { trackingUrl } from './tracking'

export type ClientEvent =
  | Extract<BookingStatus, 'PENDING_REVIEW' | 'QUOTED' | 'APPROVED' | 'PAID' | 'ACTIVE' | 'COMPLETED' | 'REJECTED' | 'CANCELLED'>
  | 'PAYMENT_RECEIVED' // a part payment, or a later month
  | 'EXPIRY_REMINDER'
  | 'MACHINE_RETURNED' // one is back, others are still out
  | 'MACHINE_REMOVED' // reserved for the client, then taken off the booking
  | 'PAYMENT_REMINDER' // the next month starts soon (rules.reminderDays)
  | 'LEASE_EXTENDED'
  | 'BREAKDOWN_REPORTED'
  | 'BREAKDOWN_RESOLVED'
  | 'UNIT_REPLACED'
  | 'QUOTE_ACCEPTED'
  | 'QUOTE_DECLINED' // by the client
export type StaffEvent = 'QUOTE_ACCEPTED' | 'QUOTE_DECLINED' | 'NEW_REQUEST' | 'HOLD_EXPIRED' | 'LEASE_OVERDUE' | 'PAYMENT_LATE'

export interface Details {
  receipt?: { reference: string; amountKes: number; outcome: PaymentOutcome }
  /** The machines this message is about, when it is not the whole booking. */
  items?: ItemWithUnit[]
  reason?: string
  /** Months added by an extension. */
  months?: number
  /** Days added by a short-term extension. */
  days?: number
  /** The breakdown that was just closed. */
  breakdown?: BreakdownLog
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
  /** One segment of plain characters (see sms-text.ts). Whatever does not fit is in the email. Left out when the email is enough. */
  sms?: string
}

type Row = [label: string, value: string]
const months = (n: number) => `${n} ${n === 1 ? 'month' : 'months'}`
const meter = (i: ItemWithUnit, value: number | null) =>
  value === null ? 'Not recorded' : `${value.toLocaleString('en-KE')} ${i.fleetItem.meterUnit === 'HOURS' ? 'hours' : 'km'}`
const contactLine = () => {
  const ways = [business.phone && `call ${business.phone}`, business.email && `email ${business.email}`].filter(Boolean)
  return ways.length ? `Questions? ${capitalise(ways.join(' or '))}.` : 'Questions? Reply to this email.'
}
/** "JCB 3CX (KHMA 318C)", or "3 machines" with each one listed elsewhere in the message. */
const named = (items: ItemWithUnit[]) => (items.length === 1 ? unitLabel(items[0].fleetItem) : `${items.length} machines`)
/** The same without the plate, for SMS. */
const brief = (items: ItemWithUnit[]) => (items.length === 1 ? items[0].fleetItem.name : `${items.length} machines`)
const smsDay = (date: Date | null | undefined) => (date ? shortDate(date) : 'a date to be agreed')
/** " 0712 345 678", at the end of a text that asks the client to call. */
const smsPhone = () => (business.phone ? ` ${business.phone}` : '')
const earliestEnd = (items: ItemWithUnit[]) => items.map((i) => i.endDate).filter((d) => d !== null).sort((a, b) => a.getTime() - b.getTime())[0]
const day = (date: Date | null | undefined) => (date ? formatDate(date) : 'a date to be confirmed')
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`
const termText = (i: ItemWithUnit) => (lineUnit(i) === 'DAYS' ? days(lineDuration(i)) : months(lineDuration(i)))
const rateText = (i: ItemWithUnit) => (lineUnit(i) === 'DAYS' ? `${formatKes(i.dailyRateSnapshot ?? 0)} a day` : `${formatKes(i.monthlyRateSnapshot)} a month`)

/** What a closed breakdown means for the client's lease: one sentence for email, one short one for SMS. */
function outcome(b: BookingWithItems, item: ItemWithUnit, log: BreakdownLog): { rows: Row[]; email: string; sms: string } {
  const lost: Row = ['Days lost', String(log.downtimeDays ?? 0)]
  const total = formatKes(b.totalQuoteAmount ?? 0)
  if (log.daysAdded) {
    return { rows: [lost, ['New end date', day(item.endDate)]], email: `You do not lose the time. We have added ${days(log.daysAdded)} to the end of your lease, free of charge.`, sms: `${days(log.daysAdded)} added free. Lease now ends ${smsDay(item.endDate)}.` }
  }
  if (log.creditKes) {
    const credit = `${formatKes(log.creditKes)}${b.vatEnabled ? ' (before VAT)' : ''}`
    return { rows: [lost, ['Credit', credit], ['New total', total]], email: 'You do not pay for the time you lost. We have taken it off your bill.', sms: `${formatKes(log.creditKes)} credited for ${days(log.downtimeDays ?? 0)} lost. New total ${total}.` }
  }
  const transport: Row[] = log.transportKes ? [['Transport for the replacement', formatKes(log.transportKes)], ['New total', total]] : []
  return { rows: transport, email: `Your lease dates stay the same${transport.length ? ', and the transport is added to your bill' : ''}.`, sms: `Your lease still ends ${smsDay(item.endDate)}.` }
}

function paymentRows(b: BookingWithItems): Row[] {
  const how = paymentInstructions(b.referenceCode)
  const rows: Row[] = how.demoNote && (how.mpesa || how.bank) ? [['Please note', how.demoNote]] : []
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

function paymentSms(b: BookingWithItems) {
  const { paybill, bankAccountNumber, bankName } = business.payments
  if (business.demo) return 'Demo only, please do not pay.'
  if (paybill) return `Paybill ${paybill}, Acc ${b.referenceCode}.`
  if (bankAccountNumber) return `${cut(bankName || 'Bank', 16)} ${bankAccountNumber}, ref ${b.referenceCode}.`
  return 'We will send payment details.'
}

const noPaymentDetails = 'Our finance team will send you payment details. Do not pay anyone until you have them from us.'

export function clientMessage(event: ClientEvent, b: BookingWithItems, { receipt, items: about, reason, months: addedMonths, days: addedDays, breakdown }: Details = {}): Message {
  const url = trackingUrl(b.referenceCode)
  const ref = b.referenceCode
  const hello = `Hello ${b.clientName},`
  const view = { label: 'View your booking', url }
  const due = upfrontDue(b)
  // As fixed in this booking's quote, whatever the rules say today.
  const delivery = deliveryOf(b)
  const vat = b.vatRate === null ? null : `VAT (${percent(b.vatRate)})`
  const paid = netPaid(b)
  const all = liveItems(b)
  const items = about ?? all
  const one = items.length === 1
  const [it, is] = one ? ['it', 'is'] : ['them', 'are']
  const machine = one ? 'machine' : 'machines'
  const yours = one ? `the ${named(items)}` : `your ${named(items)}`

  switch (event) {
    case 'PENDING_REVIEW':
      return {
        subject: `${ref}: thank you, we have your request`,
        heading: 'Thank you. We have your request',
        intro: [hello, 'We are working out delivery to your site and will send your full quote next. There is nothing to pay at this stage.'],
        rows: [
          ['Reference', ref],
          ...items.map((i): Row => [unitLabel(i.fleetItem), `${termText(i)}${i.startDate ? ` from ${formatDate(i.startDate)}` : ''}, ${rateText(i)}`]),
          ['Delivery site', b.siteLocation],
        ],
        outro: [`The ${machine} ${is} not reserved yet. Once you are happy with the quote, tell us and we will reserve ${it} for you.`, contactLine()],
        action: { label: 'Track your request', url },
        sms: plain(`${business.name}: request ${ref} received. Your quote comes next, nothing to pay yet. ${url}`),
      }
    case 'QUOTED': {
      const version = currentRevision(b)!
      const changes = version.changes as string[]
      const newVersion = version.number > 1
      const acceptedBefore = b.revisions.some((r) => r.acceptedAt)
      return {
        subject: newVersion ? `${ref}: your quote has changed, now ${formatKes(b.totalQuoteAmount ?? 0)}` : `${ref}: your quote is ready, ${formatKes(b.totalQuoteAmount ?? 0)}`,
        heading: newVersion ? `Your quote has changed (version ${version.number})` : 'Your quote is ready',
        intro: [
          hello,
          newVersion ? `This replaces the quote we sent you before for ${yours}.${acceptedBefore ? ' You accepted an earlier version. That no longer counts, so please look at this one and accept it if you are happy.' : ''}` : `Here is the full price for ${yours}, delivered to ${b.siteLocation}. Take your time, and call us if anything is unclear.`,
          ...(version.note ? [`From our team: ${version.note}`] : []),
          ...(newVersion ? [changes.length ? `What changed: ${changes.join(' ')}` : 'The figures are the same as before.'] : []),
        ],
        rows: [
          ...items.flatMap((i): Row[] => {
            const hire = lineHire(i)
            const hireLabel = lineUnit(i) === 'DAYS'
              ? `${one ? '' : `${unitLabel(i.fleetItem)}: `}${days(lineDuration(i))} × ${formatKes(i.dailyRateSnapshot ?? 0)}${hire.monthlyCapApplied ? ' (capped at monthly rate)' : ''}`
              : `${one ? '' : `${unitLabel(i.fleetItem)}: `}${months(lineDuration(i))} × ${formatKes(i.monthlyRateSnapshot)}`
            return [
              [hireLabel, formatKes(hire.hireSubtotal)],
              [`${quotedLabel(i)}${one ? ' to your site' : `, ${i.fleetItem.registrationOrAssetCode}`} (mobilization)`, formatKes(i.mobilizationFee ?? 0)],
            ]
          }),
          ...(vat ? [[vat, formatKes(b.vatAmount ?? 0)] as Row] : []),
        ],
        total: ['Total', formatKes(b.totalQuoteAmount ?? 0)],
        outro: [
          (() => {
            const allDays = items.every((i) => lineUnit(i) === 'DAYS')
            const allMonths = items.every((i) => lineUnit(i) === 'MONTHS')
            const upfrontWords = allDays
              ? `The full hire plus ${delivery.term}${one ? '' : ' for all of them'} (${formatKes(due)}, 100% upfront)`
              : allMonths
                ? `The first month plus ${delivery.term}${one ? '' : ' for all of them'} (${formatKes(due)})`
                : `The upfront payment plus ${delivery.term} for all of them (${formatKes(due)})`
            return `When you are ready, accept the quote on your booking page, send us your LPO or call us. We then reserve the ${machine} for you. ${upfrontWords} is then due before we deliver.`
          })(),
          ...(delivery.note ? [delivery.note] : []),
          paymentRows(b).length ? `To keep your money safe, please pay only after we confirm that the ${machine} ${is} reserved for you, and only to these details:` : noPaymentDetails,
        ],
        payment: paymentRows(b),
        action: { label: 'See your quote and answer it', url },
        sms: plain(`${business.name}: your quote ${ref} ${newVersion ? 'has changed' : 'is ready'}, ${formatKes(b.totalQuoteAmount ?? 0)}. See it and reply: ${url}`),
      }
    }
    case 'APPROVED': {
      const deadline = b.holdExpiresAt ? formatDateTime(b.holdExpiresAt) : null
      const rows = paymentRows(b)
      return {
        subject: `${ref}: ${one ? 'machine' : `${items.length} machines`} reserved${deadline ? `, pay by ${deadline}` : ''}`,
        heading: `Your ${machine} ${is} reserved`,
        intro: [hello, `${capitalise(yours)} ${is} now held for you${deadline ? ` until ${deadline}` : ''}. After that ${one ? 'it' : 'they'} may go to another client, so if you need more time, please call us before then.`],
        rows: [
          ...(one ? [] : items.map((i): Row => [
            unitLabel(i.fleetItem),
            `${formatKes(lineUnit(i) === 'DAYS' ? lineHire(i).hireSubtotal : i.monthlyRateSnapshot)} + ${formatKes(i.mobilizationFee ?? 0)} ${delivery.term}`,
          ])),
          ...(vat && !one ? [[vat, 'Included in the amount below'] as Row] : []),
        ],
        total: [
          (() => {
            const allDays = items.every((i) => lineUnit(i) === 'DAYS')
            const allMonths = items.every((i) => lineUnit(i) === 'MONTHS')
            const part = allDays ? `100% upfront: hire + ${delivery.term}` : allMonths ? `first month + ${delivery.term}` : `upfront + ${delivery.term}`
            return one ? `Due now (${part})` : `Due now (${part}, all machines)`
          })(),
          formatKes(due),
        ],
        outro: rows.length ? (business.payments.paybill ? [paymentInstructions(ref).mpesa!.limitNote] : []) : [noPaymentDetails],
        payment: rows,
        action: view,
        sms: fit((m) => `${business.name}: ${m} reserved, ${ref}. Pay ${formatKes(due)}${b.holdExpiresAt ? ` by ${shortDateTime(b.holdExpiresAt)}` : ''}. ${paymentSms(b)}`, brief(items)),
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
          ...all.filter((i) => i.itemStatus === 'ON_SITE' && i.paidThroughDate).map((i): Row => [`${unitLabel(i.fleetItem)} is paid through`, day(i.paidThroughDate)]),
        ],
        total: [remainingLabel, formatKes(remaining)],
        action: view,
        sms: plain(`${business.name}: received ${formatKes(receipt?.amountKes ?? 0)} (${receipt?.reference}) for ${ref}. ${remainingLabel}: ${formatKes(remaining)}.`),
      }
    }
    case 'PAID':
      return {
        subject: `${ref}: payment receipt`,
        heading: 'Payment confirmed',
        intro: [hello, `Thank you. Your first payment for ${yours} is complete. We will call you to agree ${one ? 'a delivery time that suits' : 'delivery times that suit'} your site.`],
        rows: [
          ['Receipt', b.paymentReference ?? ''],
          ['Date', b.paidAt ? formatDate(b.paidAt) : ''],
          ['Company', b.companyName],
          ...(b.kraPin ? [['KRA PIN', b.kraPin] as Row] : []),
          ...(one ? [] : items.map((i): Row => [unitLabel(i.fleetItem), `Wanted from ${day(i.startDate)}`])),
          ['Delivery site', b.siteLocation],
        ],
        total: ['Total received', formatKes(paid)],
        outro: [`On delivery day, please have your licensed operator there, and someone who can check ${one ? 'the machine' : 'each machine'} with us and sign for it.`],
        action: view,
        sms: plain(`${business.name}: payment complete for ${ref}, ${formatKes(paid)} received. Receipt ${b.paymentReference}. We will call to schedule delivery.`),
      }
    case 'ACTIVE': {
      const [i] = items
      return {
        subject: all.length === 1 ? `${ref}: your lease has started` : `${ref}: the ${i.fleetItem.name} is on site`,
        heading: 'Your lease has started',
        intro: [hello, `The ${unitLabel(i.fleetItem)} is with your team at ${b.siteLocation}. We wish you a smooth job.`],
        rows: [
          ['Lease ends', day(i.endDate)],
          ['Starting meter', meter(i, i.startMeterReading)],
          ...(i.fleetItem.meterUnit === 'HOURS' && i.startMeterReading !== null ? [[`Next ${rules.serviceIntervalHours}-hour service due by`, meter(i, i.startMeterReading + rules.serviceIntervalHours)] as Row] : []),
        ],
        outro: [
          'Every working day: grease the machine, check engine oil, coolant and hydraulic fluid, and refuel.',
          `We carry out the ${rules.serviceIntervalHours}-hour service. Tell us as the meter gets close so we can schedule it around your work.`,
          `If anything does not look or sound right, stop the machine and tell us straight away. ${contactLine()}`,
        ],
        action: view,
        sms: fit((m) => `${business.name}: ${m} is on hire, ${ref}, to ${smsDay(i.endDate)}. Grease and check fluids daily. Call us before the ${rules.serviceIntervalHours}-hour service.`, i.fleetItem.name),
      }
    }
    case 'EXPIRY_REMINDER': {
      const ends = day(earliestEnd(items))
      return {
        subject: `${ref}: your lease ends on ${ends}`,
        heading: `Your lease ends on ${ends}`,
        intro: [hello, `Would you like to keep ${yours} for longer, or shall we arrange to collect ${it}? Either is fine. Just let us know.`],
        rows: one ? [] : items.map((i): Row => [unitLabel(i.fleetItem), `Ends ${day(i.endDate)}`]),
        outro: [
          `To keep ${it}: contact us before the end date so we can confirm the new dates with you.`,
          `To return ${it}: have ${one ? 'the machine' : 'each machine'} clean, accessible and ready to load on the end date. ${b.deliveryBasis === 'ONE_WAY' ? 'We will send you a separate quote for collection and agree a time with you.' : 'We will agree a collection time with you.'}`,
          contactLine(),
        ],
        action: view,
        sms: fit((m) => `${business.name}: lease ${ref} (${m}) ends ${smsDay(earliestEnd(items))}. Call us to renew, or ${b.deliveryBasis === 'ONE_WAY' ? 'for a collection quote' : 'to arrange collection'}.${smsPhone()}`, brief(items)),
      }
    }
    case 'PAYMENT_REMINDER': {
      const due = items.map((i) => i.paidThroughDate!).sort((x, y) => x.getTime() - y.getTime())
      const amount = formatKes(owedBy(b, due[due.length - 1]))
      const rows = paymentRows(b)
      return {
        subject: `${ref}: next payment due on ${day(due[0])}`,
        heading: 'Your next month is coming up',
        intro: [hello, `A friendly reminder that the next month for ${yours} starts on ${day(due[0])}. If you have already paid, thank you, and please ignore this.`],
        rows: items.map((i): Row => [one ? 'Paid through' : `${unitLabel(i.fleetItem)} is paid through`, day(i.paidThroughDate)]),
        total: [one ? `Due by ${day(due[0])}` : 'Due now for these months', amount],
        outro: [rows.length ? 'To keep your money safe, please pay only to these details:' : noPaymentDetails, ...(one ? [] : [contactLine()])],
        payment: rows,
        action: view,
        sms: fit((m) => `${business.name}: ${amount} is due by ${smsDay(due[0])} for ${ref} (${m}). ${paymentSms(b)} Ignore if paid.`, brief(items)),
      }
    }
    case 'LEASE_EXTENDED': {
      const [i] = items
      const next = nextPayment(b, new Date())
      const isDaily = addedDays !== undefined || lineUnit(i) === 'DAYS'
      const added = isDaily ? days(addedDays ?? 0) : months(addedMonths ?? 0)
      return {
        subject: `${ref}: your lease now ends on ${day(i.endDate)}`,
        heading: 'Your lease is extended',
        intro: [hello, `The ${unitLabel(i.fleetItem)} stays with you for ${added} more, at the same ${isDaily ? 'daily' : 'monthly'} rate. There is no new delivery charge.`],
        rows: [
          ['New end date', day(i.endDate)],
          [isDaily ? 'Daily rate' : 'Monthly rate', formatKes(isDaily ? (i.dailyRateSnapshot ?? 0) : i.monthlyRateSnapshot)],
          ...(next ? [['Next payment', `${formatKes(next.amountKes)} by ${day(next.dueDate)}`] as Row] : []),
        ],
        total: ['New total', formatKes(b.totalQuoteAmount ?? 0)],
        outro: [contactLine()],
        action: view,
        sms: fit((m) => `${business.name}: lease ${ref} (${m}) is extended by ${added} to ${smsDay(i.endDate)}. New total ${formatKes(b.totalQuoteAmount ?? 0)}.`, i.fleetItem.name),
      }
    }
    case 'BREAKDOWN_REPORTED':
      if (openBreakdown(items[0])?.category === 'ROUTINE_SERVICE') {
        return {
          subject: `${ref}: the ${items[0].fleetItem.name} is being serviced`,
          heading: 'Time for a service',
          intro: [hello, `The ${named(items)} at ${b.siteLocation} is stopped for its service. This keeps it safe and working well for you, and there is nothing to pay.`],
          outro: ['We will tell you as soon as it is ready to work again.', contactLine()],
          action: view,
          sms: fit((m) => `${business.name}: the ${m} on ${ref} is stopped for its service. Nothing to pay. We will tell you when it is ready.`, items[0].fleetItem.name),
        }
      }
      return {
        subject: `${ref}: we are working on the ${items[0].fleetItem.name}`,
        heading: 'We are on it',
        intro: [hello, `We have logged a problem with the ${named(items)} at ${b.siteLocation}, and our team is working on it. Please keep the machine switched off until we tell you it is safe to use.`],
        outro: ['We will write to you as soon as it is sorted out, and tell you what it means for your lease.', contactLine()],
        action: view,
        sms: fit((m) => `${business.name}: we are working on the ${m}, ${ref}. Please keep it switched off until we say it is safe.${smsPhone()}`, items[0].fleetItem.name),
      }
    case 'BREAKDOWN_RESOLVED': {
      const result = outcome(b, items[0], breakdown!)
      const done = breakdown!.category === 'ROUTINE_SERVICE' ? 'serviced' : 'fixed'
      return {
        subject: `${ref}: the ${items[0].fleetItem.name} is back at work`,
        heading: 'Your machine is ready to work again',
        intro: [hello, `The ${named(items)} is ${done} and safe to use. ${result.email}`],
        rows: result.rows,
        outro: [`Thank you for your patience. ${contactLine()}`],
        action: view,
        sms: fit((m) => `${business.name}: the ${m} on ${ref} is ${done}, ready to work. ${result.sms}`, items[0].fleetItem.name),
      }
    }
    case 'UNIT_REPLACED': {
      const [i] = items
      const before = i.swaps.find((s) => s.breakdownId === breakdown!.id)!.fleetItem
      const result = outcome(b, i, breakdown!)
      return {
        subject: `${ref}: your replacement machine is on site`,
        heading: 'Your replacement is on site',
        intro: [hello, `The ${unitLabel(i.fleetItem)} has taken over from the ${unitLabel(before)}. Your rate and agreement stay the same. ${result.email}`],
        rows: [['Starting meter', meter(i, i.startMeterReading)], ...result.rows],
        outro: [contactLine()],
        action: view,
        sms: fit((m) => `${business.name}: ${m} (${i.fleetItem.registrationOrAssetCode}) replaces ${before.registrationOrAssetCode} on ${ref}. ${result.sms}`, i.fleetItem.name),
      }
    }
    case 'MACHINE_RETURNED': {
      const left = all.filter((i) => i.itemStatus === 'ON_SITE' || i.itemStatus === 'RESERVED').length
      const rest = `${left} more ${left === 1 ? 'machine is' : 'machines are'} still on this booking`
      return {
        subject: `${ref}: the ${items[0].fleetItem.name} is back with us`,
        heading: 'One machine is back',
        intro: [hello, `The ${named(items)} is back at our yard and off hire. ${rest}, and nothing changes for ${left === 1 ? 'it' : 'them'}.`],
        rows: [
          ['Starting meter', meter(items[0], items[0].startMeterReading)],
          ['Closing meter', meter(items[0], items[0].endMeterReading)],
        ],
        action: view,
        sms: fit((m) => `${business.name}: ${m} is off hire from lease ${ref}. ${rest}.`, items[0].fleetItem.name),
      }
    }
    case 'MACHINE_REMOVED': {
      const total = b.totalQuoteAmount ?? 0
      return {
        subject: `${ref}: the ${items[0].fleetItem.name} is no longer on your booking`,
        heading: 'A change to your booking',
        intro: [hello, `The ${named(items)} has been taken off your booking. Everything else stays as agreed.`],
        rows: [
          ...(reason ? [['Reason', reason] as Row] : []),
          ...all.filter((i) => i.itemStatus !== 'RETURNED').map((i): Row => [unitLabel(i.fleetItem), 'Still on your booking']),
        ],
        total: ['New total', formatKes(total)],
        outro: [...(paid > total ? [`You have paid ${formatKes(paid - total)} more than the new total. Our finance team will contact you about it.`] : []), contactLine()],
        action: view,
        sms: fit((m) => `${business.name}: ${m} is off booking ${ref}. Total ${formatKes(total)}. ${url}`, items[0].fleetItem.name),
      }
    }
    case 'COMPLETED':
      return {
        subject: `${ref}: lease complete`,
        heading: 'Your lease is complete',
        intro: [hello, `${capitalise(yours)} ${one ? 'is' : 'are all'} back at our yard and off hire. Thank you for leasing with us.`],
        rows: one
          ? [
              ['Starting meter', meter(items[0], items[0].startMeterReading)],
              ['Closing meter', meter(items[0], items[0].endMeterReading)],
            ]
          : items.map((i): Row => [unitLabel(i.fleetItem), `${meter(i, i.startMeterReading)} to ${meter(i, i.endMeterReading)}`]),
        action: view,
        sms: fit((m) => `${business.name}: lease ${ref} is complete and ${m} ${is} off hire. Thank you for leasing with us.`, brief(items)),
      }
    case 'QUOTE_ACCEPTED': {
      const online = currentRevision(b)!.acceptedVia === 'ONLINE'
      return {
        subject: `${ref}: thank you, your quote is accepted`,
        heading: 'You accepted the quote',
        intro: [hello, `Thank you. ${online ? 'You accepted' : 'You told us that you accept'} version ${currentRevision(b)!.number} of the quote for ${yours}. We will now check that ${one ? 'the machine is' : 'the machines are'} free and reserve ${it} for you.`],
        total: ['Total', formatKes(b.totalQuoteAmount ?? 0)],
        outro: ['There is nothing to pay yet. We will write to you as soon as it is reserved, with how to pay and by when.', contactLine()],
        action: view,
      }
    }
    case 'QUOTE_DECLINED':
      return {
        subject: `${ref}: you declined the quote`,
        heading: 'You declined the quote',
        intro: [hello, `We have closed ${ref} as you asked, and there is nothing to pay. Thank you for considering us.`],
        rows: [['Your reason', b.closureReason ?? '']],
        outro: ['If something changes, we are glad to quote again.', contactLine()],
        action: { label: 'See available machines', url: `${config.publicSiteUrl}/fleet` },
      }
    case 'REJECTED':
      return {
        subject: `${ref}: we cannot offer this lease`,
        heading: 'We cannot offer this lease',
        intro: [hello, `Thank you for coming to us. We looked at your request for ${one ? yours : named(items)}, and we are sorry that we cannot go ahead with it.`],
        rows: [['Reason', b.closureReason ?? '']],
        outro: ['Another machine or different dates may well work. We are glad to help you find one.', contactLine()],
        action: { label: 'See available machines', url: `${config.publicSiteUrl}/fleet` },
        sms: plain(`${business.name}: sorry, we cannot go ahead with request ${ref}. The reason is in our email. Questions? Call us.${smsPhone()}`),
      }
    case 'CANCELLED':
      return {
        subject: `${ref}: booking cancelled`,
        heading: 'Your booking is cancelled',
        intro: [hello, `Booking ${ref} for ${yours} has been cancelled and the ${machine} ${is} no longer reserved for you.`],
        rows: [['Reason', b.closureReason ?? '']],
        outro: [...(paid > 0 ? [`We have ${formatKes(paid)} from you on this booking. Our finance team will contact you about it.`] : []), contactLine()],
        action: { label: 'See available machines', url: `${config.publicSiteUrl}/fleet` },
        sms: plain(`${business.name}: booking ${ref} is cancelled. The reason is in our email. Questions? Call us.${smsPhone()}`),
      }
  }
}

export function staffMessage(event: StaffEvent, b: BookingWithItems, items: ItemWithUnit[]): Message {
  const url = `${config.publicSiteUrl}/staff?booking=${b.id}`
  const people: Row[] = [
    ['Client', `${b.clientName}, ${b.companyName}`],
    ['Phone', b.clientPhone ?? 'Not recorded'],
    ['Email', b.clientEmail],
    ['Site', b.siteLocation],
  ]
  if (event === 'QUOTE_ACCEPTED' || event === 'QUOTE_DECLINED') {
    const accepted = event === 'QUOTE_ACCEPTED'
    return {
      subject: `${b.referenceCode}: quote ${accepted ? 'accepted' : 'declined'} by ${b.companyName}`,
      heading: accepted ? 'A quote was accepted' : 'A quote was declined',
      intro: [accepted ? `${b.companyName} accepted version ${currentRevision(b)!.number}. Approve the booking to reserve the machines and ask for payment.` : `${b.companyName} declined the quote. The booking is closed.`],
      rows: [...(accepted ? [] : [['Their reason', b.closureReason ?? ''] as Row]), ...people],
      total: ['Total', formatKes(b.totalQuoteAmount ?? 0)],
      action: { label: 'Open in the dashboard', url },
    }
  }
  if (event === 'NEW_REQUEST') {
    const what = items.length === 1 ? `${items[0].fleetItem.name}, ${termText(items[0])}` : `${items.length} machines`
    return {
      subject: `New request ${b.referenceCode}: ${what}`,
      heading: 'New quote request',
      intro: [`${b.referenceCode} is waiting for review.`],
      rows: [...people, ...items.map((i): Row => [unitLabel(i.fleetItem), `${termText(i)} from ${day(i.startDate)}`])],
      action: { label: 'Open in the dashboard', url },
      sms: fit((m) => `New request ${b.referenceCode}: ${m}${items.length === 1 ? `, ${termText(items[0])}` : ''}. ${cut(b.companyName, 24)}, ${cut(b.siteLocation, 24)}.`, brief(items)),
    }
  }
  if (event === 'HOLD_EXPIRED') {
    const deadline = b.holdExpiresAt ? formatDateTime(b.holdExpiresAt) : 'an earlier deadline'
    return {
      subject: `Hold expired: ${b.referenceCode}, ${b.companyName}`,
      heading: 'Payment hold expired',
      intro: [
        `The payment hold for ${b.referenceCode} expired on ${deadline}.`,
        'Check M-Pesa and bank statements for an unrecorded payment before releasing the booking. If no payment has arrived, cancel it manually in the dashboard to free the machine.',
      ],
      rows: [
        ...items.map((i): Row => ['Machine', unitLabel(i.fleetItem)]),
        ['Upfront due', formatKes(upfrontDue(b))],
        ['Paid so far', formatKes(netPaid(b))],
        ...people,
      ],
      action: { label: 'Open in the dashboard', url },
      sms: fit((m) => `HOLD EXPIRED ${b.referenceCode}: ${m}. ${cut(b.companyName, 24)} ${b.clientPhone ?? ''}. Check payment or cancel.`, brief(items)),
    }
  }
  if (event === 'PAYMENT_LATE') {
    const owed = formatKes(owedBy(b, new Date()))
    return {
      subject: `Payment late: ${b.referenceCode}, ${owed}`,
      heading: 'A monthly payment is late',
      intro: [`${named(items)} on ${b.referenceCode} ${items.length === 1 ? 'is' : 'are'} on site past the last month paid for.`],
      rows: [...items.map((i): Row => [unitLabel(i.fleetItem), `Paid through ${day(i.paidThroughDate)}`]), ...people],
      total: ['Owed now', owed],
      action: { label: 'Open in the dashboard', url },
      sms: fit((m) => `PAYMENT LATE ${b.referenceCode}: ${owed} owed, ${m}. ${cut(b.clientName, 24)} ${b.clientPhone ?? ''}`, brief(items)),
    }
  }
  return {
    subject: `Overdue: ${b.referenceCode}, ${brief(items)}`,
    heading: 'Lease overdue',
    intro: [`${named(items)} on ${b.referenceCode} ${items.length === 1 ? 'has' : 'have'} passed the end date and ${items.length === 1 ? 'has' : 'have'} not been returned.`],
    rows: [...items.map((i): Row => [unitLabel(i.fleetItem), `Ended ${day(i.endDate)}`]), ...people],
    action: { label: 'Open in the dashboard', url },
    sms: fit((m) => `OVERDUE ${b.referenceCode}: ${m} at ${cut(b.siteLocation, 30)}. ${cut(b.clientName, 24)} ${b.clientPhone ?? ''}`, brief(items)),
  }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
/** Every value goes through this, because names, companies and sites are typed by the public. */
const esc = (value: string) => value.replace(/[&<>"']/g, (c) => ENTITIES[c])

export function renderHtml(m: Message): string {
  const c = brand.colours
  const p = (text: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:${c.charcoal}">${esc(text)}</p>`
  const row = ([k, v]: [string, string], strong = false) =>
    `<tr><td style="padding:10px 12px 10px 0;border-top:1px solid ${c.line};font-size:14px;color:${strong ? c.ink : c.muted};${strong ? 'font-weight:700' : ''}">${esc(k)}</td>` +
    `<td align="right" style="padding:10px 0;border-top:1px solid ${c.line};font-size:${strong ? 17 : 14}px;font-weight:${strong ? 700 : 600};color:${c.ink}">${esc(v)}</td></tr>`
  const tableOf = (rows: [string, string][] = [], total?: [string, string]) =>
    rows.length || total
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 20px">${rows.map((r) => row(r)).join('')}${total ? row(total, true) : ''}</table>`
      : ''
  const button = m.action
    ? `<a href="${esc(m.action.url)}" style="display:inline-block;margin:6px 0 4px;padding:13px 22px;background:${c.accent};color:${c.ink};font-size:15px;font-weight:700;text-decoration:none;border-radius:4px">${esc(m.action.label)}</a>`
    : ''
  const footer = [business.name, business.yard, business.phone, business.email, business.demo ? DEMO_NOTE : ''].filter(Boolean).map(esc).join('<br>')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(m.subject)}</title></head>
<body style="margin:0;padding:24px 12px;background:${c.fog};font-family:Arial,Helvetica,sans-serif">
<table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;margin:0 auto;background:#fff">
<tr><td style="padding:18px 28px;background:${c.ink};border-bottom:5px solid ${c.accent};color:#fff;font-size:18px;font-weight:700">${esc(business.name)}</td></tr>
<tr><td style="padding:28px"><h1 style="margin:0 0 16px;font-size:23px;line-height:1.25;color:${c.ink}">${esc(m.heading)}</h1>
${m.intro.map(p).join('')}${tableOf(m.rows, m.total)}${(m.outro ?? []).map(p).join('')}${tableOf(m.payment)}${button}</td></tr>
<tr><td style="padding:18px 28px;background:${c.paper};font-size:12px;line-height:1.6;color:${c.muted}">${footer}</td></tr>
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

type AlertSubject = { bookingId: string; label: string } | { inquiryId: string; label: string } | { fleetItemId: string; label: string }

async function deliver(event: string, about: AlertSubject, message: Message, email: string | null | undefined, phone: string | null | undefined) {
  const attempts = await Promise.all([
    email ? sendEmail({ to: email, subject: message.subject, html: renderHtml(message), text: renderText(message) }).then((result) => ({ channel: 'email', to: email, result })) : null,
    phone && message.sms ? sendSms(phone, message.sms).then((result) => ({ channel: 'sms', to: phone, result })) : null,
  ])
  const made = attempts.filter((a): a is { channel: string; to: string; result: DeliveryResult } => a !== null)
  for (const { channel, result } of made) {
    if (result.status === 'FAILED') console.error(`[notify] ${event} ${channel} for ${about.label} failed: ${result.error}`)
  }
  await prisma.auditLog.createMany({
    data: made.map(({ channel, to, result }) => ({
      bookingId: 'bookingId' in about ? about.bookingId : null,
      fleetItemId: 'fleetItemId' in about ? about.fleetItemId : null,
      action: `NOTIFICATION_${result.status}`,
      metadata: { event, ...('inquiryId' in about ? { inquiryId: about.inquiryId } : {}), channel, to, ...(result.status === 'FAILED' ? { error: result.error } : {}) },
    })),
  })
  return made.some((a) => a.result.status !== 'FAILED')
}

/** Clients abroad are told everything by email. (A number that is neither stays in, so that staff see the SMS fail.) */
const smsNumber = (phone: string | null) => (phone && phone.startsWith('+') && !isKenyan(phone) ? null : phone)

/** Sends email and SMS to the client. Resolves true if at least one was accepted. */
export const notifyClient = (event: ClientEvent, b: BookingWithItems, details?: Details) =>
  deliver(event, { bookingId: b.id, label: b.referenceCode }, clientMessage(event, b, details), b.clientEmail, smsNumber(b.clientPhone))

/** Alerts staff. With no staff contact configured it logs once and counts as handled, so the worker does not loop. */
async function alertStaff(event: string, about: AlertSubject, message: Message, urgent: boolean) {
  const { staffInbox } = config.email
  const { staffPhone } = config.sms
  if (!staffInbox && !staffPhone) {
    console.warn(`[notify] no STAFF_NOTIFICATION_EMAIL or STAFF_NOTIFICATION_PHONE set. ${message.sms ?? message.subject}`)
    return true
  }
  // SMS only for what cannot wait.
  return deliver(event, about, message, staffInbox, urgent ? staffPhone : null)
}

export const notifyStaff = (event: StaffEvent, b: BookingWithItems, items = liveItems(b)) =>
  alertStaff(event, { bookingId: b.id, label: b.referenceCode }, staffMessage(event, b, items), event === 'LEASE_OVERDUE' || event === 'HOLD_EXPIRED')

export function complianceExpiryMessage(unit: Pick<FleetItem, 'id' | 'name' | 'registrationOrAssetCode'>, kind: ComplianceKind, expiry: Date, now = new Date()): Message {
  const expired = nairobiDay(expiry) < nairobiDay(now)
  const doc = kind === 'INSURANCE' ? 'Insurance' : 'NTSA inspection'
  const shortDoc = kind === 'INSURANCE' ? 'INSURANCE' : 'NTSA'
  const dayText = formatDate(expiry)
  return {
    subject: `${doc} ${expired ? 'expired' : 'expiring'}: ${unit.registrationOrAssetCode}`,
    heading: `${doc} ${expired ? 'has expired' : 'is expiring soon'}`,
    intro: [
      `${unitLabel(unit)} ${expired ? `has ${doc.toLowerCase()} that expired on ${dayText}.` : `has ${doc.toLowerCase()} expiring on ${dayText}.`}`,
      expired ? 'Handover and breakdown replacement dispatch are blocked for this unit until the renewal date is updated in Fleet.' : 'Renew it and update the expiry date in Fleet before it lapses.',
    ],
    rows: [['Unit', unitLabel(unit)], ['Document', doc], ['Expiry date', dayText]],
    action: { label: 'Open Fleet', url: `${config.publicSiteUrl}/staff/fleet` },
    sms: fit((m) => `${shortDoc} ${expired ? 'EXPIRED' : 'EXPIRING'}: ${m} (${unit.registrationOrAssetCode}) ${expired ? 'expired' : 'due'} ${shortDate(expiry)}. Renew in Fleet.`, unit.name),
  }
}

export const notifyComplianceExpiry = (unit: Pick<FleetItem, 'id' | 'name' | 'registrationOrAssetCode'>, kind: ComplianceKind, expiry: Date, now = new Date()) =>
  alertStaff(kind === 'INSURANCE' ? 'INSURANCE_EXPIRY' : 'NTSA_EXPIRY', { fleetItemId: unit.id, label: unitLabel(unit) }, complianceExpiryMessage(unit, kind, expiry, now), true)

export const inquiryMessage = (inquiry: Pick<Inquiry, 'name' | 'phone' | 'message'>): Message => ({
  subject: `Callback: ${inquiry.name}`,
  heading: 'Someone would like a call back',
  intro: [inquiry.message],
  rows: [['Name', inquiry.name], ['Phone', inquiry.phone]],
  action: { label: 'Open callbacks', url: `${config.publicSiteUrl}/staff/callbacks` },
  sms: plain(`Callback request: ${cut(inquiry.name, 60)}, ${inquiry.phone}.`),
})
/** Someone is waiting by the phone, so this one also goes by SMS. */
export const notifyInquiry = (inquiry: Inquiry) => alertStaff('NEW_INQUIRY', { inquiryId: inquiry.id, label: `the callback for ${inquiry.name}` }, inquiryMessage(inquiry), true)

/** Tells one side that the other has written on the booking. Email only. The page is where the answer goes, so both have the whole conversation. */
export function postedMessage(to: 'CLIENT' | 'STAFF', b: BookingWithItems, body: string): Message {
  const said = body.split(/\n+/)
  if (to === 'CLIENT') {
    return {
      subject: `${b.referenceCode}: a message from ${business.name}`,
      heading: 'You have a message from us',
      intro: [`Hello ${b.clientName}, our team wrote to you about ${b.referenceCode}:`, ...said],
      outro: ['Please answer on your booking page, so that everything about this hire stays in one place.', contactLine()],
      action: { label: 'Read and answer', url: `${trackingUrl(b.referenceCode)}#messages` },
    }
  }
  return {
    subject: `${b.referenceCode}: a message from ${b.companyName}`,
    heading: 'A client wrote to you',
    intro: [`${b.clientName}, ${b.companyName}, wrote on ${b.referenceCode}:`, ...said],
    action: { label: 'Open and answer', url: `${config.publicSiteUrl}/staff?booking=${b.id}` },
  }
}
export const notifyPosted = (to: 'CLIENT' | 'STAFF', b: BookingWithItems, body: string) => {
  const about = { bookingId: b.id, label: b.referenceCode }
  return to === 'CLIENT' ? deliver('MESSAGE_TO_CLIENT', about, postedMessage(to, b, body), b.clientEmail, null) : alertStaff('MESSAGE_TO_STAFF', about, postedMessage(to, b, body), false)
}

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
