'use client'

import type { BookingStatus } from '@/lib/types'
import { useSite } from './SiteProvider'

/** Which statuses have got as far as each step. The steps are named in Server/content/copy.ts. */
const REACHED: BookingStatus[][] = [
  ['PENDING_REVIEW', 'QUOTED', 'APPROVED', 'PAID', 'ACTIVE', 'OVERDUE', 'COMPLETED'],
  ['QUOTED', 'APPROVED', 'PAID', 'ACTIVE', 'OVERDUE', 'COMPLETED'],
  ['APPROVED', 'PAID', 'ACTIVE', 'OVERDUE', 'COMPLETED'],
  ['PAID', 'ACTIVE', 'OVERDUE', 'COMPLETED'],
  ['ACTIVE', 'OVERDUE', 'COMPLETED'],
  ['COMPLETED'],
]

export default function BookingProgress({ status }: { status: BookingStatus }) {
  const steps = useSite().labels.progress
  if (status === 'REJECTED' || status === 'CANCELLED') return null
  const current = REACHED.findLastIndex((statuses) => statuses.includes(status))
  return (
    <div>
    <ol className="grid grid-cols-6 gap-1 sm:gap-2" aria-label="Booking progress">
      {steps.map((step, i) => (
        <li key={step} aria-current={i === current ? 'step' : undefined} className={`border-t-[6px] pt-2 ${i < current ? 'border-ink' : i === current ? 'border-amber font-bold' : 'border-line text-muted'}`}>
          <span className="sr-only sm:not-sr-only">{step}</span>
        </li>
      ))}
    </ol>
    {/* Six labels do not fit on a phone, so only the current one is shown there. */}
    <p className="font-bold sm:hidden" aria-hidden="true">{steps[current]} <span className="font-normal text-muted">(step {current + 1} of {steps.length})</span></p>
    </div>
  )
}
