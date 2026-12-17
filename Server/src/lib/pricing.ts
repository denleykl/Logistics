/** Kenyan standard VAT rate. */
export const VAT_RATE = 0.16

export const formatKes = (amount: number) => `KES ${amount.toLocaleString('en-KE')}`

export const withVat = (amount: number, vat: boolean) => amount + (vat ? Math.round(amount * VAT_RATE) : 0)
const sum = <T>(list: T[], of: (entry: T) => number) => list.reduce((total, entry) => total + of(entry), 0)

export interface Line {
  monthlyRateSnapshot: number
  durationMonths: number
  mobilizationFee: number | null
  breakdowns?: { creditKes: number; transportKes: number }[]
}

/** The machines that count: everything except those staff took off a booking that carried on. */
export const liveItems = <T extends { removedAt: Date | null }>(booking: { items: T[] }) => booking.items.filter((i) => i.removedAt === null)

/** What breakdowns changed on the bill, before VAT: rent credited, and transport the client has to cover. */
export const adjustments = (lines: Line[]) => {
  const logs = lines.flatMap((l) => l.breakdowns ?? [])
  return { credits: sum(logs, (b) => b.creditKes), replacementTransport: sum(logs, (b) => b.transportKes) }
}

/** Adds up every machine and any breakdown adjustments, then applies VAT once to the lot. */
export function calculateQuote(lines: Line[], applyVat: boolean) {
  const rental = sum(lines, (l) => l.monthlyRateSnapshot * l.durationMonths)
  const mobilization = sum(lines, (l) => l.mobilizationFee ?? 0)
  const { credits, replacementTransport } = adjustments(lines)
  const net = rental + mobilization + replacementTransport - credits
  const total = withVat(net, applyVat)
  return { rental, mobilization, vatAmount: applyVat ? total - net : null, total }
}

/** Month 1 + mobilization for every machine (+ VAT on both, if the quote has VAT). Must be received before dispatch. */
export function upfrontDue(booking: { vatEnabled: boolean; items: (Line & { removedAt: Date | null })[] }) {
  return withVat(sum(liveItems(booking), (l) => l.monthlyRateSnapshot + (l.mobilizationFee ?? 0)), booking.vatEnabled)
}

/** Rent for days a machine could not work. A month counts as 30 days. */
export const dailyCredit = (monthlyRate: number, days: number) => Math.round((monthlyRate / 30) * days)
