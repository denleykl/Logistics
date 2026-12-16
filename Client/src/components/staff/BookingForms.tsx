'use client'

import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { DialogFooter } from '@/components/ui/Dialog'
import Field from '@/components/ui/Field'
import { Ledger, LedgerRow } from '@/components/ui/Ledger'
import Notice from '@/components/ui/Notice'
import { date, kes, meter, months } from '@/lib/format'
import { previewQuote } from '@/lib/pricing'
import { staffSend } from '@/lib/request'
import type { BookingDetail } from '@/lib/types'
import { useSession } from './StaffShell'
import { parseNumber, useAction } from './useAction'

interface FormProps {
  booking: BookingDetail
  onDone: () => Promise<void>
}

interface PrimaryProps extends FormProps {
  /** Shown at the left of the footer, next to the main button. */
  secondary?: ReactNode
}

/**
 * A titled action. Its button sits in the drawer's fixed footer, or under the fields when `inline`
 * (for a second action that should not compete with the main one).
 */
function ActionForm({ title, submit, busyLabel, tone = 'primary', action, disabled, inline = false, summary, secondary, onSubmit, children }: {
  title: string; submit: string; busyLabel: string; tone?: 'primary' | 'danger'; action: ReturnType<typeof useAction>; disabled?: boolean; inline?: boolean; summary?: ReactNode; secondary?: ReactNode; onSubmit: () => Promise<void>; children?: ReactNode
}) {
  const id = useId()
  const { busy, formRef, formError, run } = action

  const buttons = (
    <>
      {formError && <Notice tone="error" className="mb-3">{formError}</Notice>}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {secondary}
        <div className={`flex items-center gap-4 ${inline ? '' : 'ml-auto'}`}>
          {summary && <span className="tabular hidden font-semibold sm:block">{summary}</span>}
          <button type="submit" form={id} disabled={busy || disabled} className={`btn ${tone === 'danger' ? 'btn-danger' : inline ? 'btn-dark' : 'btn-primary'}`}>{busy ? busyLabel : submit}</button>
        </div>
      </div>
    </>
  )
  return (
    <form
      id={id}
      ref={formRef}
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        void run(onSubmit)
      }}
      className="space-y-5"
    >
      <h3 className="title text-lg">{title}</h3>
      {children}
      {inline ? buttons : <DialogFooter>{buttons}</DialogFooter>}
    </form>
  )
}

const amountProps = { inputMode: 'numeric', autoComplete: 'off', className: 'tabular' } as const

