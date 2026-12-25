import { addDays, addInclusiveDays, addMonths, daysBetween, nairobiDay } from './dates'
import { calculateQuote, dailyCredit, lineDuration, lineHire, lineUnit, liveItems, withVat, type LeaseUnit, type Line } from './pricing'

/**
 * Who has paid for what. Receipts belong to the booking, not to a machine, so every charge on the
 * booking is put in the order it falls due and the money received is laid against that list, oldest
 * first. Nothing here is stored except each machine's paid-through date, which is kept on the item so
 * the worker can search by it.
 */
export interface BillableItem extends Line {
  id: string
  removedAt: Date | null
  activatedAt: Date | null
  endDate?: Date | null
  returnedAt: Date | null
  breakdowns: { creditKes: number; transportKes: number; daysAdded: number; resolvedAt: Date | null }[]
}
export interface BillableBooking<T extends BillableItem = BillableItem> {
  /** Null: no VAT. */
  vatRate: number | null
  amountPaid: number | null
  /** Optional recorded refunds; omitted callers treat total refunded as 0. */
  refunds?: { amountKes: number }[]
  items: T[]
}

/** Total cash refunded to the client on this booking. */
export const totalRefunded = (booking: { refunds?: { amountKes: number }[] }): number =>
  (booking.refunds ?? []).reduce((total, r) => total + r.amountKes, 0)

/** Net cash held on this booking (verified payments minus recorded refunds). */
export const netPaid = (booking: { amountPaid: number | null; refunds?: { amountKes: number }[] }): number =>
  Math.max(0, (booking.amountPaid ?? 0) - totalRefunded(booking))

/** Nairobi calendar days past a machine's end date, excluding any open lessor-fault breakdown hold days. */
export function overdueDays(
  item: { endDate: Date | null; breakdowns?: { resolvedAt: Date | null; lessorFault: boolean; reportedAt: Date }[] },
  now: Date = new Date(),
): number {
  if (!item.endDate) return 0
  const raw = daysBetween(item.endDate, now)
  if (raw <= 0) return 0
  const openHold = item.breakdowns?.find((b) => b.resolvedAt === null && b.lessorFault)
  if (!openHold) return raw
  const holdStart = openHold.reportedAt > item.endDate ? openHold.reportedAt : item.endDate
  const holdDays = Math.max(0, daysBetween(holdStart, now))
  return Math.max(0, raw - holdDays)
}

/** Suggested whole-KES holdover fee before VAT. Daily hires use dailyRateSnapshot (falling back to monthlyRateSnapshot / divisor). */
export function suggestedHoldoverFee(
  monthlyRateSnapshot: number,
  days: number,
  divisor: number,
  options?: { leaseUnit?: LeaseUnit; dailyRateSnapshot?: number | null },
): number {
  if (days <= 0) return 0
  if (options?.leaseUnit === 'DAYS' && options.dailyRateSnapshot != null && options.dailyRateSnapshot > 0) {
    return options.dailyRateSnapshot * days
  }
  return dailyCredit(monthlyRateSnapshot, days, divisor)
}

/** Total holdover fees (before VAT) recorded on live machines in a booking. */
export const totalHoldover = (booking: { items?: { removedAt?: Date | null; holdoverFeeKes?: number }[] }): number =>
  (booking.items ?? []).filter((i) => (i.removedAt ?? null) === null).reduce((total, i) => total + (i.holdoverFeeKes ?? 0), 0)

/** Gross paid, refunded, net paid, remaining balance, and overpayment for a booking. */
export function balanceSummary(booking: {
  totalQuoteAmount: number | null
  amountPaid: number | null
  refunds?: { amountKes: number }[]
  vatRate?: number | null
  items?: (Line & { removedAt?: Date | null })[]
}) {
  const grossPaid = booking.amountPaid ?? 0
  const refunded = totalRefunded(booking)
  const net = Math.max(0, grossPaid - refunded)
  const total =
    booking.totalQuoteAmount !== null
      ? booking.totalQuoteAmount
      : booking.items
        ? calculateQuote(booking.items.filter((i) => (i.removedAt ?? null) === null), booking.vatRate ?? null).total
        : null
  return {
    grossPaid,
    refunded,
    netPaid: net,
    remaining: total === null ? 0 : Math.max(0, total - net),
    overpayment: total === null ? 0 : Math.max(0, net - total),
  }
}

interface Charge {
  itemId: string
  month: boolean
  net: number
  /** -Infinity: due before delivery. Infinity: no date yet, because the machine is not on site. */
  due: number
}

/** The day a lease's nth month ends. Breakdown days push every later month back. */
const monthEnd = (item: BillableItem, start: Date, n: number) => addDays(addMonths(start, n), item.breakdowns.reduce((days, b) => days + b.daysAdded, 0))

