import Dash from '@/components/ui/Dash'
import StatusPill from '@/components/ui/StatusPill'
import { clientNames, date, dateTime, days, daysBetween, durationRange, kes } from '@/lib/format'
import { previewLineHire } from '@/lib/pricing'
import type { BookingRow, BookingStatus } from '@/lib/types'
import { NEXT_STEP } from './bookingViews'

export interface BookingGroup {
  status: BookingStatus
  items: BookingRow[]
  total: number
}

const DAY = 86_400_000
const time = (iso: string | null) => (iso ? new Date(iso).getTime() : Infinity)

/** The next end date among machines on site, leaving out any stopped by a fault of ours. Or the first planned start before that. */
const nextEnd = (b: BookingRow) => b.items.filter((i) => i.itemStatus === 'ON_SITE' && i.endDate && !i.breakdowns.some((log) => log.lessorFault)).map((i) => i.endDate!).sort()[0] ?? null
const firstStart = (b: BookingRow) => b.items.map((i) => i.startDate).filter((d) => d !== null).sort()[0] ?? null

/** Most urgent first. Only when the whole group is loaded; otherwise the API's newest-first order stands. */
function byUrgency({ status, items, total }: BookingGroup): BookingRow[] {
  if (items.length < total) return items
  const urgency: Partial<Record<BookingStatus, (b: BookingRow) => number>> = {
    PENDING_REVIEW: (b) => time(b.createdAt),
    PAID: (b) => time(firstStart(b)),
    // Accepted ones wait on us.
    QUOTED: (b) => (b.quoteAccepted ? 0 : 1),
    APPROVED: (b) => time(b.holdExpiresAt),
    OVERDUE: (b) => time(nextEnd(b)),
    ACTIVE: (b) => time(nextEnd(b)),
  }
  const rank = urgency[status]
  return rank ? [...items].sort((a, b) => rank(a) - rank(b)) : items
}

/** The one date that matters at this stage. Colour appears only when it needs attention. */
function KeyDate({ b, now }: { b: BookingRow; now: number }) {
  const daysTo = (iso: string) => Math.ceil((new Date(iso).getTime() - now) / DAY)
  if (b.status === 'APPROVED' && b.holdExpiresAt) {
    const expired = time(b.holdExpiresAt) < now
    return <span className={expired ? 'font-semibold text-red' : ''}>{expired ? 'Hold expired' : 'Hold until'}<br />{dateTime(b.holdExpiresAt)}</span>
  }
  const ends = nextEnd(b)
  // Late from the moment it ends, even before the next automatic check marks the booking overdue.
  if (ends && time(ends) < now) {
    return <><span className="font-semibold text-red">{days(Math.max(1, daysBetween(ends, new Date(now))))} overdue</span><br /><span className="text-muted">Ended {date(ends)}</span></>
  }
  const broken = b.items.flatMap((i) => i.breakdowns).map((log) => log.reportedAt).sort()[0]
  if (broken) return <><span className="font-semibold text-red">Breakdown open</span><br /><span className="text-muted">{days(Math.max(1, daysBetween(broken, new Date(now))))}</span></>
  const unpaid = b.items.filter((i) => i.itemStatus === 'ON_SITE' && i.paidThroughDate && time(i.paidThroughDate) < now && time(i.paidThroughDate) < time(i.endDate)).map((i) => i.paidThroughDate).sort()[0]
  if (unpaid) return <><span className="font-semibold text-red">Payment late</span><br /><span className="text-muted">Since {date(unpaid)}</span></>
  const waiting = b.items.filter((i) => i.itemStatus === 'RESERVED').length
  if (b.status === 'ACTIVE' && waiting > 0) return <><span className="font-semibold text-amber-text">{waiting} still to deliver</span><br /><span className="text-muted">{ends ? `First ends ${date(ends)}` : ''}</span></>
  if (b.status === 'ACTIVE' && ends) {
    const left = daysTo(ends)
    return <>{b.items.length > 1 ? 'Next ends' : 'Ends'} {date(ends)}<br /><span className={left <= 7 ? 'font-semibold text-amber-text' : 'text-muted'}>{days(left)} left</span></>
  }
  if (b.status === 'COMPLETED' && b.totalQuoteAmount !== null && b.totalQuoteAmount > (b.netPaid ?? b.amountPaid ?? 0)) {
    return <><span className="font-semibold text-amber-text">Balance due</span><br /><span className="text-muted">{kes(b.totalQuoteAmount - (b.netPaid ?? b.amountPaid ?? 0))}</span></>
  }
  if (b.status === 'COMPLETED' || b.status === 'REJECTED' || b.status === 'CANCELLED') return <span className="text-muted">Requested<br />{date(b.createdAt)}</span>
  if (b.quoteAccepted) return <><span className="font-semibold text-emerald">Accepted</span><br /><span className="text-muted">Ready to approve</span></>
  const start = firstStart(b)
  return start ? <>Wanted from<br />{date(start)}</> : <Dash label="No start date" />
}

