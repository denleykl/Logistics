export const formatKes = (amount: number) => `KES ${amount.toLocaleString('en-KE')}`

/** 0.16 -> "16%", 0.145 -> "14.5%" */
export const percent = (rate: number) => `${Number((rate * 100).toFixed(2))}%`

/** `rate` is the booking's own (booking.vatRate), fixed when its quote was sent. Null: no VAT on this one. */
export const withVat = (amount: number, rate: number | null) => amount + Math.round(amount * (rate ?? 0))
const sum = <T>(list: T[], of: (entry: T) => number) => list.reduce((total, entry) => total + of(entry), 0)

export interface Line {
  monthlyRateSnapshot: number
  durationMonths: number
  mobilizationFee: number | null
  holdoverFeeKes?: number
  breakdowns?: { creditKes: number; transportKes: number }[]
}

/** The machines that count: everything except those staff took off a booking that carried on. */
export const liveItems = <T extends { removedAt: Date | null }>(booking: { items: T[] }) => booking.items.filter((i) => i.removedAt === null)

/** What breakdowns and overdue returns changed on the bill, before VAT: rent credited, replacement transport, and holdover fees. */
export const adjustments = (lines: Line[]) => {
  const logs = lines.flatMap((l) => l.breakdowns ?? [])
  return {
    credits: sum(logs, (b) => b.creditKes),
    replacementTransport: sum(logs, (b) => b.transportKes),
    holdoverFees: sum(lines, (l) => l.holdoverFeeKes ?? 0),
  }
}

/** Adds up every machine and any breakdown/holdover adjustments, then applies VAT once to the lot. */
export function calculateQuote(lines: Line[], vatRate: number | null) {
  const rental = sum(lines, (l) => l.monthlyRateSnapshot * l.durationMonths)
  const mobilization = sum(lines, (l) => l.mobilizationFee ?? 0)
  const { credits, replacementTransport, holdoverFees } = adjustments(lines)
  const net = rental + mobilization + replacementTransport + holdoverFees - credits
  const total = withVat(net, vatRate)
  return { rental, mobilization, vatAmount: vatRate === null ? null : total - net, total }
}

/** Month 1 + mobilization for every machine (+ VAT on both, if the quote has VAT). Must be received before dispatch. */
export function upfrontDue(booking: { vatRate: number | null; items: (Line & { removedAt: Date | null })[] }) {
  return withVat(sum(liveItems(booking), (l) => l.monthlyRateSnapshot + (l.mobilizationFee ?? 0)), booking.vatRate)
}

/** Rent for days a machine could not work. `divisor` is the booking's own (booking.breakdownCreditDivisor). */
export const dailyCredit = (monthlyRate: number, days: number, divisor: number) => Math.round((monthlyRate / divisor) * days)