function chargesOf(booking: BillableBooking): Charge[] {
  const charges = liveItems(booking).flatMap((item) => {
    const { activatedAt, returnedAt } = item
    const transport = item.breakdowns.filter((b) => b.transportKes > 0).map((b): Charge => ({ itemId: item.id, month: false, net: b.transportKes, due: b.resolvedAt!.getTime() }))
    if (lineUnit(item) === 'DAYS') {
      const { hireSubtotal } = lineHire(item)
      // Daily hires are 100% upfront with no recurring monthly instalment schedule.
      const upfront: Charge = { itemId: item.id, month: false, net: hireSubtotal + (item.mobilizationFee ?? 0), due: -Infinity }
      return [upfront, ...transport]
    }
    const count = lineDuration(item)
    const months = Array.from({ length: count }, (_, n): Charge => {
      if (n === 0) return { itemId: item.id, month: true, net: item.monthlyRateSnapshot + (item.mobilizationFee ?? 0), due: -Infinity }
      const starts = activatedAt ? monthEnd(item, activatedAt, n).getTime() : Infinity
      // Months after an early return are settled last, so they never take money meant for machines still working.
      return { itemId: item.id, month: true, net: item.monthlyRateSnapshot, due: returnedAt && starts >= returnedAt.getTime() ? Infinity : starts }
    })
    return [...months, ...transport]
  })
  return charges.sort((a, b) => (a.due === b.due ? 0 : a.due < b.due ? -1 : 1))
}

/** Every charge with the total that must have been received for it to be covered. VAT is applied to the running total, so the last one equals the quote to the shilling. */
function schedule(booking: BillableBooking) {
  const credits = liveItems(booking).flatMap((i) => i.breakdowns).reduce((total, b) => total + b.creditKes, 0)
  let net = 0
  return chargesOf(booking).map((charge) => {
    net += charge.net
    return { ...charge, netTotal: net, cost: withVat(Math.max(0, net - credits), booking.vatRate) }
  })
}

/** Months covered for one machine (or full duration for a paid DAYS item), and the day paid through (null until it is on site). */
export function paidThrough(booking: BillableBooking, item: BillableItem): { months: number; date: Date | null } {
  const paid = netPaid(booking)
  if (lineUnit(item) === 'DAYS') {
    const upfront = schedule(booking).find((c) => c.itemId === item.id && c.due === -Infinity)
    const covered = Boolean(upfront && upfront.cost <= paid)
    if (!item.activatedAt) return { months: covered ? lineDuration(item) : 0, date: null }
    if (!covered) return { months: 0, date: item.activatedAt }
    const end = item.endDate ?? addDays(addInclusiveDays(item.activatedAt, lineDuration(item)), item.breakdowns.reduce((days, b) => days + b.daysAdded, 0))
    return { months: lineDuration(item), date: end }
  }
  const months = schedule(booking).filter((c) => c.itemId === item.id && c.month && c.cost <= paid).length
  return { months, date: item.activatedAt && monthEnd(item, item.activatedAt, months) }
}

/** What is still missing to cover everything that falls due up to and including this day. */
export function owedBy(booking: BillableBooking, date: Date): number {
  const day = nairobiDay(date)
  const live = liveItems(booking)
  const credits = live.flatMap((i) => i.breakdowns).reduce((total, b) => total + b.creditKes, 0)
  const allReturned = live.length > 0 && live.every((i) => i.returnedAt !== null)
  const latestReturn = allReturned ? live.map((i) => i.returnedAt!).sort((a, b) => b.getTime() - a.getTime())[0] : null
  const sched = schedule(booking)
  const baseNet =
    allReturned && latestReturn && nairobiDay(latestReturn) <= day
      ? sched.at(-1)?.netTotal ?? 0
      : sched.filter((c) => c.due === -Infinity || (c.due !== Infinity && nairobiDay(new Date(c.due)) <= day)).at(-1)?.netTotal ?? 0
  const holdoverNet = live
    .filter((i) => (i.holdoverFeeKes ?? 0) > 0 && (i.returnedAt === null || nairobiDay(i.returnedAt) <= day))
    .reduce((total, i) => total + (i.holdoverFeeKes ?? 0), 0)
  if (baseNet === 0 && holdoverNet === 0) return 0
  const dueTotal = withVat(Math.max(0, baseNet + holdoverNet - credits), booking.vatRate)
  return Math.max(0, dueTotal - netPaid(booking))
}

/** The next payment to expect, with anything already late included. Null when nothing dated is unpaid. */
export function nextPayment(booking: BillableBooking, now: Date): { amountKes: number; dueDate: Date; late: boolean } | null {
  const paid = netPaid(booking)
  const owedNow = owedBy(booking, now)
  const holdoverDates = liveItems(booking)
    .filter((i) => (i.holdoverFeeKes ?? 0) > 0 && i.returnedAt !== null)
    .map((i) => i.returnedAt!)
    .sort((a, b) => a.getTime() - b.getTime())
  const earliestHoldover = holdoverDates[0] ?? null
  const next = schedule(booking).find((c) => c.cost > paid)
  const nextDate = next && next.due !== Infinity ? (next.due === -Infinity ? now : new Date(next.due)) : null

  if (owedNow > 0 && earliestHoldover && (!nextDate || nairobiDay(earliestHoldover) < nairobiDay(nextDate))) {
    return { amountKes: owedNow, dueDate: earliestHoldover, late: nairobiDay(earliestHoldover) < nairobiDay(now) }
  }
  if (nextDate) {
    return { amountKes: owedBy(booking, nextDate > now ? nextDate : now), dueDate: nextDate, late: nairobiDay(nextDate) < nairobiDay(now) }
  }
  if (owedNow > 0) {
    const dueDate = earliestHoldover ?? now
    return { amountKes: owedNow, dueDate, late: nairobiDay(dueDate) < nairobiDay(now) }
  }
  return null
}
