'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import Dash from '@/components/ui/Dash'
import Dialog from '@/components/ui/Dialog'
import { Facts, Ledger, LedgerRow } from '@/components/ui/Ledger'
import Notice from '@/components/ui/Notice'
import StatusPill from '@/components/ui/StatusPill'
import { clientNames, date, dateTime, kes, meter, months, STATUS_LABELS } from '@/lib/format'
import { staffSend } from '@/lib/request'
import type { AuditEntry, BookingDetail } from '@/lib/types'
import PhoneLinks from './PhoneLinks'
import { ApproveForm, CloseForm, CompleteForm, HandoverForm, leaseDates, NotesForm, PaymentForm, QuoteForm } from './BookingForms'

const ACTIONS: Record<string, string> = {
  REQUEST_RECEIVED: 'Request received from the website',
  QUOTE_SENT: 'Official quote sent',
  QUOTE_REVISED: 'Quote revised',
  ASSET_LOCKED: 'Approved and asset locked',
  PAYMENT_VERIFIED: 'Payment verified',
  LEASE_ACTIVATED: 'Handover recorded, lease started',
  LEASE_COMPLETED: 'Lease completed',
  LEASE_OVERDUE: 'Flagged overdue',
  BOOKING_REJECTED: 'Request rejected',
  BOOKING_CANCELLED: 'Booking cancelled',
  UNIT_BLACKLISTED: 'Unit sent to maintenance',
  NOTES_UPDATED: 'Staff notes updated',
}
const MESSAGES: Record<string, string> = {
  NEW_REQUEST: 'Staff alert',
  PENDING_REVIEW: 'Request confirmation',
  QUOTED: 'Quote',
  APPROVED: 'Reservation notice',
  PAYMENT_RECEIVED: 'Payment acknowledgement',
  PAID: 'Payment receipt',
  ACTIVE: 'Lease-start notice',
  EXPIRY_REMINDER: '7-day reminder',
  LEASE_OVERDUE: 'Overdue alert to staff',
  COMPLETED: 'Off-hire notice',
  REJECTED: 'Rejection notice',
  CANCELLED: 'Cancellation notice',
}
const humanise = (code: string) => code.charAt(0) + code.slice(1).toLowerCase().replaceAll('_', ' ')

function describe(entry: AuditEntry): { text: string; failed?: boolean } {
  const m = entry.metadata ?? {}
  if (entry.action.startsWith('NOTIFICATION_')) {
    const what = `${MESSAGES[String(m.event)] ?? humanise(String(m.event))} by ${m.channel === 'sms' ? 'SMS' : 'email'}`
    if (entry.action === 'NOTIFICATION_FAILED') return { text: `${what} to ${m.to} failed: ${m.error}`, failed: true }
    return { text: `${what} ${entry.action === 'NOTIFICATION_LOGGED' ? 'was written to the server log only (no provider set up)' : `sent to ${m.to}`}` }
  }
  const detail = entry.action === 'PAYMENT_VERIFIED' ? `: ${kes(Number(m.amountKes))}, ${m.reference}` : m.reason ? `: ${m.reason}` : ''
  return { text: (ACTIONS[entry.action] ?? humanise(entry.action)) + detail }
}

const Section = ({ title, first = false, children }: { title: string; first?: boolean; children: ReactNode }) => (
  <section className={first ? '' : 'border-t border-line pt-6'}><h3 className="title mb-4 text-lg">{title}</h3>{children}</section>
)

interface Props {
  id: string
  onClose: () => void
  onOpen: (id: string) => void
  onChange: () => Promise<void>
}

