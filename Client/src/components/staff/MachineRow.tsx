'use client'

import { useState, type ReactNode } from 'react'
import { useSite } from '@/components/site/SiteProvider'
import Field from '@/components/ui/Field'
import Notice from '@/components/ui/Notice'
import { date, days, daysBetween, hireLength, kes, meter } from '@/lib/format'
import { staffSend } from '@/lib/request'
import type { BookingDetail, BookingItem } from '@/lib/types'
import { useAction } from './useAction'
import { useFreeMachines } from './useFreeMachines'

const DAY = 86_400_000
/** Where the machine is, or when it is wanted. */
function State({ item, now, paid }: { item: BookingItem; now: number; paid: boolean }) {
  const left = item.endDate ? Math.ceil((new Date(item.endDate).getTime() - now) / DAY) : 0
  switch (item.itemStatus) {
    case 'RESERVED':
      return <>{paid && <span className="font-semibold text-amber-text">Not delivered. </span>}{hireLength(item)} from {date(item.startDate)}</>
    case 'ON_SITE':
      return item.overdue ? <span className="font-semibold text-red">{days(Math.max(1, -left))} overdue, ended {date(item.endDate)}</span> : <><span className="font-semibold text-emerald">On site</span> until {date(item.endDate)}{left > 0 && `, ${days(left)} left`}</>
    case 'RETURNED':
      return <>Returned {date(item.returnedAt)}</>
    default:
      return <>{hireLength(item)} from {date(item.startDate)}</>
  }
}

/** How far the rent is paid. Coloured from the day the client is reminded. */
function Paid({ item, now, reminderDays }: { item: BookingItem; now: number; reminderDays: number }) {
  if (item.itemStatus !== 'ON_SITE' || !item.paidThroughDate) return null
  const count = item.duration ?? item.durationMonths
  if (item.paidMonths >= count) return <p>Fully paid</p>
  if (item.leaseUnit === 'DAYS') return <p className="font-semibold text-amber-text">Balance unpaid</p>
  const left = daysBetween(new Date(now), item.paidThroughDate)
  const tone = left < 0 ? 'font-semibold text-red' : left <= reminderDays ? 'font-semibold text-amber-text' : ''
  return <p className={tone}>{left < 0 ? `Payment late since ${date(item.paidThroughDate)}` : left <= reminderDays ? `Next month due ${date(item.paidThroughDate)}` : `Paid through ${date(item.paidThroughDate)}`}</p>
}

/** Papers that run out before the lease does. Silent when all is well or nothing is recorded. */
function paperwork({ itemStatus, fleetItem, startDate, endDate, leaseUnit, duration, durationMonths }: BookingItem, now: number) {
  if (itemStatus === 'RETURNED' || itemStatus === 'CANCELLED') return []
  const count = duration ?? durationMonths
  const spanMs = leaseUnit === 'DAYS' ? count * DAY : count * 30.5 * DAY
  const leaseEnds = endDate ? new Date(endDate).getTime() : Math.max(now, startDate ? new Date(startDate).getTime() : now) + spanMs
  return ([['Insurance', fleetItem.insuranceExpiry], ['NTSA inspection', fleetItem.inspectionExpiry]] as const).flatMap(([name, expiry]) => {
    if (!expiry || new Date(expiry).getTime() >= leaseEnds) return []
    const expired = new Date(expiry).getTime() < now
    return [{ expired, text: expired ? `${name} expired ${date(expiry)}` : `${name} expires ${date(expiry)}, before the lease ends` }]
  })
}

interface PanelProps {
  booking: BookingDetail
  item: BookingItem
  onDone: () => Promise<void>
  onCancel: () => void
}

