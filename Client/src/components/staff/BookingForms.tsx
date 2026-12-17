'use client'

import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { DialogFooter } from '@/components/ui/Dialog'
import Field from '@/components/ui/Field'
import Notice from '@/components/ui/Notice'
import { kes, meter, months } from '@/lib/format'
import { previewQuote } from '@/lib/pricing'
import { staffSend } from '@/lib/request'
import type { BookingDetail, BookingItem, Condition } from '@/lib/types'
import MachineRow from './MachineRow'
import { useSession } from './StaffShell'
import { parseNumber, useAction } from './useAction'

interface FormProps {
  booking: BookingDetail
  onDone: () => Promise<void>
}

/** For forms that list the machines. */
interface RowsProps {
  now: number
  onOpen: (bookingId: string) => void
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
      className="space-y-4"
    >
      <h3 className="title text-lg">{title}</h3>
      {children}
      {inline ? buttons : <DialogFooter>{buttons}</DialogFooter>}
    </form>
  )
}

const commas = (amount: number) => amount.toLocaleString('en-KE')
const amountProps = { inputMode: 'numeric', autoComplete: 'off', className: 'tabular' } as const

/** Prices every machine on the booking. The monthly rate is set, so the one thing to type is the transport. */
export function QuoteForm({ booking: b, now, onOpen, onDone, secondary }: PrimaryProps & RowsProps) {
  const action = useAction()
  const { fieldErrors } = action
  const revising = b.status === 'QUOTED'
  const [applyVat, setApplyVat] = useState(b.vatEnabled)
  // Keyed by unit too, so a machine that is swapped in starts from its own figures.
  const [typed, setTyped] = useState<Record<string, { transport?: string; rate?: string }>>({})
  const lines = b.items.map((item) => {
    const key = `${item.id}:${item.fleetItem.id}`
    const { transport = commas(item.mobilizationFee ?? item.fleetItem.estimatedMobilizationKes), rate } = typed[key] ?? {}
    const type = (change: { transport?: string; rate?: string }) => setTyped((t) => ({ ...t, [key]: { ...t[key], ...change } }))
    return { item, transport, rate, type, mobilizationFee: parseNumber(transport), monthlyRate: rate === undefined ? item.monthlyRateSnapshot : parseNumber(rate) }
  })
  const sums = previewQuote(lines.map((l) => ({ monthlyRate: l.monthlyRate || 0, months: l.item.durationMonths, mobilizationFee: l.mobilizationFee || 0 })), applyVat)

  return (
    <ActionForm
      title={revising ? 'Revise the quote' : 'Prepare the quote'}
      submit={revising ? 'Send revised quote' : 'Send official quote'}
      busyLabel="Sending quote…"
      action={action}
      summary={kes(sums.total)}
      secondary={secondary}
      onSubmit={async () => {
        await staffSend(`bookings/${b.id}/quote`, 'POST', { items: lines.map((l) => ({ id: l.item.id, monthlyRate: l.monthlyRate, mobilizationFee: l.mobilizationFee })), applyVat })
        await onDone()
      }}
    >
      <p aria-hidden="true" className="!mb-0 hidden justify-end gap-4 text-sm font-semibold sm:flex"><span className="w-36">Mobilization (KES)</span><span className="w-14" /></p>
      <ul>
        {lines.map(({ item, transport, rate, type }, i) => {
          const rateError = fieldErrors[`items.${i}.monthlyRate`]
          const feeError = fieldErrors[`items.${i}.mobilizationFee`]
          const unit = `${item.fleetItem.name}, ${item.fleetItem.registrationOrAssetCode}`
          return (
            <MachineRow
              key={item.id}
              booking={b}
              item={item}
              now={now}
              onOpen={onOpen}
              onDone={onDone}
              rate={rate === undefined ? (
                <p>{kes(item.monthlyRateSnapshot)}/month <button type="button" onClick={() => type({ rate: commas(item.monthlyRateSnapshot) })} className="link ml-1 font-semibold">Edit rate<span className="sr-only"> for {unit}</span></button></p>
              ) : (
                <p className="mt-1 flex items-center gap-2">
                  {/* Focus moves here because the person has just asked for it. */}
                  <input {...amountProps} autoFocus aria-label={`Monthly rate (KES) for ${unit}`} aria-invalid={Boolean(rateError)} value={rate} onChange={(e) => type({ rate: e.target.value })} className="field tabular field-sm w-32" /> /month
                  {rateError && <span className="font-medium text-red">{rateError}</span>}
                </p>
              )}
              control={
                <label className="flex-none text-sm font-semibold">
                  <span className="mb-1 block sm:sr-only">Mobilization (KES)<span className="sr-only"> for {unit}</span></span>
                  <input {...amountProps} aria-invalid={Boolean(feeError)} value={transport} onChange={(e) => type({ transport: e.target.value })} className="field tabular field-sm w-36 font-normal" />
                  {feeError && <span className="mt-1 block max-w-36 font-medium text-red">{feeError}</span>}
                </label>
              }
            />
          )
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-line pt-3">
        <label className="flex items-center gap-3 font-medium"><input type="checkbox" checked={applyVat} onChange={(e) => setApplyVat(e.target.checked)} className="size-5 accent-ink" />Add 16% VAT</label>
        <dl className="tabular flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {([['Rental', sums.rental], ['Transport', sums.transport], ...(applyVat ? [['VAT', sums.vat]] : []), ['Total', sums.total]] as [string, number][]).map(([label, value]) => (
            <div key={label}><dt className="text-muted">{label}</dt><dd className={label === 'Total' ? 'font-bold' : 'font-semibold'}>{kes(value)}</dd></div>
          ))}
        </dl>
      </div>
      <p className="tabular text-sm text-muted">The client pays {kes(sums.upfront)} before delivery: the first month{b.items.length > 1 ? ' and transport for every machine' : ' plus transport'}.</p>
    </ActionForm>
  )
}

