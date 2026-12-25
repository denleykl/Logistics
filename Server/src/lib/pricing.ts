export const formatKes = (amount: number) => `KES ${amount.toLocaleString('en-KE')}`

/** 0.16 -> "16%", 0.145 -> "14.5%" */
export const percent = (rate: number) => `${Number((rate * 100).toFixed(2))}%`

/** `rate` is the booking's own (booking.vatRate), fixed when its quote was sent. Null: no VAT on this one. */
export const withVat = (amount: number, rate: number | null) => amount + Math.round(amount * (rate ?? 0))
const sum = <T>(list: T[], of: (entry: T) => number) => list.reduce((total, entry) => total + of(entry), 0)

export type LeaseUnit = 'MONTHS' | 'DAYS'

export interface Line {
  leaseUnit?: LeaseUnit
  duration?: number
  monthlyRateSnapshot: number
  dailyRateSnapshot?: number | null
  fleetItem?: { dailyRateKes?: number | null } | object
  durationMonths: number
  mobilizationFee: number | null
  holdoverFeeKes?: number
  breakdowns?: { creditKes: number; transportKes: number }[]
}

export const lineUnit = (l: Pick<Line, 'leaseUnit'>): LeaseUnit => l.leaseUnit ?? 'MONTHS'
export const lineDuration = (l: Pick<Line, 'duration' | 'durationMonths'>): number => l.duration ?? l.durationMonths

/** Hire subtotal for one line (before mobilization and VAT), applying the monthly cap on daily hires. */
export function lineHire(l: Pick<Line, 'leaseUnit' | 'duration' | 'durationMonths' | 'monthlyRateSnapshot' | 'dailyRateSnapshot' | 'fleetItem'>) {
  const duration = lineDuration(l)
  if (lineUnit(l) === 'DAYS') {
    const fallbackDaily =
      l.fleetItem && 'dailyRateKes' in l.fleetItem && typeof l.fleetItem.dailyRateKes === 'number'
        ? l.fleetItem.dailyRateKes
        : 0
    const rawHire = (l.dailyRateSnapshot ?? fallbackDaily) * duration
    const monthlyCapApplied = rawHire > l.monthlyRateSnapshot
    return { rawHire, hireSubtotal: Math.min(rawHire, l.monthlyRateSnapshot), monthlyCapApplied }
  }
  const rawHire = l.monthlyRateSnapshot * duration
  return { rawHire, hireSubtotal: rawHire, monthlyCapApplied: false }
}

/** Upfront net subtotal (before VAT) for one line: month 1 + mobilization for MONTHS, 100% of hire + mobilization for DAYS. */
export const lineUpfrontNet = (l: Line) =>
  (lineUnit(l) === 'DAYS' ? lineHire(l).hireSubtotal : l.monthlyRateSnapshot) + (l.mobilizationFee ?? 0)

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
  const hires = lines.map(lineHire)
  const rental = sum(hires, (h) => h.hireSubtotal)
  const monthlyCapApplied = hires.some((h) => h.monthlyCapApplied)
  const mobilization = sum(lines, (l) => l.mobilizationFee ?? 0)
  const { credits, replacementTransport, holdoverFees } = adjustments(lines)
  const net = rental + mobilization + replacementTransport + holdoverFees - credits
  const total = withVat(net, vatRate)
  return { rental, mobilization, vatAmount: vatRate === null ? null : total - net, total, monthlyCapApplied }
}

/** Required payment before dispatch: month 1 + mobilization for MONTHS items, 100% hire + mobilization for DAYS items (+ VAT). */
export function upfrontDue(booking: { vatRate: number | null; items: (Line & { removedAt: Date | null })[] }) {
  return withVat(sum(liveItems(booking), lineUpfrontNet), booking.vatRate)
}

/** Rent for days a machine could not work. `divisor` is the booking's own (booking.breakdownCreditDivisor). */
export const dailyCredit = (monthlyRate: number, days: number, divisor: number) => Math.round((monthlyRate / divisor) * days)
