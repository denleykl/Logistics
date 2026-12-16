import type { BookingStatus } from '@/lib/types'

const STEPS: { label: string; reached: BookingStatus[] }[] = [
  { label: 'Requested', reached: ['PENDING_REVIEW', 'QUOTED', 'APPROVED', 'PAID', 'ACTIVE', 'OVERDUE', 'COMPLETED'] },
  { label: 'Quoted', reached: ['QUOTED', 'APPROVED', 'PAID', 'ACTIVE', 'OVERDUE', 'COMPLETED'] },
  { label: 'Reserved', reached: ['APPROVED', 'PAID', 'ACTIVE', 'OVERDUE', 'COMPLETED'] },
  { label: 'Paid', reached: ['PAID', 'ACTIVE', 'OVERDUE', 'COMPLETED'] },
  { label: 'On site', reached: ['ACTIVE', 'OVERDUE', 'COMPLETED'] },
  { label: 'Returned', reached: ['COMPLETED'] },
]

export default function BookingProgress({ status }: { status: BookingStatus }) {
  if (status === 'REJECTED' || status === 'CANCELLED') return null
  const current = STEPS.findLastIndex((s) => s.reached.includes(status))
  return (
    <div>
    <ol className="grid grid-cols-6 gap-1 sm:gap-2" aria-label="Booking progress">
      {STEPS.map((step, i) => (
        <li key={step.label} aria-current={i === current ? 'step' : undefined} className={`border-t-[6px] pt-2 ${i < current ? 'border-ink' : i === current ? 'border-amber font-bold' : 'border-line text-muted'}`}>
          <span className="sr-only sm:not-sr-only">{step.label}</span>
        </li>
      ))}
    </ol>
    {/* Six labels do not fit on a phone, so only the current one is shown there. */}
    <p className="font-bold sm:hidden" aria-hidden="true">{STEPS[current].label} <span className="font-normal text-muted">(step {current + 1} of {STEPS.length})</span></p>
    </div>
  )
}