export function QuoteForm({ booking: b, onDone, secondary }: PrimaryProps) {
  const action = useAction()
  const { fieldErrors } = action
  const revising = b.status === 'QUOTED'
  const [rate, setRate] = useState(String(b.monthlyRateSnapshot))
  const [transport, setTransport] = useState(String(b.mobilizationFee ?? b.fleetItem.estimatedMobilizationKes))
  const [applyVat, setApplyVat] = useState(b.vatAmount !== null)
  const [notes, setNotes] = useState(b.staffNotes ?? '')
  const [monthlyRate, mobilizationFee] = [parseNumber(rate), parseNumber(transport)]
  const preview = previewQuote({ monthlyRate: monthlyRate || 0, months: b.durationMonths, mobilizationFee: mobilizationFee || 0, applyVat })

  return (
    <ActionForm
      title={revising ? 'Revise the quote' : 'Prepare the official quote'}
      submit={revising ? 'Send revised quote' : 'Send official quote'}
      busyLabel="Sending quote…"
      action={action}
      inline={revising}
      summary={revising ? undefined : kes(preview.total)}
      secondary={secondary}
      onSubmit={async () => {
        await staffSend(`bookings/${b.id}/quote`, 'POST', { monthlyRate, mobilizationFee, applyVat, staffNotes: notes })
        await onDone()
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Monthly rate (KES)" error={fieldErrors.monthlyRate}><input {...amountProps} value={rate} onChange={(e) => setRate(e.target.value)} /></Field>
        <Field label="Mobilization (KES)" hint={`Syokimau to ${b.siteLocation}`} error={fieldErrors.mobilizationFee}><input {...amountProps} value={transport} onChange={(e) => setTransport(e.target.value)} /></Field>
      </div>
      <label className="flex items-center gap-3 font-medium"><input type="checkbox" checked={applyVat} onChange={(e) => setApplyVat(e.target.checked)} className="size-5 accent-ink" />Add 16% VAT</label>
      <Field label="Staff notes" hint="Only staff see these." error={fieldErrors.staffNotes}><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      <div className="bg-white px-4 py-3">
        <Ledger>
          <LedgerRow label={`${months(b.durationMonths)} × ${kes(monthlyRate || 0)}`} value={kes(preview.rental)} />
          <LedgerRow label="Mobilization" value={kes(mobilizationFee || 0)} />
          {applyVat && <LedgerRow label="VAT (16%)" value={kes(preview.vat)} />}
          <LedgerRow strong label="Total" value={kes(preview.total)} />
        </Ledger>
        <p className="tabular mt-1 text-sm text-muted">Due before dispatch: {kes(preview.upfront)}</p>
      </div>
    </ActionForm>
  )
}

export function ApproveForm({ booking: b, onDone, secondary }: PrimaryProps) {
  const action = useAction()
  const blocked = b.fleetItem.isBlacklisted ? `${b.fleetItem.name} is out of service: ${b.fleetItem.blacklistReason}` : b.lockedBy ? `${b.fleetItem.name} is already locked by ${b.lockedBy.referenceCode}.` : null
  return (
    <ActionForm title="Client has accepted" submit="Approve and lock asset" busyLabel="Locking…" action={action} disabled={Boolean(blocked)} secondary={secondary} onSubmit={async () => {
      await staffSend(`bookings/${b.id}/approve`, 'POST', {})
      await onDone()
    }}>
      {blocked ? <Notice tone="warning">{blocked}</Notice> : <p>This takes the {b.fleetItem.name} <span className="plate text-xs">{b.fleetItem.registrationOrAssetCode}</span> off the public catalog and asks the client to pay {kes(b.upfrontDue)}.</p>}
    </ActionForm>
  )
}

export function PaymentForm({ booking: b, onDone, secondary }: PrimaryProps) {
  const { role } = useSession()
  const action = useAction()
  const { fieldErrors } = action
  const paid = b.amountPaid ?? 0
  const upfront = b.status === 'APPROVED'
  const outstanding = Math.max(0, upfront ? b.upfrontDue - paid : Math.min(b.monthlyRateSnapshot, (b.totalQuoteAmount ?? 0) - paid))
  const [method, setMethod] = useState('BANK_EFT_RTGS')
  const [reference, setReference] = useState('')
  const [amount, setAmount] = useState(outstanding ? String(outstanding) : '')

  if (role === 'OPERATIONS') {
    return (
      <>
        <p className="text-muted">{upfront ? `Waiting for ${kes(outstanding)}. ` : ''}Finance or an administrator records payments.</p>
        {secondary && <DialogFooter>{secondary}</DialogFooter>}
      </>
    )
  }
  return (
    <ActionForm title={upfront ? 'Verify the upfront payment' : 'Record a later payment'} submit="Verify payment" busyLabel="Verifying…" action={action} inline={!upfront} secondary={secondary} onSubmit={async () => {
      await staffSend(`bookings/${b.id}/payments`, 'POST', { method, reference, amountKes: parseNumber(amount) })
      await onDone()
    }}>
      <p className="text-muted">{upfront ? <>Still needed before dispatch: <strong className="tabular text-ink">{kes(outstanding)}</strong>. The booking becomes Paid once receipts cover it, so M-Pesa part payments can go in one at a time.</> : 'For month 2 onwards. The lease status does not change.'}</p>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Method" error={fieldErrors.method}>
          <select value={method} onChange={(e) => setMethod(e.target.value)}><option value="BANK_EFT_RTGS">Bank EFT / RTGS</option><option value="MPESA_PAYBILL">M-Pesa Paybill</option></select>
        </Field>
        <Field label="Receipt code" error={fieldErrors.reference}><input autoComplete="off" className="uppercase" placeholder={method === 'MPESA_PAYBILL' ? 'SGH8K92LMN' : 'Bank reference'} value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        <Field label="Amount (KES)" error={fieldErrors.amountKes}><input {...amountProps} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      </div>
      <p className="text-sm text-muted">Check the company statement first. Each receipt code can be used once.</p>
    </ActionForm>
  )
}

export function HandoverForm({ booking: b, onDone, secondary }: PrimaryProps) {
  const action = useAction()
  const { fieldErrors } = action
  const [reading, setReading] = useState('')
  const [fuelLevel, setFuelLevel] = useState('')
  const [conditionNotes, setConditionNotes] = useState('')
  const [checklistSigned, setChecklistSigned] = useState(false)
  const unit = b.fleetItem.meterUnit
  return (
    <ActionForm title="Record the handover" submit="Activate lease" busyLabel="Activating…" action={action} disabled={!checklistSigned} secondary={secondary} onSubmit={async () => {
      await staffSend(`bookings/${b.id}/activate`, 'POST', { startMeterReading: reading.trim() ? parseNumber(reading) : undefined, fuelLevel: fuelLevel || undefined, conditionNotes, checklistSigned })
      await onDone()
    }}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={unit === 'HOURS' ? 'Starting hour-meter (hrs)' : 'Starting odometer (km)'} hint={b.fleetItem.currentMeterReading === null ? undefined : `Last recorded: ${meter(b.fleetItem.currentMeterReading, unit)}`} error={fieldErrors.startMeterReading}>
          <input inputMode="decimal" autoComplete="off" className="tabular" value={reading} onChange={(e) => setReading(e.target.value)} />
        </Field>
        <Field label="Fuel level" error={fieldErrors.fuelLevel}>
          <select value={fuelLevel} onChange={(e) => setFuelLevel(e.target.value)}><option value="">Choose…</option>{['Empty', '1/4', '1/2', '3/4', 'Full'].map((f) => <option key={f}>{f}</option>)}</select>
        </Field>
      </div>
      <Field label="Condition notes" error={fieldErrors.conditionNotes}><textarea rows={2} value={conditionNotes} onChange={(e) => setConditionNotes(e.target.value)} /></Field>
      <label className="flex items-start gap-3 font-medium"><input type="checkbox" checked={checklistSigned} onChange={(e) => setChecklistSigned(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-ink" />The client signed the handover checklist on site</label>
      <p className="text-sm text-muted">The lease starts now and runs for {months(b.durationMonths)}.</p>
    </ActionForm>
  )
}

export function CompleteForm({ booking: b, onDone, secondary }: PrimaryProps) {
  const action = useAction()
  const { fieldErrors } = action
  const [reading, setReading] = useState('')
  const [condition, setCondition] = useState<'READY' | 'MAINTENANCE' | ''>('')
  const [blacklistReason, setBlacklistReason] = useState('')
  const [returnNotes, setReturnNotes] = useState('')
  const unit = b.fleetItem.meterUnit
  const balance = (b.totalQuoteAmount ?? 0) - (b.amountPaid ?? 0)
  const option = (value: 'READY' | 'MAINTENANCE', title: string, text: string) => (
    <label className={`flex items-start gap-3 border-[1.5px] p-3.5 ${condition === value ? 'border-ink bg-white' : 'border-line bg-white'}`}>
      <input type="radio" name="condition" checked={condition === value} onChange={() => setCondition(value)} className="mt-0.5 size-5 shrink-0 accent-ink" />
      <span><span className="block font-semibold">{title}</span><span className="text-[0.9375rem] text-muted">{text}</span></span>
    </label>
  )
  return (
    <ActionForm title="Off-hire the machine" submit="Complete lease" busyLabel="Completing…" action={action} disabled={!condition} secondary={secondary} onSubmit={async () => {
      await staffSend(`bookings/${b.id}/complete`, 'POST', { endMeterReading: reading.trim() ? parseNumber(reading) : undefined, condition, blacklistReason, returnNotes })
      await onDone()
    }}>
      {balance > 0 && <Notice tone="warning"><span className="tabular">{kes(balance)}</span> of the quote has no recorded payment.</Notice>}
      <Field label={unit === 'HOURS' ? 'Closing hour-meter (hrs)' : 'Closing odometer (km)'} hint={`At handover: ${meter(b.startMeterReading, unit)}`} error={fieldErrors.endMeterReading} className="sm:max-w-64">
        <input inputMode="decimal" autoComplete="off" className="tabular" value={reading} onChange={(e) => setReading(e.target.value)} />
      </Field>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-1.5 text-sm font-semibold">Condition at the yard</legend>
        {option('READY', 'Ready to lease', 'Goes back on the public catalog.')}
        {option('MAINTENANCE', 'Needs work', 'Stays hidden until you clear it.')}
      </fieldset>
      {condition === 'MAINTENANCE' && <Field label="What needs repair or inspection?" error={fieldErrors.blacklistReason}><input value={blacklistReason} onChange={(e) => setBlacklistReason(e.target.value)} placeholder="Hydraulic leak on boom ram" /></Field>}
      <Field label="Return notes" error={fieldErrors.returnNotes}><textarea rows={2} value={returnNotes} onChange={(e) => setReturnNotes(e.target.value)} /></Field>
    </ActionForm>
  )
}

export function CloseForm({ booking: b, kind, onDone, secondary }: PrimaryProps & { kind: 'reject' | 'cancel' }) {
  const action = useAction()
  const { fieldErrors } = action
  const holdExpired = kind === 'cancel' && b.status === 'APPROVED'
  const [reason, setReason] = useState(holdExpired ? 'Payment was not received within the hold period' : '')
  const locked = b.status === 'APPROVED' || b.status === 'PAID'
  return (
    <ActionForm tone="danger" title={kind === 'reject' ? 'Reject this request' : 'Cancel this booking'} submit={kind === 'reject' ? 'Reject request' : 'Cancel booking'} busyLabel={kind === 'reject' ? 'Rejecting…' : 'Cancelling…'} action={action} secondary={secondary} onSubmit={async () => {
      await staffSend(`bookings/${b.id}/${kind}`, 'POST', { reason })
      await onDone()
    }}>
      <p className="text-muted">
        {locked && <>The {b.fleetItem.name} goes back on the public catalog. </>}
        {b.amountPaid ? <>The client has paid {kes(b.amountPaid)}, so agree a refund with finance. </> : null}
        This cannot be undone.
      </p>
      <Field label="Reason" hint="The client sees this in their email and SMS." error={fieldErrors.reason}><input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </ActionForm>
  )
}

export function NotesForm({ booking: b, onDone }: FormProps) {
  const { busy, run, formError } = useAction()
  const [notes, setNotes] = useState(b.staffNotes ?? '')
  return (
    <form onSubmit={(e) => {
      e.preventDefault()
      void run(async () => {
        await staffSend(`bookings/${b.id}/notes`, 'PATCH', { staffNotes: notes })
        await onDone()
      })
    }}>
      <Field label="Staff notes" hint="Only staff see these."><textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      {formError && <Notice tone="error" className="mt-3">{formError}</Notice>}
      {notes !== (b.staffNotes ?? '') && <button type="submit" disabled={busy} className="btn btn-plain btn-sm mt-3">{busy ? 'Saving…' : 'Save notes'}</button>}
    </form>
  )
}

export const leaseDates = (b: BookingDetail) => (b.activatedAt ? `${date(b.activatedAt)} to ${date(b.endDate)}` : `Starts ${date(b.startDate)}`)
