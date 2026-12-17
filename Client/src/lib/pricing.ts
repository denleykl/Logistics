/** Mirrors Server/src/lib/pricing.ts for live previews. The server's figures are the ones that count. */

export function previewQuote(lines: { monthlyRate: number; months: number; mobilizationFee: number }[], vatRate: number | null) {
  const vatOn = (amount: number) => Math.round(amount * (vatRate ?? 0))
  const sum = (of: (line: (typeof lines)[number]) => number) => lines.reduce((total, line) => total + of(line), 0)
  const rental = sum((l) => l.monthlyRate * l.months)
  const transport = sum((l) => l.mobilizationFee)
  const upfront = sum((l) => l.monthlyRate) + transport
  const vat = vatOn(rental + transport)
  return { rental, transport, vat, total: rental + transport + vat, upfront: upfront + vatOn(upfront) }
}