function SwapPanel({ booking, item, onDone, onCancel }: PanelProps) {
  const { busy, run, formError } = useAction()
  const [choice, setChoice] = useState('')
  const { options, loadError } = useFreeMachines(booking, item)

  return (
    <div className="mt-3 space-y-3 bg-fog p-3.5">
      {(loadError || formError) && <Notice tone="error">{loadError || formError}</Notice>}
      {!options && !loadError && <p className="text-muted" role="status">Looking for free machines…</p>}
      {options?.length === 0 && <p>No other machine of this type is free right now.</p>}
      {options && options.length > 0 && (
        <Field label="Swap for" hint={item.mobilizationFee === null ? 'It takes the new machine’s own monthly rate.' : 'The price already quoted stays the same. The client then needs a new quote to accept.'}>
          <select value={choice} onChange={(e) => setChoice(e.target.value)}>
            <option value="">Choose a free machine…</option>
            {options.map((u) => <option key={u.id} value={u.id}>{u.name}, {u.registrationOrAssetCode} ({kes(u.monthlyRateKes)} a month)</option>)}
          </select>
        </Field>
      )}
      <div className="flex items-center gap-4">
        {options && options.length > 0 && (
          <button type="button" disabled={busy || !choice} className="btn btn-dark btn-sm" onClick={() => run(async () => {
            await staffSend(`bookings/${booking.id}/items/${item.id}/swap`, 'POST', { fleetItemId: choice })
            await onDone()
          })}>{busy ? 'Swapping…' : 'Swap machine'}</button>
        )}
        <button type="button" onClick={onCancel} className="link text-[0.9375rem] font-semibold">Leave as it is</button>
      </div>
    </div>
  )
}

function RemovePanel({ booking, item, onDone, onCancel }: PanelProps) {
  const { busy, run, formRef, fieldErrors, formError } = useAction()
  const [reason, setReason] = useState('')
  const reserved = item.itemStatus === 'RESERVED'
  const remove = () => run(async () => {
    await staffSend(`bookings/${booking.id}/items/${item.id}/remove`, 'POST', { reason })
    await onDone()
  })
  return (
    <div className="mt-3 space-y-3 bg-fog p-3.5">
      {formError && <Notice tone="error">{formError}</Notice>}
      <p>{reserved ? 'It goes back on the public catalog, the total comes down, and the client is told why.' : `The rest of the booking carries on without it${booking.totalQuoteAmount === null ? '.' : ', and the total comes down. The client then needs a new quote to accept.'}`}</p>
      {reserved && (
        <form ref={formRef} noValidate onSubmit={(e) => {
          e.preventDefault()
          void remove()
        }}>
          <Field label="Reason" hint="The client sees this." error={fieldErrors.reason}><input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </form>
      )}
      <div className="flex items-center gap-4">
        <button type="button" disabled={busy} className="btn btn-danger btn-sm" onClick={remove}>{busy ? 'Removing…' : 'Remove machine'}</button>
        <button type="button" onClick={onCancel} className="link text-[0.9375rem] font-semibold">Keep it</button>
      </div>
    </div>
  )
}

interface Props {
  booking: BookingDetail
  item: BookingItem
  now: number
  onDone: () => Promise<void>
  onOpen: (bookingId: string) => void
  /** Replaces the rate, when it can be edited. */
  rate?: ReactNode
  /** At the right of the row: an input, or a button. */
  control?: ReactNode
  selected?: boolean
  /** What can be done with this machine now, directly under its row. */
  children?: ReactNode
}

