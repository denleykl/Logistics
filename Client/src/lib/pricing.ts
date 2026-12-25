/** Mirrors Server/src/lib/pricing.ts for live previews. The server's figures are the ones that count. */
import type { LeaseUnit } from './types'

export interface PreviewLine {
  leaseUnit?: LeaseUnit
  monthlyRate: number
  dailyRate?: number | null
  duration?: number
  months?: number
  mobilizationFee: number
}

export function previewLineHire(l: Pick<PreviewLine, 'leaseUnit' | 'monthlyRate' | 'dailyRate' | 'duration' | 'months'>) {
  const count = l.duration ?? l.months ?? 0
  if (l.leaseUnit === 'DAYS') {
    const rawHire = (l.dailyRate ?? 0) * count
    const monthlyCapApplied = rawHire > l.monthlyRate
    return { rawHire, hireSubtotal: Math.min(rawHire, l.monthlyRate), monthlyCapApplied }
  }
  const rawHire = l.monthlyRate * count
  return { rawHire, hireSubtotal: rawHire, monthlyCapApplied: false }
}

export function previewQuote(lines: PreviewLine[], vatRate: number | null) {
  const vatOn = (amount: number) => Math.round(amount * (vatRate ?? 0))
  const sum = (of: (line: PreviewLine) => number) => lines.reduce((total, line) => total + of(line), 0)
  const hires = lines.map(previewLineHire)
  const rental = hires.reduce((total, h) => total + h.hireSubtotal, 0)
  const monthlyCapApplied = hires.some((h) => h.monthlyCapApplied)
  const transport = sum((l) => l.mobilizationFee)
  const upfront = sum((l) => (l.leaseUnit === 'DAYS' ? previewLineHire(l).hireSubtotal : l.monthlyRate)) + transport
  const vat = vatOn(rental + transport)
  return { rental, transport, vat, total: rental + transport + vat, upfront: upfront + vatOn(upfront), monthlyCapApplied }
}