export default function BookingDrawer({ id, onClose, onOpen, onChange }: Props) {
  const [booking, setBooking] = useState<BookingDetail | null>(null)
  const [error, setError] = useState('')
  const [closing, setClosing] = useState(false)

  const load = useCallback(async () => {
    try {
      setBooking(await staffSend<BookingDetail>(`bookings/${id}`))
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }, [id])
  useEffect(() => {
    const first = setTimeout(load, 0)
    return () => clearTimeout(first)
  }, [load])

  // The drawer opens at the contact card. After that, the footer buttons work from anywhere in it, so
  // when one of them changes the step, scroll to the new one.
  const opened = useRef(false)
  const bringIntoView = useCallback((step: HTMLElement | null) => {
    const body = step?.closest('.dialog-body')
    if (body && opened.current) body.scrollTop += step!.getBoundingClientRect().top - body.getBoundingClientRect().top
    if (body) opened.current = true
  }, [])

  const refresh = async () => {
    setClosing(false)
    await Promise.all([load(), onChange()])
  }

  if (!booking) {
    return <Dialog variant="drawer" title="Booking" onClose={onClose}>{error ? <Notice tone="error">{error}</Notice> : <p role="status" className="text-muted">Loading…</p>}</Dialog>
  }

  const b = booking
  const client = clientNames(b)
  const can = (status: BookingDetail['status']) => b.nextStatuses.includes(status)
  const closeKind = can('REJECTED') ? 'reject' : can('CANCELLED') ? 'cancel' : null
  const orDash = (value: string | null) => value ?? <Dash />
  // Remount forms when the booking changes, so they never keep values from the previous step.
  const step = `${b.status}-${b.amountPaid}-${b.totalQuoteAmount}`
  const closeButton = closeKind && <button type="button" onClick={() => setClosing(true)} className="link text-[0.9375rem] font-semibold text-muted">{closeKind === 'reject' ? 'Reject request' : 'Cancel booking'}</button>
  const form = { booking: b, onDone: refresh, secondary: closeButton }

  return (
    <Dialog variant="drawer" title={b.referenceCode} description={<span className="flex flex-wrap items-center gap-x-3 gap-y-1"><StatusPill status={b.status} /><span>{client.main}</span></span>} onClose={onClose}>
      <div className="space-y-8">
        {error && <Notice tone="error">{error}</Notice>}
        {b.closureReason && <Notice>Reason given to the client: {b.closureReason}</Notice>}

        {/* First, so whoever picks up the phone can confirm who is calling without scrolling. */}
        <section aria-label="Client contact">
          <Facts items={[
            ...((client.contact ? [['Company', client.main], ['Contact person', client.contact]] : [['Client', client.main]]) as [string, ReactNode][]),
            ['Phone', b.clientPhone ? <PhoneLinks key="phone" phone={b.clientPhone} /> : <Dash />],
            ['Email', <a key="email" className="link" href={`mailto:${b.clientEmail}`}>{b.clientEmail}</a>],
            ['KRA PIN', orDash(b.kraPin)],
            ['Delivery site', b.siteLocation],
          ]} />
        </section>

        {b.nextStatuses.length > 0 && (
          // The step that moves this booking forward: a tinted band across the full width of the drawer.
          <div key={closing ? 'closing' : step} ref={bringIntoView} className="-mx-5 space-y-5 border-y border-line bg-paper px-5 py-6 sm:-mx-8 sm:px-8 sm:py-7">
            {b.lockedBy && (
              <Notice tone="warning">This machine is held by <button type="button" className="link font-semibold" onClick={() => onOpen(b.lockedBy!.id)}>{b.lockedBy.referenceCode}</button> ({STATUS_LABELS[b.lockedBy.status].toLowerCase()}).</Notice>
            )}
            {closing && closeKind ? (
              <CloseForm booking={b} onDone={refresh} kind={closeKind} secondary={<button type="button" onClick={() => setClosing(false)} className="link text-[0.9375rem] font-semibold">Keep this booking</button>} />
            ) : (
              <>
                {b.status === 'PENDING_REVIEW' && <QuoteForm {...form} />}
                {b.status === 'QUOTED' && (
                  <>
                    <ApproveForm {...form} />
                    <details className="border-t border-line pt-4"><summary className="font-semibold">Revise the quote instead</summary><div className="mt-5"><QuoteForm booking={b} onDone={refresh} /></div></details>
                  </>
                )}
                {b.status === 'APPROVED' && <PaymentForm {...form} />}
                {b.status === 'PAID' && <HandoverForm {...form} />}
                {(b.status === 'ACTIVE' || b.status === 'OVERDUE') && <CompleteForm {...form} />}
              </>
            )}
          </div>
        )}

        <Section title="Machine" first={b.nextStatuses.length > 0}>
          <Facts items={[
            ['Unit', <>{b.fleetItem.name} <span className="plate text-xs">{b.fleetItem.registrationOrAssetCode}</span></>],
            ['Lease', `${months(b.durationMonths)}. ${leaseDates(b)}`],
            ['Requested', dateTime(b.createdAt)],
            ['Terms accepted', b.termsAcceptedAt ? `${dateTime(b.termsAcceptedAt)} (${b.termsVersion})` : <Dash />],
            ['Insurance expires', orDash(b.fleetItem.insuranceExpiry && date(b.fleetItem.insuranceExpiry))],
            ['NTSA inspection expires', orDash(b.fleetItem.inspectionExpiry && date(b.fleetItem.inspectionExpiry))],
            ...(b.startMeterReading !== null ? ([['Starting meter', meter(b.startMeterReading, b.fleetItem.meterUnit)]] as [string, ReactNode][]) : []),
            ...(b.endMeterReading !== null ? ([['Closing meter', meter(b.endMeterReading, b.fleetItem.meterUnit)]] as [string, ReactNode][]) : []),
          ]} />
          {b.handoverNotes && <p className="mt-3 bg-paper px-4 py-3 whitespace-pre-line">{b.handoverNotes}</p>}
        </Section>

        {b.totalQuoteAmount !== null && (
          <Section title="Quote and payments">
            <Ledger>
              <LedgerRow label={`${months(b.durationMonths)} × ${kes(b.monthlyRateSnapshot)}`} value={kes(b.monthlyRateSnapshot * b.durationMonths)} />
              <LedgerRow label="Mobilization" value={kes(b.mobilizationFee ?? 0)} />
              <LedgerRow label="VAT (16%)" value={b.vatAmount === null ? 'Not applied' : kes(b.vatAmount)} />
              <LedgerRow strong label="Total" value={kes(b.totalQuoteAmount)} />
              {b.payments.map((p) => <LedgerRow key={p.id} label={<>{date(p.createdAt)}, {p.mpesaOrBankRef}{p.verifiedBy && `, verified by ${p.verifiedBy.name}`}</>} value={`− ${kes(p.amountKes)}`} />)}
              {b.payments.length > 0 && <LedgerRow strong label="Balance" value={kes(b.totalQuoteAmount - (b.amountPaid ?? 0))} />}
            </Ledger>
            {['PAID', 'ACTIVE', 'OVERDUE', 'COMPLETED'].includes(b.status) && b.totalQuoteAmount > (b.amountPaid ?? 0) && (
              <details className="mt-4"><summary className="font-semibold">Record a later payment</summary><div key={step} className="mt-4"><PaymentForm booking={b} onDone={refresh} /></div></details>
            )}
          </Section>
        )}

        <div key={b.staffNotes ?? ''} className="border-t border-line pt-6"><NotesForm booking={b} onDone={refresh} /></div>

        <Section title="History">
          <ol className="space-y-3">
            {b.auditLogs.map((entry) => {
              const { text, failed } = describe(entry)
              return (
                <li key={entry.id} className="text-[0.9375rem]">
                  <p className={failed ? 'font-semibold text-red' : entry.action.startsWith('NOTIFICATION_') ? 'text-muted' : 'font-semibold'}>{text}</p>
                  <p className="tabular text-sm text-muted">{dateTime(entry.createdAt)}, {entry.staffUser?.name ?? (entry.action === 'REQUEST_RECEIVED' ? 'client' : 'automatic')}</p>
                </li>
              )
            })}
          </ol>
        </Section>
      </div>
    </Dialog>
  )
}