export function ApproveForm({ booking: b, now, onOpen, onDone, onRevise, secondary }: PrimaryProps & RowsProps & { onRevise: () => void }) {
  const action = useAction()
  const one = b.items.length === 1
  const blocked = b.items.some((i) => i.lockedBy || i.fleetItem.isBlacklisted)
  return (
    <ActionForm title="Waiting for the client to accept" submit={one ? 'Approve and lock asset' : `Approve and lock ${b.items.length} assets`} busyLabel="Locking…" action={action} disabled={blocked} secondary={secondary} onSubmit={async () => {
      await staffSend(`bookings/${b.id}/approve`, 'POST', {})
      await onDone()
    }}>
      {b.changedSinceQuote && <Notice tone="warning">The machines have changed since the client’s quote. Send a revised quote, or approve if they have already agreed.</Notice>}
      <ul className="!mb-2">{b.items.map((item) => <MachineRow key={item.id} booking={b} item={item} now={now} onOpen={onOpen} onDone={onDone} />)}</ul>
      <p className="tabular border-t border-line pt-3 text-[0.9375rem]">
        {blocked ? <span className="font-semibold text-red">{one ? 'This machine' : 'A machine'} is not free, so nothing can be approved yet.</span> : <>Approving reserves {one ? 'the machine' : `all ${b.items.length}`} and asks the client for <strong>{kes(b.upfrontDue)}</strong>.</>}{' '}
        <button type="button" onClick={onRevise} className="link font-semibold whitespace-nowrap">Revise the quote</button>
      </p>
    </ActionForm>
  )
}

/** What the client still has to pay before delivery, or the next month for the machines at work. */
function nextPayment(b: BookingDetail) {
  const paid = b.amountPaid ?? 0
  if (b.status === 'APPROVED') return Math.max(0, b.upfrontDue - paid)
  const month = b.items.filter((i) => i.itemStatus === 'ON_SITE').reduce((sum, i) => sum + i.monthlyRateSnapshot, 0)
  const balance = Math.max(0, (b.totalQuoteAmount ?? 0) - paid)
  return month ? Math.min(month, balance) : balance
}

