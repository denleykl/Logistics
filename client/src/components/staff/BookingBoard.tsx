'use client'

import { useCallback, useEffect, useState } from 'react'
import { staffFetch } from '@/lib/staff-api'
import { STATUSES, type Booking, type BookingStatus, type Driver } from '@/lib/staff-types'
import BookingCard from './BookingCard'

export default function BookingBoard() {
  const [bookings, setBookings] = useState<Booking[]>([])
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const [b, d] = await Promise.all([
        staffFetch<Booking[]>('bookings'),
        staffFetch<Driver[]>('drivers'),
      ])
      setBookings(b)
      setDrivers(d)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load bookings')
    } finally {
      setLoading(false)
    }
  }, [])

  // Initial load, then refresh every 30s so new quote requests show up without a manual reload.
  useEffect(() => {
    const initialLoad = setTimeout(() => { void load() }, 0)
    const timer = setInterval(load, 30000)
    return () => { clearTimeout(initialLoad); clearInterval(timer) }
  }, [load])

  async function changeStatus(id: string, status: BookingStatus | 'RESUME') {
    await staffFetch(`bookings/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) })
    await load()
  }

  async function sendQuote(id: string, finalMonthlyRate: number, mobilizationFee: number) {
    await staffFetch(`bookings/${id}/quote`, { method: 'PATCH', body: JSON.stringify({ finalMonthlyRate, mobilizationFee }) })
    await load()
  }

  async function recordPayment(referenceCode: string, transactionCode: string, amount: number, provider: string) {
    await staffFetch('payments/manual', { method: 'POST', body: JSON.stringify({ referenceCode, transactionCode, amount, provider }) })
    await load()
  }

  async function startLease(id: string, driverId?: string) {
    await staffFetch(`bookings/${id}/start`, { method: 'PATCH', body: JSON.stringify({ driverId }) })
    await load()
  }

  const pending = bookings.filter((b) => b.status === 'PENDING_REVIEW').length

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-semibold">Bookings</h1>
          {pending > 0 && (
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[var(--color-dash-accent)] text-white">
              {pending} pending {pending === 1 ? 'request' : 'requests'}
            </span>
          )}
        </div>
        <button onClick={load} className="text-sm font-medium px-3 py-1.5 rounded-md border border-[var(--color-dash-border)] bg-white hover:bg-[var(--color-dash-bg)]">
          Refresh
        </button>
      </div>

      {error && <p role="alert" className="mb-4 text-sm text-[var(--color-status-danger)]">{error}</p>}
      {loading && <p className="text-sm text-[var(--color-dash-muted)]">Loading…</p>}

      <div className="flex gap-4 overflow-x-auto pb-4">
        {STATUSES.map((col) => {
          const items = bookings.filter((b) => b.status === col.key)
          return (
            <section key={col.key} className="w-72 shrink-0">
              <h2
                className={`flex items-center justify-between text-xs font-semibold uppercase tracking-wide px-3 py-2 rounded-t-md border-t-2 bg-white ${
                  col.key === 'PENDING_REVIEW' ? 'border-[var(--color-dash-accent)]' : 'border-[var(--color-dash-border)]'
                }`}
              >
                <span>{col.label}</span>
                <span className="text-[var(--color-dash-muted)]">{items.length}</span>
              </h2>
              <div className="space-y-3 p-2 bg-slate-100/70 rounded-b-md min-h-24">
                {items.length === 0 && <p className="text-xs text-[var(--color-dash-muted)] px-1 py-2">Nothing here.</p>}
                {items.map((b) => (
                  <BookingCard key={b.id} booking={b} drivers={drivers} onStatus={changeStatus} onQuote={sendQuote} onPayment={recordPayment} onStart={startLease} />
                ))}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
