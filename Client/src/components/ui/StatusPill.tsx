'use client'

import { useSite } from '@/components/site/SiteProvider'
import type { BookingStatus } from '@/lib/types'

/** Solid colours mean a machine is out or someone must act. Washes are in progress. Outlines are closed. */
const STYLES: Record<BookingStatus, string> = {
  PENDING_REVIEW: 'border-amber bg-amber text-ink',
  QUOTED: 'border-faint bg-white text-ink',
  APPROVED: 'border-amber-wash bg-amber-wash text-amber-text',
  PAID: 'border-emerald-wash bg-emerald-wash text-emerald',
  ACTIVE: 'border-emerald bg-emerald text-white',
  OVERDUE: 'border-red bg-red text-white',
  COMPLETED: 'border-line bg-white text-muted',
  REJECTED: 'border-line bg-white text-muted',
  CANCELLED: 'border-line bg-white text-muted',
}

export const Pill = ({ className, children }: { className: string; children: React.ReactNode }) => (
  <span className={`inline-block rounded-control border px-2 py-0.5 text-[0.8125rem] font-semibold whitespace-nowrap ${className}`}>{children}</span>
)

export default function StatusPill({ status }: { status: BookingStatus }) {
  return <Pill className={STYLES[status]}>{useSite().labels.statuses[status]}</Pill>
}