export function PaymentForm({ booking: b, onDone, secondary }: PrimaryProps) {
  const { role } = useSession()
  const action = useAction()
  const { fieldErrors } = action
  const upfront = b.status === 'APPROVED'
  const outstanding = nextPayment(b)
  const [method, setMethod] = useState('BANK_EFT_RTGS')
  const [reference, setReference] = useState('')
  const [amount, setAmount] = useState(outstanding ? commas(outstanding) : '')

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
      <p className="text-[0.9375rem] text-muted">{upfront ? <>Still needed before dispatch: <strong className="tabular text-ink">{kes(outstanding)}</strong>. Part payments can go in one at a time.</> : 'For month 2 onwards. The lease status does not change.'} Check the company statement first.</p>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Method" error={fieldErrors.method}>
          <select value={method} onChange={(e) => setMethod(e.target.value)}><option value="BANK_EFT_RTGS">Bank EFT / RTGS</option><option value="MPESA_PAYBILL">M-Pesa Paybill</option></select>
        </Field>
        <Field label="Receipt code" error={fieldErrors.reference}><input autoComplete="off" className="uppercase" placeholder={method === 'MPESA_PAYBILL' ? 'SGH8K92LMN' : 'Bank reference'} value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        <Field label="Amount (KES)" error={fieldErrors.amountKes}><input {...amountProps} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      </div>
    </ActionForm>
  )
}

/** A text box that stays out of the way until someone asks for it. */
function OptionalNote({ label, add, value, onChange, error }: { label: string; add: string; value: string; onChange: (value: string) => void; error?: string }) {
  const [open, setOpen] = useState(false)
  if (!open && !value && !error) return <button type="button" onClick={() => setOpen(true)} className="link font-semibold">+ {add}</button>
  return <Field label={label} error={error}><textarea rows={2} autoFocus value={value} onChange={(e) => onChange(e.target.value)} /></Field>
}

const select = (options: string[]) => [<option key="" value="">Choose…</option>, ...options.map((o) => <option key={o}>{o}</option>)]

