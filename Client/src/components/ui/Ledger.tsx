import type { ReactNode } from 'react'

/** Label on the left, figure on the right. Used for every quote, receipt and estimate. */
export function Ledger({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <dl className={`tabular ${className}`}>{children}</dl>
}

export function LedgerRow({ label, value, strong = false }: { label: ReactNode; value: ReactNode; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-6 py-2 ${strong ? 'mt-1 border-t-2 border-ink pt-3 text-lg font-bold' : 'border-t border-line first:border-t-0'}`}>
      <dt className={strong ? '' : 'text-muted'}>{label}</dt>
      <dd className={`text-right ${strong ? '' : 'font-semibold'}`}>{value}</dd>
    </div>
  )
}

/** Compact facts in two columns. */
export function Facts({ items, className = '' }: { items: [label: string, value: ReactNode][]; className?: string }) {
  return (
    <dl className={`grid gap-x-8 gap-y-3 sm:grid-cols-2 ${className}`}>
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-sm text-muted">{label}</dt>
          <dd className="font-medium [overflow-wrap:anywhere]">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
