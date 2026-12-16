/** Kenyan standard VAT rate. */
export const VAT_RATE = 0.16

export const formatKes = (amount: number) => `KES ${amount.toLocaleString('en-KE')}`

const vatOn = (amount: number) => Math.round(amount * VAT_RATE)

export function calculateQuote(input: { monthlyRate: number; months: number; mobilizationFee: number; applyVat: boolean }) {
  const rental = input.monthlyRate * input.months
  const subtotal = rental + input.mobilizationFee
  const vatAmount = input.applyVat ? vatOn(subtotal) : null
  return { rental, subtotal, vatAmount, total: subtotal + (vatAmount ?? 0) }
}

/** Month 1 + mobilization (+ VAT on both, if the quote has VAT). Must be received before dispatch. */
export function upfrontDue(booking: { monthlyRateSnapshot: number; mobilizationFee: number | null; vatAmount: number | null }) {
  const subtotal = booking.monthlyRateSnapshot + (booking.mobilizationFee ?? 0)
  return subtotal + (booking.vatAmount === null ? 0 : vatOn(subtotal))
}
