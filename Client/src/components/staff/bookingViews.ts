import type { BookingList, BookingStatus } from '@/lib/types'

/**
 * How the nine statuses map to the day's work. Within a view, statuses are listed in the order staff
 * should deal with them: whatever needs us comes before whatever is waiting on the client.
 */
export const VIEWS = {
  open: { label: 'Open deals', statuses: ['PENDING_REVIEW', 'PAID', 'APPROVED', 'QUOTED'], empty: 'No open deals' },
  field: { label: 'On site', statuses: ['OVERDUE', 'ACTIVE'], empty: 'No machines are on site' },
  closed: { label: 'Closed', statuses: ['COMPLETED', 'REJECTED', 'CANCELLED'], empty: 'No closed bookings' },
} satisfies Record<string, { label: string; statuses: BookingStatus[]; empty: string }>

export type ViewId = keyof typeof VIEWS
export const CLOSED: BookingStatus[] = VIEWS.closed.statuses

export const viewOf = (status: BookingStatus) => (Object.keys(VIEWS) as ViewId[]).find((id) => (VIEWS[id].statuses as BookingStatus[]).includes(status))!
export const countOf = (id: ViewId, counts: BookingList['counts']) => (VIEWS[id].statuses as BookingStatus[]).reduce((sum, s) => sum + (counts[s] ?? 0), 0)

/** What happens next, and whose move it is. */
export const NEXT_STEP: Partial<Record<BookingStatus, string>> = {
  PENDING_REVIEW: 'Check the request and send a quote',
  PAID: 'Arrange delivery and record the handover',
  APPROVED: 'Waiting for payment. Cancel if the hold runs out',
  QUOTED: 'Waiting for the client to accept',
  OVERDUE: 'Call the client to agree collection',
  ACTIVE: 'Working, soonest to end first',
}
