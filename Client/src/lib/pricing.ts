/** Mirrors Server/src/lib/pricing.ts for live previews. The server's figures are the ones that count. */
const vatOn = (amount: number) => Math.round(amount * 0.16)

export function previewQuote(lines: { monthlyRate: number; months: number; mobilizationFee: number }[], applyVat: boolean) {
  const sum = (of: (line: (typeof lines)[number]) => number) => lines.reduce((total, line) => total + of(line), 0)
  const rental = sum((l) => l.monthlyRate * l.months)
  const transport = sum((l) => l.mobilizationFee)
  const upfront = sum((l) => l.monthlyRate) + transport
  const vat = applyVat ? vatOn(rental + transport) : 0
  return { rental, transport, vat, total: rental + transport + vat, upfront: upfront + (applyVat ? vatOn(upfront) : 0) }
}
