'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Dialog from '@/components/ui/Dialog'
import { Ledger, LedgerRow } from '@/components/ui/Ledger'
import Notice from '@/components/ui/Notice'
import { EarlierVersions, WhatChanged } from '@/components/ui/QuoteVersions'
import StatusPill from '@/components/ui/StatusPill'
import Thread from '@/components/ui/Thread'
import { date, dateTime, days, kes, months } from '@/lib/format'
import { staffSend } from '@/lib/request'
import type { AuditEntry, BookingDetail } from '@/lib/types'
import { acceptanceText, AnswerForm, CloseForm, EtimsRefForm, FieldWork, NotesForm, PaymentForm, QuoteForm, RefundForm } from './BookingForms'
import ClientStrip from './ClientStrip'
import MachineRow from './MachineRow'
import { useSession } from './StaffShell'

const ACTIONS: Record<string, string> = {
  REQUEST_RECEIVED: 'Request received from the website',
  QUOTE_SENT: 'Official quote sent',
  QUOTE_REVISED: 'Quote revised',
  QUOTE_ACCEPTED: 'Quote accepted by the client',
  QUOTE_DECLINED: 'Quote declined by the client',
  ASSET_LOCKED: 'Approved and locked',
  MACHINE_SWAPPED: 'Machine swapped',
  MACHINE_REMOVED: 'Machine taken off the booking',
  MACHINE_DELIVERED: 'Handed over',
  MACHINE_RETURNED: 'Returned',
  HOLDOVER_CHARGED: 'Holdover fee charged',
  HOLDOVER_WAIVED: 'Holdover fee waived',
  LEASE_EXTENDED: 'Lease extended',
  BREAKDOWN_REPORTED: 'Breakdown logged',
  BREAKDOWN_RESOLVED: 'Breakdown closed',
  UNIT_REPLACED: 'Replaced during the lease',
  PAYMENT_VERIFIED: 'Payment verified',
  REFUND_RECORDED: 'Refund recorded',
  ETIMS_REF_UPDATED: 'eTIMS invoice ref updated',
  LEASE_ACTIVATED: 'Handover recorded, lease started',
  LEASE_COMPLETED: 'Lease completed',
  LEASE_OVERDUE: 'Flagged overdue',
  HOLD_EXPIRED_ALERTED: 'Expired payment hold alert sent',
  BOOKING_REJECTED: 'Request rejected',
  BOOKING_CANCELLED: 'Booking cancelled',
  UNIT_BLACKLISTED: 'Unit sent to maintenance',
  NOTES_UPDATED: 'Staff notes updated',
}
const MESSAGES: Record<string, string> = {
  NEW_REQUEST: 'Staff alert',
  PENDING_REVIEW: 'Request confirmation',
  QUOTED: 'Quote',
  QUOTE_ACCEPTED: 'Acceptance notice',
  QUOTE_DECLINED: 'Decline notice',
  APPROVED: 'Reservation notice',
  PAYMENT_RECEIVED: 'Payment acknowledgement',
  PAID: 'Payment receipt',
  ACTIVE: 'Lease-start notice',
  EXPIRY_REMINDER: 'Lease-end reminder',
  HOLD_EXPIRED: 'Expired hold alert to staff',
  LEASE_OVERDUE: 'Overdue alert to staff',
  PAYMENT_REMINDER: 'Payment reminder',
  PAYMENT_LATE: 'Late payment alert to staff',
  LEASE_EXTENDED: 'Extension notice',
  BREAKDOWN_REPORTED: 'Breakdown notice',
  BREAKDOWN_RESOLVED: 'Back-to-work notice',
  UNIT_REPLACED: 'Replacement notice',
  MACHINE_RETURNED: 'Return notice',
  MACHINE_REMOVED: 'Change notice',
  MESSAGE_TO_CLIENT: 'Your message to the client',
  MESSAGE_TO_STAFF: 'Client’s message, to staff',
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
  const what = [m.unit, ...(Array.isArray(m.units) ? m.units : [])].filter(Boolean).join(', ') + (m.replacement ? ` ${entry.action === 'UNIT_REPLACED' ? 'with' : 'for'} ${m.replacement}` : '')
  const numbers = [
    entry.action.startsWith('QUOTE_') && m.revision && `version ${m.revision}${m.via === 'PHONE' ? ', by phone' : m.via === 'LPO' ? ', with an LPO' : m.via === 'ONLINE' ? ', online' : ''}`,
    entry.action === 'QUOTE_ACCEPTED' && m.note,
    entry.action === 'LEASE_EXTENDED' && `${m.days ? days(Number(m.days)) : months(Number(m.months))}, now ends ${date(String(m.endDate))}, total ${kes(Number(m.total))}`,
    entry.action === 'HOLDOVER_CHARGED' && `${days(Number(m.holdoverDays))} overdue, ${kes(Number(m.holdoverFeeKes))}, total ${kes(Number(m.total))}`,
    entry.action === 'HOLDOVER_WAIVED' && `${days(Number(m.holdoverDays))} overdue`,
    entry.action === 'BREAKDOWN_REPORTED' && m.notes,
    m.downtimeDays && [`${days(Number(m.downtimeDays))} down`, m.daysAdded ? `${days(Number(m.daysAdded))} added` : m.creditKes ? `${kes(Number(m.creditKes))} credited` : 'nothing owed'].join(', '),
    m.etimsCreditNoteRef && `eTIMS credit note ${m.etimsCreditNoteRef}`,
  ]
  const detail = [
    entry.action === 'PAYMENT_VERIFIED' || entry.action === 'REFUND_RECORDED' ? `${kes(Number(m.amountKes))}, ${m.reference}`
      : entry.action === 'ETIMS_REF_UPDATED' ? (m.to ? String(m.to) : 'cleared')
      : what,
    ...numbers,
    m.reason,
  ].filter(Boolean).map((d) => `: ${d}`).join('')
  return { text: (ACTIONS[entry.action] ?? humanise(entry.action)) + detail }
}