/** Meter, fuel, tyres and hydraulics in one line. The same at delivery and at return, so the two can be compared. */
function ConditionFields({ item, meterName, meterHint, atDelivery, value, onChange, errors }: {
  item: BookingItem; meterName: 'startMeterReading' | 'endMeterReading'; meterHint?: string; atDelivery?: Condition | null; value: Record<string, string>; onChange: (name: string, value: string) => void; errors: Record<string, string>
}) {
  const props = (name: string) => ({ value: value[name] ?? '', onChange: (e: { target: { value: string } }) => onChange(name, e.target.value) })
  const was = (before?: string) => (before ? `Was ${before.toLowerCase()}` : undefined)
  const hydraulics = !['LIGHT_COMMERCIAL', 'MEDIUM_CARGO'].includes(item.fleetItem.category)
  return (
    <div className={`grid grid-cols-2 gap-x-4 gap-y-3 ${hydraulics ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
      <Field label={item.fleetItem.meterUnit === 'HOURS' ? 'Meter (hours)' : 'Meter (km)'} hint={meterHint} error={errors[meterName]}><input inputMode="decimal" autoComplete="off" className="tabular" {...props(meterName)} /></Field>
      <Field label="Fuel" hint={was(atDelivery?.fuel)} error={errors.fuel}><select {...props('fuel')}>{select(['Empty', '1/4', '1/2', '3/4', 'Full'])}</select></Field>
      <Field label="Tyres or tracks" hint={was(atDelivery?.tyresOrTracks)} error={errors.tyresOrTracks}><select {...props('tyresOrTracks')}>{select(['Good', 'Worn', 'Damaged'])}</select></Field>
      {hydraulics && <Field label="Hydraulics" hint={was(atDelivery?.hydraulics)} error={errors.hydraulics}><select {...props('hydraulics')}>{select(['Good', 'Weak', 'Leaking'])}</select></Field>}
    </div>
  )
}
const reading = (text: string | undefined) => (text?.trim() ? parseNumber(text) : undefined)

interface MachineFormProps extends PrimaryProps {
  item: BookingItem
}

export function HandoverForm({ booking: b, item, onDone, secondary }: MachineFormProps) {
  const action = useAction()
  const { fieldErrors } = action
  const [values, setValues] = useState<Record<string, string>>({})
  const [notes, setNotes] = useState('')
  const [checklistSigned, setChecklistSigned] = useState(false)
  const { fleetItem: unit } = item
  return (
    <ActionForm title={`Hand over the ${unit.name}`} submit="Record handover" busyLabel="Recording…" action={action} disabled={!checklistSigned} secondary={secondary} onSubmit={async () => {
      await staffSend(`bookings/${b.id}/items/${item.id}/handover`, 'POST', { ...values, hydraulics: values.hydraulics || undefined, startMeterReading: reading(values.startMeterReading), notes, checklistSigned })
      await onDone()
    }}>
      <ConditionFields item={item} meterName="startMeterReading" meterHint={unit.currentMeterReading === null ? undefined : `Last ${meter(unit.currentMeterReading, unit.meterUnit)}`} value={values} onChange={(name, value) => setValues((v) => ({ ...v, [name]: value }))} errors={fieldErrors} />
      <OptionalNote label="Condition note" add="Add condition note" value={notes} onChange={setNotes} error={fieldErrors.notes} />
      <label className="flex items-start gap-3 font-medium"><input type="checkbox" checked={checklistSigned} onChange={(e) => setChecklistSigned(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-ink" /><span>The client signed the handover checklist on site <span className="block text-sm font-normal text-muted">This machine’s lease starts now and runs for {months(item.durationMonths)}.</span></span></label>
    </ActionForm>
  )
}

export function ReturnForm({ booking: b, item, onDone, secondary }: MachineFormProps) {
  const action = useAction()
  const { fieldErrors } = action
  const [values, setValues] = useState<Record<string, string>>({})
  const [notes, setNotes] = useState('')
  const [outcome, setOutcome] = useState<'READY' | 'MAINTENANCE' | ''>('')
  const [blacklistReason, setBlacklistReason] = useState('')
  const { fleetItem: unit } = item
  const last = b.items.every((i) => i.id === item.id || i.itemStatus === 'RETURNED')
  const balance = (b.totalQuoteAmount ?? 0) - (b.amountPaid ?? 0)
  const option = (value: 'READY' | 'MAINTENANCE', text: string) => (
    <label className={`flex items-center gap-3 border-[1.5px] bg-white px-3 py-2.5 font-medium ${outcome === value ? 'border-ink' : 'border-line'}`}>
      <input type="radio" name="outcome" checked={outcome === value} onChange={() => setOutcome(value)} className="size-5 shrink-0 accent-ink" />{text}
    </label>
  )
  return (
    <ActionForm title={`Take back the ${unit.name}`} submit={last ? 'Record return and close' : 'Record return'} busyLabel="Recording…" action={action} disabled={!outcome} secondary={secondary} onSubmit={async () => {
      await staffSend(`bookings/${b.id}/items/${item.id}/return`, 'POST', { ...values, hydraulics: values.hydraulics || undefined, endMeterReading: reading(values.endMeterReading), notes, outcome, blacklistReason })
      await onDone()
    }}>
      {last && balance > 0 && <Notice tone="warning"><span className="tabular">{kes(balance)}</span> of the quote has no recorded payment.</Notice>}
      <ConditionFields item={item} meterName="endMeterReading" meterHint={item.startMeterReading === null ? undefined : `Was ${meter(item.startMeterReading, unit.meterUnit)}`} atDelivery={item.dispatchCondition} value={values} onChange={(name, value) => setValues((v) => ({ ...v, [name]: value }))} errors={fieldErrors} />
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="sr-only">What happens to it next</legend>
        {option('READY', 'Ready: back on the catalog')}
        {option('MAINTENANCE', 'Needs work: keep it hidden')}
      </fieldset>
      {outcome === 'MAINTENANCE' && <Field label="What needs repair or inspection?" error={fieldErrors.blacklistReason}><input value={blacklistReason} onChange={(e) => setBlacklistReason(e.target.value)} placeholder="Hydraulic leak on boom ram" /></Field>}
      <OptionalNote label="Return note" add="Add return note" value={notes} onChange={setNotes} error={fieldErrors.notes} />
    </ActionForm>
  )
}

/** Late machines first, then deliveries still to make, then whichever lease ends soonest. */
function nextMachine(items: BookingItem[]): BookingItem | undefined {
  const time = (i: BookingItem) => new Date((i.itemStatus === 'ON_SITE' ? i.endDate : i.startDate) ?? 0).getTime()
  const soonest = (list: BookingItem[]) => [...list].sort((a, b) => time(a) - time(b))[0]
  return soonest(items.filter((i) => i.overdue)) ?? soonest(items.filter((i) => i.itemStatus === 'RESERVED')) ?? soonest(items.filter((i) => i.itemStatus === 'ON_SITE'))
}

/** After payment each machine is delivered and returned on its own. One is open at a time, and the footer acts on that one. */
export function FieldWork({ booking: b, now, onOpen, onDone, secondary }: PrimaryProps & RowsProps) {
  const [chosen, setChosen] = useState<string | null>(null)
  const current = b.items.find((i) => i.id === chosen && (i.itemStatus === 'RESERVED' || i.itemStatus === 'ON_SITE')) ?? nextMachine(b.items)
  return (
    <div className="space-y-5">
      <ul>
        {b.items.map((item) => {
          const todo = item.itemStatus === 'RESERVED' ? 'Hand over' : item.itemStatus === 'ON_SITE' ? 'Take back' : null
          const selected = b.items.length > 1 && item === current
          return (
            <MachineRow key={item.id} booking={b} item={item} now={now} onOpen={onOpen} onDone={onDone} selected={selected} control={
              todo && b.items.length > 1 && <button type="button" aria-pressed={selected} onClick={() => setChosen(item.id)} className="btn btn-plain btn-sm flex-none aria-pressed:border-ink">{todo}<span className="sr-only"> {item.fleetItem.registrationOrAssetCode}</span></button>
            } />
          )
        })}
      </ul>
      {current && (
        <div key={`${current.id}-${current.itemStatus}`} className="border-t border-line pt-4">
          {current.itemStatus === 'RESERVED' ? <HandoverForm booking={b} item={current} onDone={onDone} secondary={secondary} /> : <ReturnForm booking={b} item={current} onDone={onDone} secondary={secondary} />}
        </div>
      )}
    </div>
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
        {locked && <>{b.items.length === 1 ? `The ${b.items[0].fleetItem.name} goes` : `All ${b.items.length} machines go`} back on the public catalog. </>}
        {b.amountPaid ? <>The client has paid {kes(b.amountPaid)}, so agree a refund with finance. </> : null}
        This cannot be undone.
      </p>
      <Field label="Reason" hint="The client sees this in their email and SMS." error={fieldErrors.reason}><input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </ActionForm>
  )
}

/** A button until there is a note, then the note itself. */
export function NotesForm({ booking: b, onDone }: FormProps) {
  const { busy, run, formError } = useAction()
  const saved = b.staffNotes ?? ''
  const [editing, setEditing] = useState(false)
  const [notes, setNotes] = useState(saved)
  if (!editing) {
    if (!saved) return <button type="button" onClick={() => setEditing(true)} className="link font-semibold">+ Add note</button>
    return (
      <div>
        <p className="text-sm text-muted">Staff note <button type="button" onClick={() => setEditing(true)} className="link ml-1 font-semibold">Edit<span className="sr-only"> note</span></button></p>
        <p className="whitespace-pre-line [overflow-wrap:anywhere]">{saved}</p>
      </div>
    )
  }
  return (
    <form onSubmit={(e) => {
      e.preventDefault()
      void run(async () => {
        await staffSend(`bookings/${b.id}/notes`, 'PATCH', { staffNotes: notes })
        await onDone()
        setEditing(false)
      })
    }}>
      <Field label="Staff note" hint="Only staff see this."><textarea rows={2} autoFocus value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      {formError && <Notice tone="error" className="mt-3">{formError}</Notice>}
      <div className="mt-3 flex items-center gap-4">
        <button type="submit" disabled={busy || notes === saved} className="btn btn-dark btn-sm">{busy ? 'Saving…' : 'Save note'}</button>
        <button type="button" onClick={() => { setNotes(saved); setEditing(false) }} className="link text-[0.9375rem] font-semibold">Discard</button>
      </div>
    </form>
  )
}
