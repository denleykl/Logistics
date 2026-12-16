'use client'

import { useState } from 'react'
import { timeAgo } from '@/lib/utils'
import type { Booking, BookingStatus, Driver } from '@/lib/staff-types'

interface Props {
  booking: Booking
  drivers: Driver[]
  onStatus: (id: string, status: BookingStatus | 'RESUME') => Promise<void>
  onQuote: (id: string, monthlyRate: number, mobilizationFee: number) => Promise<void>
  onPayment: (referenceCode: string, transactionCode: string, amount: number, provider: string) => Promise<void>
  onStart: (id: string, driverId?: string) => Promise<void>
}

const input = 'w-full px-2 py-1.5 text-sm bg-white border border-[var(--color-dash-border)] rounded-md outline-none focus:border-[var(--color-dash-accent)]'
const button = 'px-3 py-1.5 text-xs font-semibold rounded-md border border-[var(--color-dash-border)] hover:bg-[var(--color-dash-bg)] disabled:opacity-50'
const formatMoney = (value: number | string | null) => value == null ? '—' : `KES ${Number(value).toLocaleString('en-KE')}`

export default function BookingCard({ booking: b, drivers, onStatus, onQuote, onPayment, onStart }: Props) {
  const [open, setOpen] = useState(false)
  const [monthlyRate, setMonthlyRate] = useState(String(b.finalMonthlyRate ?? b.baseMonthlyRate))
  const [mobilizationFee, setMobilizationFee] = useState(String(b.mobilizationFee ?? 0))
  const [transactionCode, setTransactionCode] = useState('')
  const [paymentAmount, setPaymentAmount] = useState(String(b.finalQuotedAmount ?? ''))
  const [provider, setProvider] = useState('MPESA')
  const [driverId, setDriverId] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const eligibleDrivers = drivers.filter((driver) => driver.status === 'AVAILABLE' &&
    (!b.vehicle?.requiredLicenseClass || driver.licenseClass === b.vehicle.requiredLicenseClass))

  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setErr(null)
    try {
      await fn()
      setOpen(false)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  const statusAction = (status: BookingStatus | 'RESUME', label: string) => (
    <button disabled={busy} onClick={() => run(() => onStatus(b.id, status))} className={button}>{label}</button>
  )

  return (
    <article className="bg-white border border-[var(--color-dash-border)] rounded-lg p-3 text-sm space-y-2 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold truncate">{b.companyName || b.customerName}</p>
          <p className="text-[10px] text-[var(--color-dash-muted)]">{b.referenceCode}</p>
        </div>
        <span className="text-xs text-[var(--color-dash-muted)] whitespace-nowrap">{timeAgo(b.createdAt)}</span>
      </div>
      <p className="text-xs font-medium">{b.vehicle?.type ?? b.cargoType ?? 'Equipment'} · {b.leaseMonths} month(s) · {b.isWetLease ? 'Wet lease' : 'Dry lease'}</p>
      {(b.origin || b.destination) && <p className="text-xs">{b.origin ?? '?'} → {b.destination ?? '?'}</p>}
      <p className="text-xs text-[var(--color-dash-muted)] line-clamp-3">{b.workDescription}</p>
      <div className="text-xs flex flex-wrap gap-x-3 gap-y-1">
        <a href={`mailto:${b.customerEmail}`} className="underline underline-offset-2">{b.customerEmail}</a>
        {b.customerPhone && <a href={`tel:${b.customerPhone}`} className="underline underline-offset-2">{b.customerPhone}</a>}
      </div>
      {b.status !== 'PENDING_REVIEW' && <p className="text-xs">Quote: {formatMoney(b.finalQuotedAmount)} · Payment: {b.paymentStatus}</p>}
      {b.vehicle && <p className="text-xs">Machine: {b.vehicle.plate} · {b.vehicle.status}</p>}
      {b.driver && <p className="text-xs text-[var(--color-status-success)]">Driver: {b.driver.name} · {b.driver.phone}</p>}

      {open && b.status === 'PENDING_REVIEW' && (
        <div className="space-y-2 pt-2 border-t border-[var(--color-dash-border)]">
          <label className="block text-xs">Final monthly rate (KES)<input type="number" min="1" step="0.01" value={monthlyRate} onChange={(e) => setMonthlyRate(e.target.value)} className={input} /></label>
          <label className="block text-xs">Mobilization fee (KES)<input type="number" min="0" step="0.01" value={mobilizationFee} onChange={(e) => setMobilizationFee(e.target.value)} className={input} /></label>
          <p className="text-xs">Total: {formatMoney(Number(monthlyRate) * b.leaseMonths + Number(mobilizationFee))}</p>
          <button disabled={busy} onClick={() => run(() => onQuote(b.id, Number(monthlyRate), Number(mobilizationFee)))} className={`${button} bg-[var(--color-dash-accent)] text-white`}>{busy ? 'Sending…' : 'Send official quote'}</button>
        </div>
      )}
      {open && b.status === 'APPROVED' && (
        <div className="space-y-2 pt-2 border-t border-[var(--color-dash-border)]">
          <label className="block text-xs">Payment provider<select value={provider} onChange={(e) => setProvider(e.target.value)} className={input}><option value="MPESA">M-Pesa</option><option value="BANK_TRANSFER">Bank transfer</option><option value="CHEQUE">Cheque</option><option value="MANUAL">Other manual</option></select></label>
          <label className="block text-xs">Transaction / receipt code<input value={transactionCode} onChange={(e) => setTransactionCode(e.target.value)} className={input} /></label>
          <label className="block text-xs">Amount received (KES)<input type="number" min="0.01" step="0.01" value={paymentAmount} onChange={(e) => setPaymentAmount(e.target.value)} className={input} /></label>
          <button disabled={busy || !transactionCode.trim()} onClick={() => run(() => onPayment(b.referenceCode, transactionCode.trim(), Number(paymentAmount), provider))} className={button}>Record verified payment</button>
        </div>
      )}
      {open && b.status === 'PAID' && b.isWetLease && (
        <div className="space-y-2 pt-2 border-t border-[var(--color-dash-border)]">
          <label className="block text-xs">Available qualified driver<select value={driverId} onChange={(e) => setDriverId(e.target.value)} className={input}><option value="">Select driver…</option>{eligibleDrivers.map((d) => <option key={d.id} value={d.id}>{d.name} · {d.licenseClass}</option>)}</select></label>
          <button disabled={busy || !driverId} onClick={() => run(() => onStart(b.id, driverId))} className={`${button} bg-[var(--color-dash-accent)] text-white`}>Assign driver & start lease</button>
        </div>
      )}
      {open && b.status === 'PAID' && !b.isWetLease && <div className="pt-2"><button disabled={busy} onClick={() => run(() => onStart(b.id))} className={`${button} bg-[var(--color-dash-accent)] text-white`}>Start dry lease</button></div>}
      {open && <button onClick={() => setOpen(false)} className={button}>Close</button>}
      {!open && <div className="flex flex-wrap gap-2 pt-1">
        {b.status === 'PENDING_REVIEW' && <button onClick={() => setOpen(true)} className={`${button} bg-[var(--color-dash-accent)] text-white`}>Review & send quote</button>}
        {b.status === 'QUOTED' && statusAction('APPROVED', 'Approve & lock machine')}
        {b.status === 'APPROVED' && <button onClick={() => setOpen(true)} className={button}>Record payment</button>}
        {b.status === 'PAID' && <button onClick={() => setOpen(true)} className={button}>{b.isWetLease ? 'Assign & start' : 'Start dry lease'}</button>}
        {b.status === 'ACTIVE' && statusAction('COMPLETED', 'Complete & release machine')}
        {b.status === 'ON_HOLD' && statusAction('RESUME', 'Resume')}
        {!['COMPLETED', 'REJECTED', 'CANCELLED'].includes(b.status) && statusAction('ON_HOLD', 'Put on hold')}
        {!['COMPLETED', 'REJECTED', 'CANCELLED', 'ACTIVE'].includes(b.status) && statusAction(b.status === 'PENDING_REVIEW' ? 'REJECTED' : 'CANCELLED', b.status === 'PENDING_REVIEW' ? 'Reject request' : 'Cancel booking')}
      </div>}
      {err && <p role="alert" className="text-xs text-[var(--color-status-danger)]">{err}</p>}
    </article>
  )
}