/** One machine on a booking, in two lines. Swap and Remove appear only while they are possible, and open under the row. */
export default function MachineRow({ booking, item, now, onDone, onOpen, rate, control, selected = false, children }: Props) {
  const { statuses } = useSite().labels
  const [panel, setPanel] = useState<'swap' | 'remove' | null>(null)
  const { fleetItem: unit, lockedBy } = item
  const open = !['COMPLETED', 'REJECTED', 'CANCELLED'].includes(booking.status)
  // Once it is paid for, staff need the meter rather than the price.
  const onTheGround = ['PAID', 'ACTIVE', 'OVERDUE'].includes(booking.status)
  const broken = item.breakdowns.find((b) => !b.resolvedAt)
  const canSwap = open && item.itemStatus === 'PENDING'
  const canRemove = open && booking.items.length > 1 && (item.itemStatus === 'PENDING' || item.itemStatus === 'RESERVED')
  const plate = <span className="sr-only"> {unit.registrationOrAssetCode}</span>
  const link = (name: 'swap' | 'remove', text: string) => (
    <button type="button" aria-expanded={panel === name} onClick={() => setPanel(panel === name ? null : name)} className="link text-sm font-semibold text-muted">{text}{plate}</button>
  )
  const close = () => setPanel(null)
  const done = async () => {
    close()
    await onDone()
  }
  return (
    <li className={`border-t border-line py-2.5 first:border-t-0 ${selected ? '-mx-3 border-l-4 border-l-amber bg-white px-3 pl-2' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-[1_1_17rem]">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5"><span className="font-semibold">{unit.name}</span><span className="plate text-xs">{unit.registrationOrAssetCode}</span></p>
          <div className="tabular flex flex-wrap gap-x-4 text-sm text-muted">
            <p><State item={item} now={now} paid={onTheGround} /></p>
            {rate ?? (!onTheGround && (
              <p>
                {item.leaseUnit === 'DAYS'
                  ? <>{kes(item.dailyRateSnapshot ?? 0)}/day{item.monthlyCapApplied && ' (monthly cap)'}</>
                  : <>{kes(item.monthlyRateSnapshot)}/month</>}
                {item.mobilizationFee !== null && <> + {kes(item.mobilizationFee)} delivery</>}
              </p>
            ))}
            <Paid item={item} now={now} reminderDays={booking.currentRules.reminderDays} />
            {item.startMeterReading !== null && item.itemStatus !== 'ON_SITE' && <p>Meter {meter(item.startMeterReading, unit.meterUnit)} at delivery{item.endMeterReading !== null && <>, {meter(item.endMeterReading, unit.meterUnit)} at return</>}</p>}
          </div>
        </div>
        {control}
        {(canSwap || canRemove) && <div className="flex gap-4 sm:w-14 sm:flex-col sm:items-end sm:gap-0.5">{canSwap && link('swap', 'Swap')}{canRemove && link('remove', 'Remove')}</div>}
      </div>
      {broken && <p className="mt-1.5 text-sm font-semibold text-red">{broken.category === 'ROUTINE_SERVICE' ? 'Service' : 'Breakdown'} open, {days(Math.max(1, daysBetween(broken.reportedAt, new Date(now))))} <span className="font-normal text-muted">{broken.notes}</span></p>}
      {item.itemStatus === 'RETURNED' && (item.holdoverDays ?? 0) > 0 && (
        <p className="tabular mt-1 text-sm text-muted">
          {(item.holdoverFeeKes ?? 0) > 0
            ? `Holdover: ${days(item.holdoverDays!)} overdue · ${kes(item.holdoverFeeKes!)} charged${booking.vatEnabled ? ' (before VAT)' : ''}`
            : item.holdoverWaiveReason
              ? `Holdover: ${days(item.holdoverDays!)} overdue · fee waived — ${item.holdoverWaiveReason}`
              : `Holdover: ${days(item.holdoverDays!)} overdue`}
        </p>
      )}
      {item.swaps.length > 0 && <p className="mt-1 text-sm text-muted">Took over from {item.swaps.map((s) => `${s.fleetItem.registrationOrAssetCode} on ${date(s.onSiteTo)}`).join(', ')}</p>}
      {lockedBy && <p className="mt-1.5 text-sm font-semibold text-red">Held by <button type="button" className="link" onClick={() => onOpen(lockedBy.id)}>{lockedBy.referenceCode}</button> ({statuses[lockedBy.status].toLowerCase()}). Swap {canRemove ? 'or remove it' : 'it'} to go ahead.</p>}
      {item.itemStatus === 'PENDING' && unit.isBlacklisted && <p className="mt-1.5 text-sm font-semibold text-red">Out of service: {unit.blacklistReason}. Swap {canRemove ? 'or remove it' : 'it'} to go ahead.</p>}
      {open && paperwork(item, now).map((p) => <p key={p.text} className={`mt-1 text-sm font-semibold ${p.expired ? 'text-red' : 'text-amber-text'}`}>{p.text}</p>)}
      {panel === 'swap' && canSwap && <SwapPanel booking={booking} item={item} onDone={done} onCancel={close} />}
      {panel === 'remove' && canRemove && <RemovePanel booking={booking} item={item} onDone={done} onCancel={close} />}
      {children}
    </li>
  )
}