interface Props {
  groups: BookingGroup[]
  now: number
  /** Leaves out group headings, when the filter above already says what is listed. */
  plain?: boolean
  onOpen: (id: string) => void
  onShowAll?: (status: BookingStatus) => void
}

/** One table with a section per status. Below 1024px each row becomes a compact block. */
export default function BookingTable({ groups, now, plain = false, onOpen, onShowAll }: Props) {
  return (
    <table className="data-table stack-table bookings-table tabular">
      <thead>
        <tr><th>Reference</th><th>Client</th><th>Machine</th><th>Site</th><th>Value</th><th>Dates</th></tr>
      </thead>
      {groups.map((group) => (
        <tbody key={group.status}>
          {!plain && (
            <tr className="group-row">
              <th colSpan={6} scope="rowgroup">
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <StatusPill status={group.status} />
                  <span className="text-base font-bold text-ink">{group.total}</span>
                  <span className="text-[0.9375rem] font-normal whitespace-normal">{NEXT_STEP[group.status]}</span>
                  {onShowAll && group.items.length < group.total && <button type="button" onClick={() => onShowAll(group.status)} className="link ml-auto text-[0.9375rem] text-ink">Show all {group.total}</button>}
                </span>
              </th>
            </tr>
          )}
          {byUrgency(group).map((b) => {
            const client = clientNames(b)
            return (
              <tr key={b.id} onClick={() => onOpen(b.id)} className="cursor-pointer hover:bg-paper">
                <td><button type="button" className="link font-bold whitespace-nowrap">{b.referenceCode}</button></td>
                <td><span className="font-semibold">{client.main}</span>{client.contact && <><br /><span className="text-muted">{client.contact}</span></>}{b.awaitingReply && <><br /><span className="font-semibold text-amber-text">New message</span></>}</td>
                <td>{b.items[0].fleetItem.name}<br /><span className="plate mt-1 text-xs">{b.items[0].fleetItem.registrationOrAssetCode}</span>{b.items.length > 1 && <span className="ml-2 font-semibold whitespace-nowrap">+ {b.items.length - 1} more</span>}</td>
                <td>{b.siteLocation}</td>
                <td>
                  <span className="font-semibold">{kes(b.totalQuoteAmount ?? b.items.reduce((sum, i) => sum + previewLineHire({ leaseUnit: i.leaseUnit, monthlyRate: i.monthlyRateSnapshot, dailyRate: i.dailyRateSnapshot, duration: i.duration ?? i.durationMonths }).hireSubtotal, 0))}</span><br />
                  <span className="text-muted">{(b.netPaid ?? b.amountPaid) ? `${kes((b.netPaid ?? b.amountPaid)!)} paid` : `${durationRange(b.items)}${b.totalQuoteAmount === null ? ', estimate' : ''}`}</span>
                  {(b.dueNowKes ?? 0) > 0 && <><br /><span className="text-sm font-semibold text-red">{kes(b.dueNowKes!)} due now</span></>}
                </td>
                <td><KeyDate b={b} now={now} /></td>
              </tr>
            )
          })}
        </tbody>
      ))}
    </table>
  )
}
