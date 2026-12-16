import Dash from '@/components/ui/Dash'
import StatusPill from '@/components/ui/StatusPill'
import { clientNames, date, dateTime, kes, months } from '@/lib/format'
import type { BookingRow, BookingStatus } from '@/lib/types'
import { NEXT_STEP } from './bookingViews'

export interface BookingGroup {
  status: BookingStatus
  items: BookingRow[]
  total: number
}

const DAY = 86_400_000
const time = (iso: string | null) => (iso ? new Date(iso).getTime() : Infinity)

/** Most urgent first. Only when the whole group is loaded; otherwise the API's newest-first order stands. */
function byUrgency({ status, items, total }: BookingGroup): BookingRow[] {
  if (items.length < total) return items
  const urgency: Partial<Record<BookingStatus, (b: BookingRow) => number>> = {
    PENDING_REVIEW: (b) => time(b.createdAt),
    PAID: (b) => time(b.startDate),
    APPROVED: (b) => time(b.holdExpiresAt),
    OVERDUE: (b) => time(b.endDate),
    ACTIVE: (b) => time(b.endDate),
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
  if (b.status === 'OVERDUE' && b.endDate) {
    const late = Math.max(1, Math.floor((now - time(b.endDate)) / DAY))
    return <><span className="font-semibold text-red">{late} {late === 1 ? 'day' : 'days'} overdue</span><br /><span className="text-muted">Ended {date(b.endDate)}</span></>
  }
  if (b.status === 'ACTIVE' && b.endDate) {
    const left = daysTo(b.endDate)
    return <>Ends {date(b.endDate)}<br /><span className={left <= 7 ? 'font-semibold text-amber-text' : 'text-muted'}>{left} {left === 1 ? 'day' : 'days'} left</span></>
  }
  if (b.status === 'COMPLETED' || b.status === 'REJECTED' || b.status === 'CANCELLED') return <span className="text-muted">Requested<br />{date(b.createdAt)}</span>
  return b.startDate ? <>Wanted from<br />{date(b.startDate)}</> : <Dash label="No start date" />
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
                <td><span className="font-semibold">{client.main}</span>{client.contact && <><br /><span className="text-muted">{client.contact}</span></>}</td>
                <td>{b.fleetItem.name}<br /><span className="plate mt-1 text-xs">{b.fleetItem.registrationOrAssetCode}</span></td>
                <td>{b.siteLocation}</td>
                <td>
                  <span className="font-semibold">{kes(b.totalQuoteAmount ?? b.monthlyRateSnapshot * b.durationMonths)}</span><br />
                  <span className="text-muted">{b.amountPaid ? `${kes(b.amountPaid)} paid` : `${months(b.durationMonths)}${b.totalQuoteAmount === null ? ', estimate' : ''}`}</span>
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
