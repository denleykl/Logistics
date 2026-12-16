import { daysUntil, formatDate } from '@/lib/utils'

/** Shows a date, coloured red if expired and amber if it expires within 30 days. */
export default function ExpiryBadge({ date }: { date: string | null }) {
  const days = daysUntil(date)
  if (days === null) return <span className="text-[var(--color-dash-muted)]">—</span>
  const cls =
    days < 0
      ? 'bg-red-100 text-[var(--color-status-danger)]'
      : days <= 30
        ? 'bg-amber-100 text-[var(--color-dash-accent)]'
        : 'text-[var(--color-dash-text)]'
  return (
    <span className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${cls}`} title={days < 0 ? 'Expired' : `${days} days left`}>
      {formatDate(date)}
      {days < 0 ? ' · expired' : days <= 30 ? ` · ${days}d` : ''}
    </span>
  )
}
