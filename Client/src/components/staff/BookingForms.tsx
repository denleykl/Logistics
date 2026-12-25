'use client'

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { DialogFooter } from '@/components/ui/Dialog'
import Field from '@/components/ui/Field'
import Notice from '@/components/ui/Notice'
import { BREAKDOWNS, capitalise, CLIENT_TYPES, date, dateTime, days, daysBetween, hireLength, isoDay, kes, meter, months, percent } from '@/lib/format'
import { previewLineHire, previewQuote } from '@/lib/pricing'
import { staffSend } from '@/lib/request'
import type { BookingDetail, BookingItem, BreakdownCategory, ClientType, Condition, MeterUnit, StaffRevision, ApprovalResult } from '@/lib/types'
import MachineRow from './MachineRow'
import { useSession } from './StaffShell'
import { parseNumber, useAction } from './useAction'
import { useFreeMachines } from './useFreeMachines'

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
interface Typed {
  transport?: string
  rate?: string
  startDate?: string
  months?: number
}
const amountProps = { inputMode: 'numeric', autoComplete: 'off', className: 'tabular' } as const

/**
 * Prices every machine on the booking. The monthly rate and dates are set, so the one thing to type is the
 * transport. Sending it again makes a new version, which the client has to accept.
 */
export function QuoteForm({ booking: b, now, onOpen, onDone, secondary }: PrimaryProps & RowsProps) {
  const action = useAction()
  const { fieldErrors } = action
  const revising = b.status === 'QUOTED'
  const [applyVat, setApplyVat] = useState(b.vatEnabled)
  // Keyed by unit too, so a machine that is swapped in starts from its own figures.
  const [typed, setTyped] = useState<Record<string, Typed>>({})
  const [note, setNote] = useState('')
  const [today] = useState(() => isoDay(new Date()))
  const lines = b.items.map((item) => {
    const key = `${item.id}:${item.fleetItem.id}`
    const { transport = commas(item.mobilizationFee ?? item.fleetItem.estimatedMobilizationKes), rate, startDate, months: length } = typed[key] ?? {}
    const type = (change: Typed) => setTyped((t) => ({ ...t, [key]: { ...t[key], ...change } }))
    const isDays = item.leaseUnit === 'DAYS'
    const baseDaily = item.dailyRateSnapshot ?? item.fleetItem.dailyRateKes ?? 0
    const duration = length ?? (item.duration ?? item.durationMonths)
    const monthlyRate = isDays ? item.monthlyRateSnapshot : (rate === undefined ? item.monthlyRateSnapshot : parseNumber(rate))
    const dailyRate = isDays ? (rate === undefined ? baseDaily : parseNumber(rate)) : null
    const hire = previewLineHire({ leaseUnit: item.leaseUnit, monthlyRate, dailyRate, duration })
    return { item, isDays, baseDaily, transport, rate, type, startDate, length, duration, mobilizationFee: parseNumber(transport), monthlyRate, dailyRate, hire }
  })
  // A quote keeps the rules it was sent under. Sending it again takes today's, so say what that changes.
  const { currentRules: rules } = b
  const changes = !revising ? [] : [
    b.vatRate !== null && b.vatRate !== rules.vatRate && `VAT becomes ${percent(rules.vatRate)} instead of ${percent(b.vatRate)}.`,
    b.deliveryBasis !== rules.deliveryBasis && `The delivery price is described as ${rules.deliveryTerm}.`,
    b.breakdownCreditDivisor !== rules.breakdownCreditDivisor && `A lost day is credited at 1/${rules.breakdownCreditDivisor} of the monthly rate instead of 1/${b.breakdownCreditDivisor}.`,
  ].filter(Boolean)
  const sums = previewQuote(
    lines.map((l) => ({
      leaseUnit: l.item.leaseUnit,
      monthlyRate: l.monthlyRate || 0,
      dailyRate: l.dailyRate || 0,
      duration: l.duration,
      mobilizationFee: l.mobilizationFee || 0,
    })),
    applyVat ? rules.vatRate : null,
  )
  const allDays = lines.every((l) => l.isDays)
  const allMonths = lines.every((l) => !l.isDays)

  return (
    <ActionForm
      title={b.changedSinceQuote ? 'The machines have changed. Send a new quote' : revising ? 'Revise the quote' : 'Prepare the quote'}
      submit={revising ? 'Send revised quote' : 'Send official quote'}
      busyLabel="Sending quote…"
      action={action}
      summary={kes(sums.total)}
      secondary={secondary}
      onSubmit={async () => {
        await staffSend(`bookings/${b.id}/quote`, 'POST', {
          items: lines.map((l) =>
            l.isDays
              ? { id: l.item.id, dailyRate: l.dailyRate, mobilizationFee: l.mobilizationFee, startDate: l.startDate, duration: l.length }
              : { id: l.item.id, monthlyRate: l.monthlyRate, mobilizationFee: l.mobilizationFee, startDate: l.startDate, durationMonths: l.length },
          ),
          applyVat,
          note,
        })
        await onDone()
      }}
    >
      {revising && <p className="text-[0.9375rem] text-muted">The client gets version {b.revisions.length + 1} and has to accept it.{b.revisions.some((r) => r.acceptedAt) && ' What they accepted before no longer counts.'}</p>}
      {changes.length > 0 && <Notice tone="warning">The rules have changed since this quote went out. If you send it again: {changes.join(' ')}</Notice>}
      <p aria-hidden="true" className="!mb-0 hidden justify-end gap-4 text-sm font-semibold sm:flex"><span className="w-36">Mobilization (KES)</span><span className="w-14" /></p>
      <ul>
        {lines.map(({ item, isDays, baseDaily, transport, rate, type, startDate, length, duration, hire }, i) => {
          const rateError = fieldErrors[`items.${i}.${isDays ? 'dailyRate' : 'monthlyRate'}`]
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
              rate={<>{rate === undefined ? (
                <p>
                  {isDays ? `${kes(baseDaily)}/day` : `${kes(item.monthlyRateSnapshot)}/month`}{' '}
                  <button type="button" onClick={() => type({ rate: commas(isDays ? baseDaily : item.monthlyRateSnapshot) })} className="link ml-1 font-semibold">Edit rate<span className="sr-only"> for {unit}</span></button>
                </p>
              ) : (
                <p className="mt-1 flex items-center gap-2">
                  {/* Focus moves here because the person has just asked for it. */}
                  <input {...amountProps} autoFocus aria-label={`${isDays ? 'Daily' : 'Monthly'} rate (KES) for ${unit}`} aria-invalid={Boolean(rateError)} value={rate} onChange={(e) => type({ rate: e.target.value })} className="field tabular field-sm w-32" /> {isDays ? '/day' : '/month'}
                  {rateError && <span className="font-medium text-red">{rateError}</span>}
                </p>
              )}
              {isDays && hire.monthlyCapApplied && (
                <p className="basis-full text-sm font-semibold text-emerald">
                  Monthly cap applies: capped at {kes(item.monthlyRateSnapshot)} (raw {days(duration)}: {kes(hire.rawHire)}).
                </p>
              )}
              {startDate === undefined ? (
                <p><button type="button" onClick={() => type({ startDate: item.startDate && isoDay(item.startDate) >= today ? isoDay(item.startDate) : '', months: duration })} className="link font-semibold">Edit dates<span className="sr-only"> for {unit}</span></button></p>
              ) : (
                <p className="mt-1 flex basis-full flex-wrap items-center gap-2">
                  from <input type="date" min={today} aria-label={`Start date for ${unit}`} aria-invalid={Boolean(fieldErrors[`items.${i}.startDate`])} value={startDate} onChange={(e) => type({ startDate: e.target.value })} className="field field-sm w-36 px-2" />
                  for{' '}
                  {isDays ? (
                    <select aria-label={`Length of hire for ${unit}`} value={length} onChange={(e) => type({ months: Number(e.target.value) })} className="field field-sm w-28 px-2">
                      {Array.from({ length: Math.max(rules.maxHireDays, duration) - rules.minHireDays + 1 }, (_, n) => rules.minHireDays + n).map((n) => (
                        <option key={n} value={n}>{days(n)}</option>
                      ))}
                    </select>
                  ) : (
                    <select aria-label={`Length of hire for ${unit}`} value={length} onChange={(e) => type({ months: Number(e.target.value) })} className="field field-sm w-28 px-2">
                      {Array.from({ length: Math.max(rules.maxHireMonths, duration) - rules.minHireMonths + 1 }, (_, n) => rules.minHireMonths + n).map((n) => (
                        <option key={n} value={n}>{months(n)}</option>
                      ))}
                    </select>
                  )}
                  {[`items.${i}.startDate`, `items.${i}.durationMonths`, `items.${i}.duration`].map((key) => fieldErrors[key] && <span key={key} className="font-medium text-red">{fieldErrors[key]}</span>)}
                </p>
              )}</>}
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
        <label className="flex items-center gap-3 font-medium"><input type="checkbox" checked={applyVat} onChange={(e) => setApplyVat(e.target.checked)} className="size-5 accent-ink" />Add {percent(rules.vatRate)} VAT</label>
        <dl className="tabular flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {([['Rental', sums.rental], [capitalise(rules.deliveryTerm), sums.transport], ...(applyVat ? [['VAT', sums.vat]] : []), ['Total', sums.total]] as [string, number][]).map(([label, value]) => (
            <div key={label}><dt className="text-muted">{label}</dt><dd className={label === 'Total' ? 'font-bold' : 'font-semibold'}>{kes(value)}</dd></div>
          ))}
        </dl>
      </div>
      <p className="tabular text-sm text-muted">
        The client pays {kes(sums.upfront)} before delivery:{' '}
        {allDays
          ? `100% upfront (full hire${b.items.length > 1 ? ` and ${rules.deliveryTerm} for every machine` : ` plus ${rules.deliveryTerm}`})`
          : allMonths
            ? `the first month${b.items.length > 1 ? ` and ${rules.deliveryTerm} for every machine` : ` plus ${rules.deliveryTerm}`}`
            : `upfront hire and ${rules.deliveryTerm} for every machine`}
        .{rules.deliveryBasis === 'ONE_WAY' && ' Quote return collection separately.'}
      </p>
      {revising
        ? <Field label="Why it changed" hint="The client reads this above the new price. What changed is listed for them by itself." error={fieldErrors.note}><textarea rows={2} maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        : <OptionalNote label="Note to the client" add="Add a note to the client" value={note} onChange={setNote} error={fieldErrors.note} />}
    </ActionForm>
  )
}

