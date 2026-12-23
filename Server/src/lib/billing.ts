import { addDays, addMonths, nairobiDay } from './dates'
import { liveItems, withVat, type Line } from './pricing'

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

/** Gross paid, refunded, net paid, remaining balance, and overpayment for a booking. */
export function balanceSummary(booking: { totalQuoteAmount: number | null; amountPaid: number | null; refunds?: { amountKes: number }[] }) {
  const grossPaid = booking.amountPaid ?? 0
  const refunded = totalRefunded(booking)
  const net = Math.max(0, grossPaid - refunded)
  const total = booking.totalQuoteAmount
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
    const months = Array.from({ length: item.durationMonths }, (_, n): Charge => {
      if (n === 0) return { itemId: item.id, month: true, net: item.monthlyRateSnapshot + (item.mobilizationFee ?? 0), due: -Infinity }
      const starts = activatedAt ? monthEnd(item, activatedAt, n).getTime() : Infinity
      // Months after an early return are settled last, so they never take money meant for machines still working.
      return { itemId: item.id, month: true, net: item.monthlyRateSnapshot, due: returnedAt && starts >= returnedAt.getTime() ? Infinity : starts }
    })
    const transport = item.breakdowns.filter((b) => b.transportKes > 0).map((b): Charge => ({ itemId: item.id, month: false, net: b.transportKes, due: b.resolvedAt!.getTime() }))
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
    return { ...charge, cost: withVat(Math.max(0, net - credits), booking.vatRate) }
  })
}

/** Months covered for one machine, and the day the next one starts (null until it is on site). */
export function paidThrough(booking: BillableBooking, item: BillableItem): { months: number; date: Date | null } {
  const paid = netPaid(booking)
  const months = schedule(booking).filter((c) => c.itemId === item.id && c.month && c.cost <= paid).length
  return { months, date: item.activatedAt && monthEnd(item, item.activatedAt, months) }
}

/** What is still missing to cover everything that falls due up to and including this day. */
export function owedBy(booking: BillableBooking, date: Date): number {
  const day = nairobiDay(date)
  const due = schedule(booking).filter((c) => c.due === -Infinity || (c.due !== Infinity && nairobiDay(new Date(c.due)) <= day))
  return Math.max(0, (due.at(-1)?.cost ?? 0) - netPaid(booking))
}

/** The next payment to expect, with anything already late included. Null when nothing dated is unpaid. */
export function nextPayment(booking: BillableBooking, now: Date): { amountKes: number; dueDate: Date; late: boolean } | null {
  const paid = netPaid(booking)
  const next = schedule(booking).find((c) => c.cost > paid)
  if (!next || next.due === Infinity) return null
  const dueDate = next.due === -Infinity ? now : new Date(next.due)
  return { amountKes: owedBy(booking, dueDate > now ? dueDate : now), dueDate, late: nairobiDay(dueDate) < nairobiDay(now) }
}
