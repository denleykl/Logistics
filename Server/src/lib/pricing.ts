/** Kenyan standard VAT rate. */
export const VAT_RATE = 0.16

export const formatKes = (amount: number) => `KES ${amount.toLocaleString('en-KE')}`

const vatOn = (amount: number) => Math.round(amount * VAT_RATE)
const sum = <T>(list: T[], of: (entry: T) => number) => list.reduce((total, entry) => total + of(entry), 0)

interface Line {
  monthlyRateSnapshot: number
  durationMonths: number
  mobilizationFee: number | null
}

/** The machines that count: everything except those staff took off a booking that carried on. */
export const liveItems = <T extends { removedAt: Date | null }>(booking: { items: T[] }) => booking.items.filter((i) => i.removedAt === null)

/** Adds up every machine, then applies VAT once to the lot. */
export function calculateQuote(lines: Line[], applyVat: boolean) {
  const rental = sum(lines, (l) => l.monthlyRateSnapshot * l.durationMonths)
  const mobilization = sum(lines, (l) => l.mobilizationFee ?? 0)
  const vatAmount = applyVat ? vatOn(rental + mobilization) : null
  return { rental, mobilization, vatAmount, total: rental + mobilization + (vatAmount ?? 0) }
}

/** Month 1 + mobilization for every machine (+ VAT on both, if the quote has VAT). Must be received before dispatch. */
export function upfrontDue(booking: { vatEnabled: boolean; items: (Line & { removedAt: Date | null })[] }) {
  const subtotal = sum(liveItems(booking), (l) => l.monthlyRateSnapshot + (l.mobilizationFee ?? 0))
  return subtotal + (booking.vatEnabled ? vatOn(subtotal) : 0)
}
