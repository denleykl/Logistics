import { Ledger, LedgerRow } from '@/components/ui/Ledger'
import { date, dateTime, days, kes, months, percent } from '@/lib/format'
import { previewLineHire } from '@/lib/pricing'
import type { QuoteSnapshot } from '@/lib/types'

/** Why the quote changed, in our words, and what is different, worked out by the server. */
export function WhatChanged({ note, changes, className = '' }: { note: string | null; changes: string[]; className?: string }) {
  if (!note && !changes.length) return null
  return (
    <div className={className}>
      {note && <p className="whitespace-pre-line [overflow-wrap:anywhere]">{note}</p>}
      {changes.length > 0 && <ul className={`tabular list-disc space-y-1 pl-5 ${note ? 'mt-3' : ''}`}>{changes.map((change) => <li key={change}>{change.replaceAll('KES ', 'KES\u00a0')}</li>)}</ul>}
    </div>
  )
}

/** One version's prices exactly as they were sent. */
export function Figures({ snapshot: s }: { snapshot: QuoteSnapshot }) {
  return (
    <Ledger>
      {s.machines.map((m) => {
        const isDays = m.leaseUnit === 'DAYS'
        const count = m.duration ?? m.durationMonths
        const hire = previewLineHire({ leaseUnit: m.leaseUnit, monthlyRate: m.monthlyRate, dailyRate: m.dailyRate, duration: count })
        const label = isDays
          ? `${m.name}, ${m.plate}: ${days(count)} × ${kes(m.dailyRate ?? 0)}${hire.monthlyCapApplied ? ' (monthly cap)' : ''}${m.startDate ? ` from ${date(m.startDate)}` : ''}`
          : `${m.name}, ${m.plate}: ${months(count)} × ${kes(m.monthlyRate)}${m.startDate ? ` from ${date(m.startDate)}` : ''}`
        return <LedgerRow key={m.itemId} label={label} value={kes(hire.hireSubtotal)} />
      })}
      <LedgerRow label={s.machines.length === 1 ? s.machines[0].deliveryLabel : 'Delivery'} value={kes(s.mobilization)} />
      <LedgerRow label={s.vatRate === null ? 'VAT' : `VAT (${percent(s.vatRate)})`} value={s.vatAmount === null ? 'Not applied' : kes(s.vatAmount)} />
      <LedgerRow strong label="Total" value={kes(s.total)} />
    </Ledger>
  )
}

interface Version {
  number: number
  sentAt: string
  note: string | null
  changes: string[]
  snapshot: QuoteSnapshot
}
/** Earlier quotes, newest first, each folded away until asked for. */
export function EarlierVersions<T extends Version>({ versions, about }: { versions: T[]; about: (version: T) => string | null }) {
  return (
    <ul className="border-t border-line">
      {[...versions].reverse().map((v) => {
        const more = about(v)
        return (
          <li key={v.number} className="border-b border-line">
            <details>
              <summary className="py-2.5"><span className="font-semibold">Version {v.number}</span> <span className="tabular text-muted">sent {dateTime(v.sentAt)}, {kes(v.snapshot.total)}</span></summary>
              <div className="pb-4 text-[0.9375rem]">
                {more && <p className="mb-2 text-muted">{more}</p>}
                <WhatChanged note={v.note} changes={v.changes} className="mb-3" />
                <Figures snapshot={v.snapshot} />
              </div>
            </details>
          </li>
        )
      })}
    </ul>
  )
}