interface Props {
  id: string
  onClose: () => void
  onOpen: (id: string) => void
  onChange: () => Promise<void>
}

export default function BookingDrawer({ id, onClose, onOpen, onChange }: Props) {
  const { role } = useSession()
  const [loaded, setLoaded] = useState<{ booking: BookingDetail; now: number } | null>(null)
  const [error, setError] = useState('')
  /** A detour from the normal next step. */
  const [detour, setDetour] = useState<'closing' | 'revising' | null>(null)
  const [approvalWarnings, setApprovalWarnings] = useState<string[]>([])

  const load = useCallback(async () => {
    try {
      setLoaded({ booking: await staffSend<BookingDetail>(`bookings/${id}`), now: Date.now() })
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }, [id])
  useEffect(() => {
    const first = setTimeout(load, 0)
    return () => clearTimeout(first)
  }, [load])

  // The footer buttons work from anywhere in the drawer, so when one of them changes the step, go to it.
  const opened = useRef(false)
  const bringIntoView = useCallback((step: HTMLElement | null) => {
    const body = step?.closest('.dialog-body')
    if (body && opened.current) body.scrollTop = 0
    if (body) opened.current = true
  }, [])

  const refresh = async () => {
    await Promise.all([load(), onChange()])
    setDetour(null)
  }

  if (!loaded) {
    return <Dialog variant="drawer" title="Booking" onClose={onClose}>{error ? <Notice tone="error">{error}</Notice> : <p role="status" className="text-muted">Loading…</p>}</Dialog>
  }

  const { booking: b, now } = loaded
  const can = (status: BookingDetail['status']) => b.nextStatuses.includes(status)
  const closeKind = can('REJECTED') ? 'reject' : can('CANCELLED') ? 'cancel' : null
  // Remount forms when the booking changes, so they never keep values from the previous step.
  const step = [b.status, b.revisions.length, b.quoteAccepted, b.changedSinceQuote, b.amountPaid, b.refunds.length, b.netPaid, b.etimsInvoiceRef ?? '', b.totalQuoteAmount, ...b.items.map((i) => `${i.itemStatus}${i.endDate}${i.holdoverDays ?? 0}${i.holdoverFeeKes ?? 0}${i.breakdowns.map((log) => log.resolvedAt ?? 'open')}`)].join('-')
  const link = (text: string, onClick: () => void) => <button type="button" onClick={onClick} className="link text-[0.9375rem] font-semibold text-muted">{text}</button>
  const closeButton = closeKind && link(closeKind === 'reject' ? 'Reject request' : 'Cancel booking', () => setDetour('closing'))
  const form = { booking: b, now, onOpen, onDone: refresh, secondary: closeButton }
  const rows = <ul>{b.items.map((item) => <MachineRow key={item.id} booking={b} item={item} now={now} onOpen={onOpen} onDone={refresh} />)}</ul>
  const balance = (b.totalQuoteAmount ?? 0) - b.netPaid
  const canFinance = role === 'ADMIN' || role === 'FINANCE'
  const version = b.revisions.at(-1)
  const waiting = b.messages.findLast((m) => m.author !== 'SYSTEM')?.author === 'CLIENT'
  const failed = b.auditLogs.filter((entry) => describe(entry).failed).length

  return (
    <Dialog variant="drawer" title={b.referenceCode} badge={<StatusPill status={b.status} />} description={<ClientStrip booking={b} />} onClose={onClose}>
      <div className="space-y-5">
        {error && <Notice tone="error">{error}</Notice>}
        {approvalWarnings.length > 0 && ['APPROVED', 'PAID'].includes(b.status) && (
          <Notice tone="warning">
            <p className="font-semibold">Paperwork warning on approval:</p>
            <ul className="mt-1 list-disc pl-5">{approvalWarnings.map((w) => <li key={w}>{w}</li>)}</ul>
          </Notice>
        )}
        {b.closureReason && <Notice>{b.declinedByClientAt ? 'The client declined the quote' : 'Reason given to the client'}: {b.closureReason}</Notice>}

        {b.nextStatuses.length === 0 ? rows : (
          // The step that moves this booking forward: a tinted band across the full width of the drawer.
          <div key={`${detour}-${step}`} ref={bringIntoView} className="-mx-5 -mt-6 border-b border-line bg-paper px-5 pt-4 pb-5 sm:-mx-8 sm:-mt-7 sm:px-8">
            {detour === 'closing' && closeKind ? <CloseForm booking={b} onDone={refresh} kind={closeKind} secondary={link('Keep this booking', () => setDetour(null))} />
              : b.status === 'PENDING_REVIEW' ? <QuoteForm {...form} />
              : b.status === 'QUOTED' ? (b.changedSinceQuote ? <QuoteForm {...form} /> : detour === 'revising' ? <QuoteForm {...form} secondary={link('Keep the quote as it is', () => setDetour(null))} /> : <AnswerForm {...form} onRevise={() => setDetour('revising')} onApproved={setApprovalWarnings} />)
              : b.status === 'APPROVED' ? <>{rows}<div className="mt-1 border-t border-line pt-4"><PaymentForm {...form} /></div></>
              : <FieldWork {...form} />}
          </div>
        )}

        <div key={`note-${b.staffNotes ?? ''}`}><NotesForm booking={b} onDone={refresh} /></div>

        <section className="border-t border-line pt-5">
          <h3 className="title mb-3 text-lg">Messages with the client{waiting && <span className="ml-2 text-[0.9375rem] font-semibold text-amber-text">waiting for an answer</span>}</h3>
          <Thread
            entries={b.messages}
            nameOf={(m) => (m.author === 'CLIENT' ? b.clientName : `${(m as (typeof b.messages)[number]).staffUser?.name ?? 'Staff'} (us)`)}
            empty="Nothing here yet. From now on, quotes, payments and other steps are added here by themselves."
            label="Write to the client"
            shown={3}
            folded={!waiting}
            hint="The client reads this on their booking page and by email. For something only staff should see, add a staff note instead."
            onSend={async (body) => {
              await staffSend(`bookings/${b.id}/messages`, 'POST', { body })
              // Not refresh(): a quote being revised above must not close.
              await Promise.all([load(), onChange()])
            }}
          />
        </section>

        {b.totalQuoteAmount !== null && (
          <section className="border-t border-line pt-5">
            <div className="flex items-baseline justify-between gap-4">
              <h3 className="title text-lg">Quote and payments</h3>
              <a href={`/quote/${b.referenceCode}?k=${b.trackingKey}`} target="_blank" rel="noopener" className="link text-[0.9375rem] font-semibold">Open to print</a>
            </div>
            {version && <p className="text-[0.9375rem] text-muted">Version {version.number}, sent {dateTime(version.sentAt)}{version.sentBy && ` by ${version.sentBy.name}`}. <span className="[overflow-wrap:anywhere]">{acceptanceText(version)}</span></p>}
            {version && (version.note || version.changes.length > 0) && <details className="mt-2"><summary className="font-semibold">{version.number === 1 ? 'Note to the client' : 'What changed in this version'}</summary><WhatChanged note={version.note} changes={version.changes} className="mt-2 text-[0.9375rem]" /></details>}
            <Ledger className="mt-1">
              <LedgerRow label={b.vatAmount === null ? 'Total, no VAT' : `Total, with ${kes(b.vatAmount)} VAT`} value={kes(b.totalQuoteAmount)} />
              {b.adjustments.credits > 0 && <LedgerRow label="Includes a breakdown credit of" value={kes(b.adjustments.credits)} />}
              {b.adjustments.replacementTransport > 0 && <LedgerRow label="Includes replacement transport of" value={kes(b.adjustments.replacementTransport)} />}
              {(b.adjustments.holdoverFees ?? 0) > 0 && <LedgerRow label="Includes holdover fees of" value={kes(b.adjustments.holdoverFees!)} />}
              {b.payments.map((p) => <LedgerRow key={p.id} label={<>{date(p.paidAt)}, {p.mpesaOrBankRef}{p.verifiedBy && `, verified by ${p.verifiedBy.name}`}</>} value={`−\u00a0${kes(p.amountKes)}`} />)}
              {b.refunds.map((r) => <LedgerRow key={r.id} label={<>Refund {date(r.refundedAt)}, {r.mpesaOrBankRef}{r.recordedBy && `, by ${r.recordedBy.name}`}{r.etimsCreditNoteRef && `, eTIMS ${r.etimsCreditNoteRef}`} — {r.reason}</>} value={`+\u00a0${kes(r.amountKes)}`} />)}
              {(b.payments.length > 0 || b.refunds.length > 0 || (b.adjustments.holdoverFees ?? 0) > 0) && <LedgerRow strong label={balance < 0 ? 'Paid above the total' : 'Balance'} value={kes(Math.abs(balance))} />}
            </Ledger>
            {b.revisions.length > 1 && <details className="mt-3"><summary className="mb-2 font-semibold">Earlier versions ({b.revisions.length - 1})</summary><EarlierVersions versions={b.revisions.slice(0, -1)} about={(v) => [v.sentBy && `Sent by ${v.sentBy.name}.`, acceptanceText(v)].filter(Boolean).join(' ') || null} /></details>}
            {b.nextPayment && <p className={`tabular mt-2 text-[0.9375rem] ${b.nextPayment.late ? 'font-semibold text-red' : 'text-muted'}`}>{b.nextPayment.late ? `${kes(b.nextPayment.amountKes)} is late, due since ${date(b.nextPayment.dueDate)}` : `Next payment: ${kes(b.nextPayment.amountKes)} by ${date(b.nextPayment.dueDate)}`}</p>}
            {canFinance && ['QUOTED', 'APPROVED', 'PAID', 'ACTIVE', 'OVERDUE', 'COMPLETED'].includes(b.status) && (
              <div key={`etims-${b.etimsInvoiceRef ?? ''}`} className="mt-3"><EtimsRefForm booking={b} onDone={refresh} /></div>
            )}
            {canFinance && ['PAID', 'ACTIVE', 'OVERDUE', 'COMPLETED'].includes(b.status) && balance > 0 && (
              <details className="mt-3" open={b.nextPayment?.late || b.status === 'COMPLETED'}><summary className="font-semibold">{b.status === 'COMPLETED' ? 'Record settling payment' : 'Record a later payment'}</summary><div key={step} className="mt-4"><PaymentForm booking={b} onDone={refresh} /></div></details>
            )}
            {!canFinance && b.status === 'COMPLETED' && balance > 0 && (
              <p className="tabular mt-3 text-[0.9375rem] text-muted">Unpaid balance of {kes(balance)}. Finance or an administrator records settling payments.</p>
            )}
            {canFinance && b.netPaid > 0 && (
              <details className="mt-3"><summary className="font-semibold">Record a refund</summary><div key={`refund-${step}`} className="mt-4"><RefundForm booking={b} onDone={refresh} /></div></details>
            )}
          </section>
        )}

        <details className="border-t border-line pt-5">
          <summary className="title text-lg">History{failed > 0 && <span className="ml-2 text-[0.9375rem] font-semibold text-red">{failed} {failed === 1 ? 'message' : 'messages'} not delivered</span>}</summary>
          <ol className="mt-4 space-y-3">
            {b.auditLogs.map((entry) => {
              const { text, failed: undelivered } = describe(entry)
              return (
                <li key={entry.id} className="text-[0.9375rem]">
                  <p className={undelivered ? 'font-semibold text-red' : entry.action.startsWith('NOTIFICATION_') ? 'text-muted' : 'font-semibold'}>{text}</p>
                  <p className="tabular text-sm text-muted">{dateTime(entry.createdAt)}, {entry.staffUser?.name ?? (['REQUEST_RECEIVED', 'QUOTE_ACCEPTED', 'QUOTE_DECLINED'].includes(entry.action) ? 'client' : 'automatic')}</p>
                </li>
              )
            })}
          </ol>
        </details>
      </div>
    </Dialog>
  )
}
