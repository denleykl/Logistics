/** Mirrors Server/src/lib/pricing.ts for live previews. The server's figures are the ones that count. */
const vatOn = (amount: number) => Math.round(amount * 0.16)

export function previewQuote(input: { monthlyRate: number; months: number; mobilizationFee: number; applyVat: boolean }) {
  const rental = input.monthlyRate * input.months
  const subtotal = rental + input.mobilizationFee
  const upfront = input.monthlyRate + input.mobilizationFee
  const vat = input.applyVat ? vatOn(subtotal) : 0
  return { rental, vat, total: subtotal + vat, upfront: upfront + (input.applyVat ? vatOn(upfront) : 0) }
}