interface AnswerProps extends PrimaryProps, RowsProps {
  onRevise: () => void
  onApproved?: (warnings: string[]) => void
}

/** The quote is out. The client answers on their own page, or staff write down what they said. */
export function AnswerForm(props: AnswerProps) {
  const { booking: b, now, onOpen, onDone, onRevise, secondary } = props
  const action = useAction()
  const { fieldErrors } = action
  const [recording, setRecording] = useState(false)
  const [via, setVia] = useState('PHONE')
  const [clientType, setClientType] = useState<ClientType>(b.clientType ?? 'KENYAN')
  const [kraPin, setKraPin] = useState(b.kraPin ?? '')
  const [taxReference, setTaxReference] = useState(b.taxReference ?? '')
  const [note, setNote] = useState('')
  const revision = b.revisions.length
  const rows = <ul className="!mb-2">{b.items.map((item) => <MachineRow key={item.id} booking={b} item={item} now={now} onOpen={onOpen} onDone={onDone} />)}</ul>
  const revise = <button type="button" onClick={onRevise} className="link font-semibold whitespace-nowrap">Revise the quote</button>

  if (b.quoteAccepted) return <ApproveForm {...props} />
  if (!recording) {
    return (
      <div className="space-y-4">
        <h3 className="title text-lg">Waiting for the client to accept</h3>
        {rows}
        <p className="border-t border-line pt-3 text-[0.9375rem]">They can accept version {revision} with the link in their email. You can approve once they have. {revise}</p>
        <DialogFooter>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">{secondary}<button type="button" onClick={() => setRecording(true)} className="btn btn-primary ml-auto">Accepted by phone or LPO</button></div>
        </DialogFooter>
      </div>
    )
  }
  const exemptBlocked = clientType === 'TAX_EXEMPT' && b.vatRate !== null
  return (
    <ActionForm title="Record the client’s acceptance" submit="Record acceptance" busyLabel="Recording…" action={action} disabled={exemptBlocked} secondary={<button type="button" onClick={() => setRecording(false)} className="link text-[0.9375rem] font-semibold text-muted">Not yet</button>} onSubmit={async () => {
      await staffSend(`bookings/${b.id}/acceptance`, 'POST', { revision, via, clientType, kraPin: clientType === 'KENYAN' ? kraPin : '', taxReference: clientType === 'KENYAN' ? '' : taxReference, note })
      await onDone()
    }}>
      <p className="text-[0.9375rem] text-muted">They accepted version {revision}, a total of <strong className="tabular text-ink">{kes(b.totalQuoteAmount ?? 0)}</strong>.</p>
      <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
        <Field label="How they accepted" error={fieldErrors.via}><select value={via} onChange={(e) => setVia(e.target.value)}><option value="PHONE">By phone</option><option value="LPO">With an LPO</option></select></Field>
        <Field label={via === 'LPO' ? 'LPO number, and who sent it' : 'Who you spoke to'} hint="Only staff see this." error={fieldErrors.note}><input autoComplete="off" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <Field label="Client type" error={fieldErrors.clientType}><select value={clientType} onChange={(e) => setClientType(e.target.value as ClientType)}>{Object.entries(CLIENT_TYPES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></Field>
        {clientType === 'KENYAN'
          ? <Field label="KRA PIN" hint="For the invoice." error={fieldErrors.kraPin}><input autoComplete="off" maxLength={14} className="uppercase" placeholder="P051234567X" value={kraPin} onChange={(e) => setKraPin(e.target.value)} /></Field>
          : <Field label={clientType === 'FOREIGN' ? 'Tax or company number' : 'Exemption certificate'} hint="If they gave one." error={fieldErrors.taxReference}><input autoComplete="off" maxLength={60} value={taxReference} onChange={(e) => setTaxReference(e.target.value)} /></Field>}
      </div>
      {exemptBlocked && <Notice tone="warning">This quote includes VAT. Check the exemption, then send a quote without VAT for them to accept. {revise}</Notice>}
    </ActionForm>
  )
}

const VIA = { ONLINE: 'online', PHONE: 'by phone', LPO: 'with an LPO' }
/** "Accepted by phone on 3 Oct 2026, 10:15, recorded by Amina: Spoke to Mr Otieno". For staff only. */
export function acceptanceText({ acceptedAt, acceptedVia, acceptedBy, acceptanceNote, acceptanceEndedAt }: StaffRevision) {
  if (!acceptedAt || !acceptedVia) return null
  return `Accepted ${VIA[acceptedVia]} on ${dateTime(acceptedAt)}${acceptedBy ? `, recorded by ${acceptedBy.name}` : ''}${acceptanceNote ? `: ${acceptanceNote}` : ''}.${acceptanceEndedAt ? ` No longer counts since ${dateTime(acceptanceEndedAt)}, when the quote changed.` : ''}`
}

function ApproveForm({ booking: b, now, onOpen, onDone, onRevise, onApproved, secondary }: AnswerProps) {
  const action = useAction()
  const one = b.items.length === 1
  const blocked = b.items.some((i) => i.lockedBy || i.fleetItem.isBlacklisted)
  const paperWarnings = b.items.flatMap((i) => {
    const start = i.startDate && new Date(i.startDate).getTime() > now ? new Date(i.startDate) : new Date(now)
    const end = new Date(start)
    if (i.leaseUnit === 'DAYS') end.setDate(end.getDate() + Math.max(0, (i.duration ?? 1) - 1))
    else end.setMonth(end.getMonth() + (i.duration ?? i.durationMonths))
    return ([['Insurance', i.fleetItem.insuranceExpiry], ['NTSA inspection', i.fleetItem.inspectionExpiry]] as const).flatMap(([label, expiry]) => {
      if (!expiry) return []
      const expiryDay = isoDay(expiry)
      const today = isoDay(new Date(now))
      if (expiryDay < today) return [`${i.fleetItem.name} (${i.fleetItem.registrationOrAssetCode}): ${label} expired on ${date(expiry)}. Renew before handover.`]
      if (expiryDay <= isoDay(end)) return [`${i.fleetItem.name} (${i.fleetItem.registrationOrAssetCode}): ${label} expires on ${date(expiry)}, before this lease ends.`]
      return []
    })
  })
  return (
    <ActionForm title="The client has accepted. Ready to approve" submit={one ? 'Approve and lock asset' : `Approve and lock ${b.items.length} assets`} busyLabel="Locking…" action={action} disabled={blocked} secondary={secondary} onSubmit={async () => {
      const res = await staffSend<ApprovalResult>(`bookings/${b.id}/approve`, 'POST', {})
      onApproved?.(res.warnings ?? [])
      await onDone()
    }}>
      <p className="text-[0.9375rem] font-medium text-emerald [overflow-wrap:anywhere]">{acceptanceText(b.revisions.at(-1)!)}</p>
      {paperWarnings.length > 0 && (
        <Notice tone="warning">
          <p className="font-semibold">Paperwork warning — lapsed papers will block handover:</p>
          <ul className="mt-1 list-disc pl-5">{paperWarnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </Notice>
      )}
      <ul className="!mb-2">{b.items.map((item) => <MachineRow key={item.id} booking={b} item={item} now={now} onOpen={onOpen} onDone={onDone} />)}</ul>
      <p className="tabular border-t border-line pt-3 text-[0.9375rem]">
        {blocked ? <span className="font-semibold text-red">{one ? 'This machine' : 'A machine'} is not free, so nothing can be approved yet.</span> : <>Approving reserves {one ? 'the machine' : `all ${b.items.length}`} and asks the client for <strong>{kes(b.upfrontDue)}</strong>.</>}{' '}
        <button type="button" onClick={onRevise} className="link font-semibold whitespace-nowrap">Revise the quote</button>
      </p>
    </ActionForm>
  )
}

/** What to expect next: the rest of the upfront amount, or the months now due. */
function nextAmount(b: BookingDetail) {
  const paid = b.netPaid
  if (b.status === 'APPROVED') return Math.max(0, b.upfrontDue - paid)
  return b.nextPayment?.amountKes ?? Math.max(0, (b.totalQuoteAmount ?? 0) - paid)
}

export function PaymentForm({ booking: b, onDone, secondary }: PrimaryProps) {
  const { role } = useSession()
  const action = useAction()
  const { fieldErrors } = action
  const upfront = b.status === 'APPROVED'
  const outstanding = nextAmount(b)
  const [today] = useState(() => isoDay(new Date()))
  const [method, setMethod] = useState('BANK_EFT_RTGS')
  const [reference, setReference] = useState('')
  const [amount, setAmount] = useState(outstanding ? commas(outstanding) : '')
  const [paidAt, setPaidAt] = useState('')

  if (role === 'OPERATIONS') {
    return (
      <>
        <p className="text-muted">{upfront ? `Waiting for ${kes(outstanding)}. ` : ''}Finance or an administrator records payments.</p>
        {secondary && <DialogFooter>{secondary}</DialogFooter>}
      </>
    )
  }
  return (
    <ActionForm title={upfront ? 'Verify the upfront payment' : b.status === 'COMPLETED' ? 'Record settling payment' : 'Record a later payment'} submit="Verify payment" busyLabel="Verifying…" action={action} inline={!upfront} secondary={secondary} onSubmit={async () => {
      await staffSend(`bookings/${b.id}/payments`, 'POST', { method, reference, amountKes: parseNumber(amount), ...(paidAt ? { paidAt } : {}) })
      await onDone()
    }}>
      <p className="text-[0.9375rem] text-muted">{upfront ? <>Still needed before dispatch: <strong className="tabular text-ink">{kes(outstanding)}</strong>. Part payments can go in one at a time.</> : 'It pays off the oldest month due first, across all machines on this booking.'} Check the company statement first.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Method" error={fieldErrors.method}>
          <select value={method} onChange={(e) => setMethod(e.target.value)}><option value="BANK_EFT_RTGS">Bank EFT / RTGS</option><option value="MPESA_PAYBILL">M-Pesa Paybill</option></select>
        </Field>
        <Field label="Receipt code" error={fieldErrors.reference}><input autoComplete="off" className="uppercase" placeholder={method === 'MPESA_PAYBILL' ? 'SGH8K92LMN' : 'Bank reference'} value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        <Field label="Amount (KES)" error={fieldErrors.amountKes}><input {...amountProps} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Date paid" hint="Leave blank for today." error={fieldErrors.paidAt}><input type="date" max={today} value={paidAt} onChange={(e) => setPaidAt(e.target.value)} /></Field>
      </div>
    </ActionForm>
  )
}

export function RefundForm({ booking: b, onDone }: FormProps) {
  const { role } = useSession()
  const action = useAction()
  const { fieldErrors } = action
  const [today] = useState(() => isoDay(new Date()))
  const [method, setMethod] = useState('BANK_EFT_RTGS')
  const [reference, setReference] = useState('')
  const [amount, setAmount] = useState('')
  const [refundedAt, setRefundedAt] = useState('')
  const [reason, setReason] = useState('')
  const [etimsCreditNoteRef, setEtimsCreditNoteRef] = useState('')

  if (role === 'OPERATIONS') return null
  return (
    <ActionForm title="Record a refund" submit="Record refund" busyLabel="Recording…" action={action} inline onSubmit={async () => {
      await staffSend(`bookings/${b.id}/refunds`, 'POST', {
        method,
        reference,
        amountKes: parseNumber(amount),
        ...(refundedAt ? { refundedAt } : {}),
        reason,
        ...(etimsCreditNoteRef.trim() ? { etimsCreditNoteRef: etimsCreditNoteRef.trim() } : {}),
      })
      await onDone()
    }}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Method" error={fieldErrors.method}>
          <select value={method} onChange={(e) => setMethod(e.target.value)}><option value="BANK_EFT_RTGS">Bank EFT / RTGS</option><option value="MPESA_PAYBILL">M-Pesa Paybill</option></select>
        </Field>
        <Field label="Reference" error={fieldErrors.reference}><input autoComplete="off" className="uppercase" placeholder={method === 'MPESA_PAYBILL' ? 'SGH8K92LMN' : 'Bank reference'} value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        <Field label="Amount (KES)" hint={`Up to ${kes(b.netPaid)}`} error={fieldErrors.amountKes}><input {...amountProps} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Refund date" hint="Leave blank for today." error={fieldErrors.refundedAt}><input type="date" max={today} value={refundedAt} onChange={(e) => setRefundedAt(e.target.value)} /></Field>
      </div>
      <Field label="Reason" error={fieldErrors.reason}><input maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Overpayment returned" /></Field>
      <Field label="eTIMS credit note ref" hint="Optional." error={fieldErrors.etimsCreditNoteRef}><input maxLength={80} autoComplete="off" value={etimsCreditNoteRef} onChange={(e) => setEtimsCreditNoteRef(e.target.value)} /></Field>
    </ActionForm>
  )
}

export function EtimsRefForm({ booking: b, onDone }: FormProps) {
  const { role } = useSession()
  const { busy, run, formError, fieldErrors } = useAction()
  const saved = b.etimsInvoiceRef ?? ''
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(saved)
  if (role === 'OPERATIONS') return null
  if (!editing) {
    if (!saved) return <button type="button" onClick={() => setEditing(true)} className="link text-[0.9375rem] font-semibold">+ Add eTIMS invoice ref</button>
    return (
      <p className="text-[0.9375rem]">
        <span className="text-muted">eTIMS invoice ref:</span> <span className="font-semibold [overflow-wrap:anywhere]">{saved}</span>{' '}
        <button type="button" onClick={() => setEditing(true)} className="link ml-1 font-semibold">Edit<span className="sr-only"> eTIMS invoice ref</span></button>
      </p>
    )
  }
  return (
    <form onSubmit={(e) => {
      e.preventDefault()
      void run(async () => {
        await staffSend(`bookings/${b.id}/etims`, 'PATCH', { etimsInvoiceRef: value.trim() || null })
        await onDone()
        setEditing(false)
      })
    }}>
      <Field label="eTIMS invoice ref" hint="Optional external reference from eTIMS." error={fieldErrors.etimsInvoiceRef}>
        <input maxLength={80} autoFocus autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} />
      </Field>
      {formError && <Notice tone="error" className="mt-3">{formError}</Notice>}
      <div className="mt-3 flex items-center gap-4">
        <button type="submit" disabled={busy || value.trim() === saved} className="btn btn-dark btn-sm">{busy ? 'Saving…' : 'Save ref'}</button>
        <button type="button" onClick={() => { setValue(saved); setEditing(false) }} className="link text-[0.9375rem] font-semibold">Discard</button>
      </div>
    </form>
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
function ConditionFields({ item, meterUnit = item.fleetItem.meterUnit, meterLabel = 'Meter', meterName, meterHint, atDelivery, value, onChange, errors }: {
  item: BookingItem; meterUnit?: MeterUnit; meterLabel?: string; meterName: 'startMeterReading' | 'endMeterReading'; meterHint?: string; atDelivery?: Condition | null; value: Record<string, string>; onChange: (name: string, value: string) => void; errors: Record<string, string>
}) {
  const props = (name: string) => ({ value: value[name] ?? '', onChange: (e: { target: { value: string } }) => onChange(name, e.target.value) })
  const was = (before?: string) => (before ? `Was ${before.toLowerCase()}` : undefined)
  const hydraulics = !['LIGHT_COMMERCIAL', 'MEDIUM_CARGO'].includes(item.fleetItem.category)
  return (
    <div className={`grid grid-cols-2 gap-x-4 gap-y-3 ${hydraulics ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
      <Field label={`${meterLabel} (${meterUnit === 'HOURS' ? 'hours' : 'km'})`} hint={meterHint} error={errors[meterName]}><input inputMode="decimal" autoComplete="off" className="tabular" {...props(meterName)} /></Field>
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
      <label className="flex items-start gap-3 font-medium"><input type="checkbox" checked={checklistSigned} onChange={(e) => setChecklistSigned(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-ink" /><span>The client signed the handover checklist on site <span className="block text-sm font-normal text-muted">This machine’s lease starts now and runs for {hireLength(item)}.</span></span></label>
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
  const lateDays = item.overdueDays ?? (item.endDate ? Math.max(0, daysBetween(item.endDate, new Date())) : 0)
  const divisor = b.breakdownCreditDivisor ?? b.currentRules.breakdownCreditDivisor
  const suggestedFee = item.suggestedHoldoverFeeKes ?? (lateDays > 0
    ? (item.leaseUnit === 'DAYS' && item.dailyRateSnapshot ? item.dailyRateSnapshot * lateDays : Math.round((item.monthlyRateSnapshot / divisor) * lateDays))
    : 0)
  const [holdoverAction, setHoldoverAction] = useState<'CHARGE' | 'WAIVE'>('CHARGE')
  const [holdoverFee, setHoldoverFee] = useState(suggestedFee > 0 ? commas(suggestedFee) : '')
  const [holdoverWaiveReason, setHoldoverWaiveReason] = useState('')
  const { fleetItem: unit } = item
  const last = b.items.every((i) => i.id === item.id || i.itemStatus === 'RETURNED')
  const balance = (b.totalQuoteAmount ?? 0) - b.netPaid
  const parsedFee = parseNumber(holdoverFee)
  const feeWithVat = parsedFee > 0 && b.vatRate !== null ? parsedFee + Math.round(parsedFee * b.vatRate) : parsedFee
  const option = (value: 'READY' | 'MAINTENANCE', text: string) => (
    <label className={`flex items-center gap-3 border-[1.5px] bg-white px-3 py-2.5 font-medium ${outcome === value ? 'border-ink' : 'border-line'}`}>
      <input type="radio" name="outcome" checked={outcome === value} onChange={() => setOutcome(value)} className="size-5 shrink-0 accent-ink" />{text}
    </label>
  )
  const holdoverOption = (value: 'CHARGE' | 'WAIVE', text: string) => (
    <label className={`flex items-center gap-3 border-[1.5px] bg-white px-3 py-2.5 font-medium ${holdoverAction === value ? 'border-ink' : 'border-line'}`}>
      <input type="radio" name="holdoverAction" checked={holdoverAction === value} onChange={() => setHoldoverAction(value)} className="size-5 shrink-0 accent-ink" />{text}
    </label>
  )
  return (
    <ActionForm title={`Take back the ${unit.name}`} submit={last ? 'Record return and close' : 'Record return'} busyLabel="Recording…" action={action} disabled={!outcome} secondary={secondary} onSubmit={async () => {
      await staffSend(`bookings/${b.id}/items/${item.id}/return`, 'POST', {
        ...values,
        hydraulics: values.hydraulics || undefined,
        endMeterReading: reading(values.endMeterReading),
        notes,
        outcome,
        blacklistReason,
        ...(lateDays > 0
          ? {
              holdoverAction,
              ...(holdoverAction === 'CHARGE'
                ? { holdoverFeeKes: parsedFee }
                : { holdoverWaiveReason: holdoverWaiveReason.trim() }),
            }
          : {}),
      })
      await onDone()
    }}>
      {last && balance > 0 && <Notice tone="warning"><span className="tabular">{kes(balance)}</span> of the quote has no recorded payment.</Notice>}
      {lateDays > 0 && (
        <div className="space-y-3 border-[1.5px] border-amber bg-white p-3.5">
          <p className="tabular text-[0.9375rem] font-semibold text-amber-text">
            {days(lateDays)} overdue · Suggested holdover fee: {kes(suggestedFee)}{b.vatEnabled ? ' (before VAT)' : ''}
          </p>
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="sr-only">Holdover fee decision</legend>
            {holdoverOption('CHARGE', 'Charge holdover fee')}
            {holdoverOption('WAIVE', 'Waive fee')}
          </fieldset>
          {fieldErrors.holdoverAction && <p className="text-sm font-medium text-red">{fieldErrors.holdoverAction}</p>}
          {holdoverAction === 'CHARGE' ? (
            <Field
              label={b.vatEnabled ? 'Holdover fee (KES, before VAT)' : 'Holdover fee (KES)'}
              hint={b.vatEnabled && parsedFee > 0 ? `Adds ${kes(feeWithVat)} total including ${percent(b.vatRate ?? 0)} VAT.` : 'Whole Kenyan Shillings.'}
              error={fieldErrors.holdoverFeeKes}
            >
              <input {...amountProps} value={holdoverFee} onChange={(e) => setHoldoverFee(e.target.value)} />
            </Field>
          ) : (
            <Field label="Reason for waiving fee" error={fieldErrors.holdoverWaiveReason}>
              <input value={holdoverWaiveReason} onChange={(e) => setHoldoverWaiveReason(e.target.value)} placeholder="Approved grace period for site access delay" />
            </Field>
          )}
        </div>
      )}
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

/** Adds whole months (for monthly leases) or whole days (for short-term leases) at the same rate. */
export function ExtendForm({ booking: b, item, onDone, secondary }: MachineFormProps) {
  const action = useAction()
  const [count, setCount] = useState(1)
  const isDays = item.leaseUnit === 'DAYS'
  const currentDuration = item.duration ?? item.durationMonths
  const maxAdd = isDays ? Math.max(0, b.currentRules.maxHireDays - currentDuration) : b.currentRules.maxHireMonths
  const beforeHire = previewLineHire({ leaseUnit: item.leaseUnit, monthlyRate: item.monthlyRateSnapshot, dailyRate: item.dailyRateSnapshot, duration: currentDuration })
  const afterHire = previewLineHire({ leaseUnit: item.leaseUnit, monthlyRate: item.monthlyRateSnapshot, dailyRate: item.dailyRateSnapshot, duration: currentDuration + count })
  const deltaNet = isDays ? Math.max(0, afterHire.hireSubtotal - beforeHire.hireSubtotal) : item.monthlyRateSnapshot * count
  const cost = deltaNet + Math.round(deltaNet * (b.vatRate ?? 0))

  if (isDays && maxAdd === 0) {
    return (
      <div className="space-y-3">
        <h3 className="title text-lg">Extend the {item.fleetItem.name}</h3>
        <Notice tone="warning">This short-term hire has already reached the maximum of {days(b.currentRules.maxHireDays)}.</Notice>
        {secondary}
      </div>
    )
  }

  return (
    <ActionForm title={`Extend the ${item.fleetItem.name}`} submit="Extend lease" busyLabel="Extending…" action={action} summary={`+ ${kes(cost)}`} secondary={secondary} onSubmit={async () => {
      await staffSend(
        `bookings/${b.id}/items/${item.id}/extend`,
        'POST',
        isDays ? { days: count, endDate: item.endDate } : { months: count, endDate: item.endDate },
      )
      await onDone()
    }}>
      <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
        <Field label="Add" error={isDays ? action.fieldErrors.days : action.fieldErrors.months} className="w-36">
          <select value={count} onChange={(e) => setCount(Number(e.target.value))}>
            {Array.from({ length: maxAdd }, (_, n) => (
              <option key={n} value={n + 1}>{isDays ? days(n + 1) : months(n + 1)}</option>
            ))}
          </select>
        </Field>
        <p className="tabular flex-[1_1_16rem] pb-1 text-[0.9375rem]">
          From {date(item.endDate)}, at {isDays ? `${kes(item.dailyRateSnapshot ?? 0)} a day` : `${kes(item.monthlyRateSnapshot)} a month`}{b.vatEnabled && ' plus VAT'}
          {isDays && afterHire.monthlyCapApplied && ' (monthly cap applies)'}. The new total is <strong>{kes((b.totalQuoteAmount ?? 0) + cost)}</strong>, and the client is told.
        </p>
      </div>
    </ActionForm>
  )
}

const OWED = [<option key="yes" value="yes">Yes, our fault</option>, <option key="no" value="no">No</option>]

export function BreakdownForm({ booking: b, item, onDone, secondary }: MachineFormProps) {
  const action = useAction()
  const { fieldErrors } = action
  const [today] = useState(() => isoDay(new Date()))
  const [reportedOn, setReportedOn] = useState(today)
  const [category, setCategory] = useState<BreakdownCategory>('MECHANICAL_HYDRAULIC')
  const [owed, setOwed] = useState('yes')
  const [notes, setNotes] = useState('')
  const [notifyClient, setNotifyClient] = useState(true)
  return (
    <ActionForm title={`Log a breakdown on the ${item.fleetItem.name}`} submit="Log breakdown" busyLabel="Logging…" action={action} secondary={secondary} onSubmit={async () => {
      await staffSend(`bookings/${b.id}/items/${item.id}/breakdown`, 'POST', { reportedOn, category, lessorFault: owed === 'yes', notes, notifyClient })
      await onDone()
    }}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
        <Field label="Reported on" error={fieldErrors.reportedOn}><input type="date" max={today} min={item.activatedAt ? isoDay(item.activatedAt) : undefined} value={reportedOn} onChange={(e) => setReportedOn(e.target.value)} /></Field>
        <Field label="Kind of problem" error={fieldErrors.category}>
          <select value={category} onChange={(e) => {
            const next = e.target.value as BreakdownCategory
            setCategory(next)
            setOwed(next === 'MECHANICAL_HYDRAULIC' || next === 'ELECTRICAL' ? 'yes' : 'no')
          }}>{Object.entries(BREAKDOWNS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select>
        </Field>
        <Field label="Make up lost days?" error={fieldErrors.lessorFault} className="col-span-2 sm:col-span-1"><select value={owed} onChange={(e) => setOwed(e.target.value)}>{OWED}</select></Field>
      </div>
      <Field label="What is wrong?" hint="Only staff see this." error={fieldErrors.notes}><input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Boom ram leaking" /></Field>
      <label className="flex items-center gap-3 font-medium"><input type="checkbox" checked={notifyClient} onChange={(e) => setNotifyClient(e.target.checked)} className="size-5 shrink-0 accent-ink" />Tell the client we are working on it</label>
    </ActionForm>
  )
}

/** Repaired on site, or another machine takes over. Either way it says what the client gets before anything is saved. */
export function ResolveForm({ booking: b, item, onDone, secondary }: MachineFormProps) {
  const open = item.breakdowns.find((log) => !log.resolvedAt)!
  const action = useAction()
  const { fieldErrors } = action
  const { options, loadError } = useFreeMachines(b, item)
  const [today] = useState(() => isoDay(new Date()))
  const [resolvedOn, setResolvedOn] = useState(today)
  const [owed, setOwed] = useState(open.lessorFault ? 'yes' : 'no')
  const [compensation, setCompensation] = useState('EXTEND_END_DATE')
  const [etimsCreditNoteRef, setEtimsCreditNoteRef] = useState('')
  const [replacing, setReplacing] = useState(false)
  const [unitId, setUnitId] = useState('')
  const [values, setValues] = useState<Record<string, string>>({})
  const [checklistSigned, setChecklistSigned] = useState(false)
  const unit = options?.find((u) => u.id === unitId)
  const set = (name: string, value: string) => setValues((v) => ({ ...v, [name]: value }))

  const lost = Math.max(1, resolvedOn ? daysBetween(open.reportedAt, resolvedOn) : 1)
  const credited = item.breakdowns.reduce((sum, log) => sum + log.creditKes, 0)
  const hireSubtotal = item.hireSubtotal ?? previewLineHire({
    leaseUnit: item.leaseUnit,
    monthlyRate: item.monthlyRateSnapshot,
    dailyRate: item.dailyRateSnapshot,
    duration: item.duration ?? item.durationMonths,
  }).hireSubtotal
  const rawCredit = item.leaseUnit === 'DAYS' && item.dailyRateSnapshot
    ? item.dailyRateSnapshot * lost
    : Math.round((item.monthlyRateSnapshot / b.breakdownCreditDivisor!) * lost)
  const credit = Math.min(rawCredit, Math.max(0, hireSubtotal - credited))
  const choice = (on: boolean, pick: () => void, text: string) => <button type="button" aria-pressed={on} onClick={pick} className="btn btn-plain btn-sm aria-pressed:border-ink">{text}</button>

  return (
    <ActionForm title={`Close the breakdown on the ${item.fleetItem.name}`} submit={replacing ? 'Hand over replacement' : 'Close breakdown'} busyLabel="Saving…" action={action} disabled={replacing && (!unitId || !checklistSigned)} secondary={secondary} onSubmit={async () => {
      const { endMeterReading, startMeterReading, transportKes, hydraulics, ...condition } = values
      await staffSend(`bookings/${b.id}/items/${item.id}/breakdown/${replacing ? 'replace' : 'resolve'}`, 'POST', {
        resolvedOn, lessorFault: owed === 'yes', compensation,
        ...(owed === 'yes' && compensation === 'INVOICE_CREDIT' && etimsCreditNoteRef.trim() ? { etimsCreditNoteRef: etimsCreditNoteRef.trim() } : {}),
        ...(replacing ? { ...condition, hydraulics: hydraulics || undefined, fleetItemId: unitId, endMeterReading: reading(endMeterReading), startMeterReading: reading(startMeterReading), transportKes: owed === 'no' && transportKes ? parseNumber(transportKes) : 0, checklistSigned } : {}),
      })
      await onDone()
    }}>
      <div role="group" aria-label="How was it solved?" className="flex flex-wrap gap-2">{choice(!replacing, () => setReplacing(false), 'Repaired')}{choice(replacing, () => setReplacing(true), 'Replaced with another machine')}</div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-[9.5rem_1fr_1.3fr]">
        <Field label="Working again on" error={fieldErrors.resolvedOn}><input type="date" min={isoDay(open.reportedAt)} max={today} value={resolvedOn} onChange={(e) => setResolvedOn(e.target.value)} /></Field>
        <Field label="Make up lost days?" error={fieldErrors.lessorFault}><select value={owed} onChange={(e) => setOwed(e.target.value)}>{OWED}</select></Field>
        {owed === 'yes' && <Field label="How?" className="col-span-2 sm:col-span-1"><select className="pr-5" value={compensation} onChange={(e) => setCompensation(e.target.value)}><option value="EXTEND_END_DATE">Add days to the lease</option><option value="INVOICE_CREDIT">Credit the bill</option></select></Field>}
      </div>
      {owed === 'yes' && compensation === 'INVOICE_CREDIT' && (
        <Field label="eTIMS credit note ref" hint="Optional." error={fieldErrors.etimsCreditNoteRef} className="sm:w-72">
          <input maxLength={80} autoComplete="off" value={etimsCreditNoteRef} onChange={(e) => setEtimsCreditNoteRef(e.target.value)} />
        </Field>
      )}
      {replacing && (
        <div className="space-y-3 border-t border-line pt-4">
          {loadError && <Notice tone="error">{loadError}</Notice>}
          {options?.length === 0 ? <p>No other machine of this type is free right now.</p> : (
            <>
              <div className="grid gap-x-4 gap-y-3 sm:grid-cols-[1fr_11rem]">
                <Field label="Replacement" error={fieldErrors.fleetItemId}><select value={unitId} onChange={(e) => setUnitId(e.target.value)}><option value="">{options ? 'Choose a free machine…' : 'Looking for free machines…'}</option>{options?.map((u) => <option key={u.id} value={u.id}>{u.name}, {u.registrationOrAssetCode}</option>)}</select></Field>
                <Field label={`${item.fleetItem.registrationOrAssetCode} meter (${item.fleetItem.meterUnit === 'HOURS' ? 'hours' : 'km'})`} hint={item.startMeterReading === null ? undefined : `Was ${meter(item.startMeterReading, item.fleetItem.meterUnit)}`} error={fieldErrors.endMeterReading}><input inputMode="decimal" autoComplete="off" className="tabular" value={values.endMeterReading ?? ''} onChange={(e) => set('endMeterReading', e.target.value)} /></Field>
              </div>
              {unit && <ConditionFields item={item} meterUnit={unit.meterUnit} meterLabel="New meter" meterName="startMeterReading" meterHint={unit.currentMeterReading === null ? undefined : `Last ${meter(unit.currentMeterReading, unit.meterUnit)}`} value={values} onChange={set} errors={fieldErrors} />}
              {unit && owed === 'no' && <Field label="Transport to charge the client (KES)" hint="Leave empty for none." error={fieldErrors.transportKes} className="sm:w-72"><input {...amountProps} value={values.transportKes ?? ''} onChange={(e) => set('transportKes', e.target.value)} /></Field>}
              {unit && <label className="flex items-start gap-3 font-medium"><input type="checkbox" checked={checklistSigned} onChange={(e) => setChecklistSigned(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-ink" /><span>The client signed for the replacement on site</span></label>}
            </>
          )}
        </div>
      )}
      <p className="tabular border-t border-line pt-3 text-[0.9375rem]">
        {owed === 'no' ? 'The lease dates stay the same, and nothing is credited.' : <><strong>{days(lost)} lost.</strong> {compensation === 'EXTEND_END_DATE' ? `The lease runs ${days(lost)} longer, free.` : `${kes(credit)} comes off the bill${b.vatEnabled ? ', before VAT' : ''}.`}</>}
        {replacing && ` ${item.fleetItem.registrationOrAssetCode} goes to maintenance.`} The client is told.
      </p>
    </ActionForm>
  )
}

/** Late machines first, then breakdowns, then deliveries still to make, then whichever lease ends soonest. */
function nextMachine(items: BookingItem[]): BookingItem | undefined {
  const time = (i: BookingItem) => new Date((i.itemStatus === 'ON_SITE' ? i.endDate : i.startDate) ?? 0).getTime()
  const soonest = (list: BookingItem[]) => [...list].sort((a, b) => time(a) - time(b))[0]
  return soonest(items.filter((i) => i.overdue)) ?? soonest(items.filter(isBroken)) ?? soonest(items.filter((i) => i.itemStatus === 'RESERVED')) ?? soonest(items.filter((i) => i.itemStatus === 'ON_SITE'))
}
const isBroken = (item: BookingItem) => item.breakdowns.some((log) => !log.resolvedAt)

const ON_SITE_FORMS = { extend: ExtendForm, breakdown: BreakdownForm, resolve: ResolveForm, return: ReturnForm }
type OnSiteAction = keyof typeof ON_SITE_FORMS

/**
 * What can happen to a machine at work. Nothing is open while all is well. A breakdown opens the form
 * that closes it, and a late machine opens the form that takes it back.
 */
function OnSiteActions(props: MachineFormProps) {
  const { item } = props
  const broken = isBroken(item)
  const [action, setAction] = useState<OnSiteAction | null>(broken ? 'resolve' : item.overdue ? 'return' : null)
  // A broken machine is settled before it is taken back.
  const choices: [OnSiteAction, string][] = broken ? [['resolve', 'Close breakdown'], ['extend', 'Extend lease']] : [['extend', 'Extend lease'], ['breakdown', 'Log breakdown'], ['return', 'Record return']]
  const Form = action && ON_SITE_FORMS[action]
  return (
    <div className="space-y-4">
      <div role="group" aria-label={`Actions for the ${item.fleetItem.name}, ${item.fleetItem.registrationOrAssetCode}`} className="flex flex-wrap gap-2">
        {choices.map(([id, text]) => <button key={id} type="button" aria-pressed={action === id} onClick={() => setAction(action === id ? null : id)} className="btn btn-plain btn-sm aria-pressed:border-ink aria-pressed:bg-white">{text}</button>)}
      </div>
      {Form && <Form key={action} {...props} />}
    </div>
  )
}

/** After payment each machine is delivered and returned on its own. One is open at a time, and the footer acts on that one. */
export function FieldWork({ booking: b, now, onOpen, onDone, secondary }: PrimaryProps & RowsProps) {
  const [chosen, setChosen] = useState<string | null>(null)
  const current = b.items.find((i) => i.id === chosen && (i.itemStatus === 'RESERVED' || i.itemStatus === 'ON_SITE')) ?? nextMachine(b.items)
  const several = b.items.length > 1
  // Opening one machine closes another, which can move its row. Keep the one just picked in sight.
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    if (chosen) list.current?.querySelector('[data-open]')?.closest('li')?.scrollIntoView({ block: 'nearest' })
  }, [chosen])
  return (
    <ul ref={list}>
      {b.items.map((item) => {
        const todo = item.itemStatus === 'RESERVED' ? 'Hand over' : item.itemStatus === 'ON_SITE' ? 'Manage' : null
        const open = item === current
        return (
          <MachineRow key={item.id} booking={b} item={item} now={now} onOpen={onOpen} onDone={onDone} selected={several && open} control={
            todo && several && <button type="button" aria-pressed={open} onClick={() => setChosen(item.id)} className="btn btn-plain btn-sm flex-none aria-pressed:border-ink">{todo}<span className="sr-only"> {item.fleetItem.registrationOrAssetCode}</span></button>
          }>
            {open && (
              // Starts afresh when the machine, or what happened to it, changes.
              <div data-open key={`${item.id}-${item.itemStatus}-${item.endDate}-${item.breakdowns.filter((log) => log.resolvedAt).length}/${item.breakdowns.length}`} className="pt-3 pb-1">
                {item.itemStatus === 'RESERVED' ? <HandoverForm booking={b} item={item} onDone={onDone} secondary={secondary} /> : <OnSiteActions booking={b} item={item} onDone={onDone} secondary={secondary} />}
              </div>
            )}
          </MachineRow>
        )
      })}
    </ul>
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
        {b.netPaid > 0 ? <>The client has paid {kes(b.netPaid)}, so agree a refund with finance. </> : null}
        This cannot be undone.
      </p>
      <Field label="Reason" hint="The client sees this in their email and on their booking page." error={fieldErrors.reason}><input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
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
