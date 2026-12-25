'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSite } from '@/components/site/SiteProvider'
import Dash from '@/components/ui/Dash'
import Notice from '@/components/ui/Notice'
import StatusPill, { Pill } from '@/components/ui/StatusPill'
import { addDaysIso, clientNames, days, isoDay, kes } from '@/lib/format'
import { staffSend } from '@/lib/request'
import type { FinanceReport } from '@/lib/types'
import CashFlowChart from './CashFlowChart'

type PresetId = 'month' | 'last30' | 'quarter' | 'ytd'

function monthBounds(todayIso: string) {
  const [y, m] = todayIso.split('-').map(Number)
  const pad = (n: number) => String(n).padStart(2, '0')
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(lastDay)}` }
}

function presetRange(id: PresetId, todayIso: string): { from: string; to: string } {
  const [y, m] = todayIso.split('-').map(Number)
  const pad = (n: number) => String(n).padStart(2, '0')
  if (id === 'month') return monthBounds(todayIso)
  if (id === 'last30') return { from: addDaysIso(todayIso, -29), to: todayIso }
  if (id === 'quarter') {
    const qStartMonth = Math.floor((m - 1) / 3) * 3 + 1
    const qEndMonth = qStartMonth + 2
    const qLastDay = new Date(Date.UTC(y, qEndMonth, 0)).getUTCDate()
    return { from: `${y}-${pad(qStartMonth)}-01`, to: `${y}-${pad(qEndMonth)}-${pad(qLastDay)}` }
  }
  return { from: `${y}-01-01`, to: todayIso }
}

function formatLocalPhone(phone: string) {
  return phone.startsWith('+254') ? `0${phone.slice(4, 7)} ${phone.slice(7, 10)} ${phone.slice(10)}` : phone
}

export default function Finance() {
  const router = useRouter()
  const { labels: { machineTypes } } = useSite()
  const todayIso = isoDay(new Date())
  const initial = monthBounds(todayIso)

  const [from, setFrom] = useState(initial.from)
  const [to, setTo] = useState(initial.to)
  const [activePreset, setActivePreset] = useState<PresetId | null>('month')
  const [report, setReport] = useState<FinanceReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [exporting, setExporting] = useState<'ledger' | 'balances' | null>(null)
  const latest = useRef(0)

  const load = useCallback(async (start: string, end: string, reqId: number) => {
    try {
      const data = await staffSend<FinanceReport>(`reports/finance?${new URLSearchParams({ from: start, to: end })}`)
      if (reqId !== latest.current) return
      setReport(data)
      setError('')
    } catch (e) {
      if (reqId === latest.current) setError((e as Error).message)
    } finally {
      if (reqId === latest.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    const reqId = ++latest.current
    if (!from || !to) {
      setLoading(false)
      setError('')
      return () => {
        latest.current += 1
      }
    }
    if (from > to) {
      setLoading(false)
      setError('Start date cannot be after end date.')
      return () => {
        latest.current += 1
      }
    }
    setLoading(true)
    setError('')
    const timer = setTimeout(() => void load(from, to, reqId), 0)
    return () => {
      latest.current += 1
      clearTimeout(timer)
    }
  }, [from, to, load])

  function applyPreset(id: PresetId) {
    const next = presetRange(id, isoDay(new Date()))
    setActivePreset(id)
    setFrom(next.from)
    setTo(next.to)
  }

  async function downloadCsv(type: 'ledger' | 'balances') {
    setExporting(type)
    setError('')
    try {
      const res = await fetch(`/staff-api/reports/finance/export.csv?${new URLSearchParams({ type, from, to })}`, { cache: 'no-store' })
      if (res.status === 401) {
        await fetch('/staff-api/session', { method: 'DELETE' }).catch(() => {})
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign(`${window.location.origin}/staff/login?next=${encodeURIComponent('/staff/finance')}`)
        return
      }
      if (!res.ok) {
        const body = await res.json().catch(() => null)
        throw new Error(body?.error ?? `Export failed (${res.status}).`)
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `logistics-${type}-${from}-to-${to}.csv`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setExporting(null)
    }
  }

  const PRESETS: { id: PresetId; label: string }[] = [
    { id: 'month', label: 'This Month' },
    { id: 'last30', label: 'Last 30 Days' },
    { id: 'quarter', label: 'Quarter' },
    { id: 'ytd', label: 'YTD' },
  ]

  const rangeMismatch = Boolean(report && (report.range.from !== from || report.range.to !== to))
  const invalidRange = !from || !to || from > to

  return (
    <div className="space-y-8">
      {/* 1. Header bar: date range, presets, and CSV exports */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="display text-3xl">Finance</h1>
          <p className="mt-1 text-muted">Collections, balances due, cash flow, fleet utilisation, and downtime.</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <button type="button" disabled={exporting !== null || invalidRange} onClick={() => void downloadCsv('ledger')} className="btn btn-plain btn-sm">
            {exporting === 'ledger' ? 'Exporting…' : 'Export Ledger CSV'}
          </button>
          <button type="button" disabled={exporting !== null || invalidRange} onClick={() => void downloadCsv('balances')} className="btn btn-dark btn-sm">
            {exporting === 'balances' ? 'Exporting…' : 'Export Balances CSV'}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
        <div role="group" aria-label="Date range presets" className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" aria-pressed={activePreset === p.id} onClick={() => applyPreset(p.id)} className="chip text-sm">
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm font-semibold text-muted">
            From
            <input
              type="date"
              value={from}
              onChange={(e) => {
                setActivePreset(null)
                setFrom(e.target.value)
              }}
              className="field field-sm mt-1 w-auto font-normal text-ink"
            />
          </label>
          <label className="text-sm font-semibold text-muted">
            To
            <input
              type="date"
              value={to}
              onChange={(e) => {
                setActivePreset(null)
                setTo(e.target.value)
              }}
              className="field field-sm mt-1 w-auto font-normal text-ink"
            />
          </label>
        </div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {loading && !report && <p role="status" className="py-10 text-muted">Loading finance report…</p>}
      {loading && report && (
        <p role="status" className="border border-line bg-paper px-4 py-2.5 text-sm text-muted">
          Updating report for <span className="tabular font-semibold text-ink">{from}</span> to <span className="tabular font-semibold text-ink">{to}</span>…{' '}
          Figures below still show <span className="tabular font-semibold text-ink">{report.range.from}</span> to <span className="tabular font-semibold text-ink">{report.range.to}</span>.
        </p>
      )}
      {!loading && report && rangeMismatch && (
        <Notice tone="warning">
          Showing figures from the previous range (<span className="tabular font-semibold">{report.range.from}</span> to <span className="tabular font-semibold">{report.range.to}</span>).
        </Notice>
      )}

      {report && (
        <div aria-busy={loading} className={loading ? 'space-y-8 opacity-60 transition-opacity' : 'space-y-8'}>
          {/* 2. KPI strip (5 plain figures) */}
          <section aria-label="Key figures" className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            <div className="border border-line bg-white p-4">
              <p className="text-xs font-semibold tracking-wide text-muted uppercase">Gross Collections</p>
              <p className="tabular mt-2 text-2xl font-bold text-ink">{kes(report.totals.grossCollectionsKes)}</p>
            </div>
            <div className="border border-line bg-white p-4">
              <p className="text-xs font-semibold tracking-wide text-muted uppercase">Refunds</p>
              <p className="tabular mt-2 text-2xl font-bold text-ink">{kes(report.totals.refundsKes)}</p>
            </div>
            <div className="border border-line bg-white p-4">
              <p className="text-xs font-semibold tracking-wide text-muted uppercase">Net Collections</p>
              <p className="tabular mt-2 text-2xl font-bold text-emerald">{kes(report.totals.netCollectionsKes)}</p>
            </div>
            <div className="border border-line bg-white p-4">
              <p className="text-xs font-semibold tracking-wide text-muted uppercase">Due Now (Chase)</p>
              <p className={`tabular mt-2 text-2xl font-bold ${report.totals.dueNowKes > 0 ? 'text-red' : 'text-ink'}`}>{kes(report.totals.dueNowKes)}</p>
            </div>
            <div className="border border-line bg-white p-4">
              <p className="text-xs font-semibold tracking-wide text-muted uppercase">Not Yet Due</p>
              <p className="tabular mt-2 text-2xl font-bold text-muted">{kes(report.totals.notYetDueKes)}</p>
            </div>
          </section>

          {/* 3. Unpaid Balances table (Priority #1) */}
          <section aria-labelledby="unpaid-balances-heading" className="space-y-3">
            <div>
              <h2 id="unpaid-balances-heading" className="title text-xl">Unpaid Balances</h2>
              <p className="text-sm text-muted">Ranked by amount due now, then days late. Click any row to open the booking.</p>
            </div>
            {report.unpaidBalances.length === 0 ? (
              <div className="border border-line bg-white px-6 py-10 text-center text-muted">No unpaid balances across active or approved bookings.</div>
            ) : (
              <div className="overflow-x-auto border border-line bg-white">
                <table className="data-table stack-table tabular">
                  <thead>
                    <tr>
                      <th>Client</th>
                      <th>Phone</th>
                      <th>Ref</th>
                      <th>Status</th>
                      <th className="text-right">Days Late</th>
                      <th className="text-right">Due Now</th>
                      <th className="text-right">Not Yet Due</th>
                      <th>eTIMS Ref</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.unpaidBalances.map((row) => {
                      const names = clientNames({ clientName: row.clientName, companyName: row.companyName })
                      const bookingHref = `/staff?booking=${row.bookingId}`
                      return (
                        <tr
                          key={row.bookingId}
                          onClick={(e) => {
                            if ((e.target as HTMLElement).closest('a, button')) return
                            router.push(bookingHref)
                          }}
                          className="cursor-pointer hover:bg-paper"
                        >
                          <td>
                            <span className="font-semibold">{names.main}</span>
                            {names.contact && <><br /><span className="text-sm text-muted">{names.contact}</span></>}
                          </td>
                          <td data-label="Phone" onClick={(e) => e.stopPropagation()}>
                            {row.clientPhone ? (
                              <a href={`tel:${row.clientPhone}`} className="link font-semibold whitespace-nowrap">
                                {formatLocalPhone(row.clientPhone)}
                              </a>
                            ) : (
                              <Dash label="No phone" />
                            )}
                          </td>
                          <td data-label="Ref" className="whitespace-nowrap">
                            <Link href={bookingHref} onClick={(e) => e.stopPropagation()} className="link font-bold">
                              {row.referenceCode}
                            </Link>
                          </td>
                          <td data-label="Status">
                            <StatusPill status={row.status} />
                          </td>
                          <td data-label="Days Late" className="text-right whitespace-nowrap">
                            {row.daysLate > 0 ? <span className="font-semibold text-red">{days(row.daysLate)}</span> : <span className="text-muted">0</span>}
                          </td>
                          <td data-label="Due Now" className={`text-right font-semibold whitespace-nowrap ${row.dueNowKes > 0 ? 'text-red' : 'text-muted'}`}>
                            {kes(row.dueNowKes)}
                            {row.holdoverFeeKes > 0 && <><br /><span className="text-xs font-normal text-muted">incl. holdover</span></>}
                          </td>
                          <td data-label="Not Yet Due" className="text-right whitespace-nowrap text-muted">
                            {kes(row.notYetDueKes)}
                          </td>
                          <td data-label="eTIMS Ref" className="whitespace-nowrap">
                            {row.etimsInvoiceRef ? row.etimsInvoiceRef : <Dash />}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* 4. Cash Flow Over Time (Single Chart) */}
          <section aria-labelledby="cash-flow-heading" className="border border-line bg-white p-5">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 id="cash-flow-heading" className="title text-xl">Cash Flow Over Time</h2>
                <p className="text-sm text-muted">
                  Gross collections vs. refunds and net cash ({report.range.granularity === 'daily' ? 'daily' : 'monthly'} buckets).
                </p>
              </div>
              <span className="tabular text-sm text-muted">{report.range.from} to {report.range.to}</span>
            </div>
            <CashFlowChart series={report.cashFlowSeries} />
          </section>

          {/* 5. Idle & Utilised Units table */}
          <section aria-labelledby="utilisation-heading" className="space-y-3">
            <div>
              <h2 id="utilisation-heading" className="title text-xl">Idle &amp; Utilised Units</h2>
              <p className="text-sm text-muted">Sorted lowest utilisation first so idle available machines stand out immediately.</p>
            </div>
            {report.unitUtilisation.length === 0 ? (
              <div className="border border-line bg-white px-6 py-10 text-center text-muted">No fleet units recorded.</div>
            ) : (
              <div className="overflow-x-auto border border-line bg-white">
                <table className="data-table stack-table tabular">
                  <thead>
                    <tr>
                      <th>Unit</th>
                      <th>Category</th>
                      <th className="text-right">Days On Site</th>
                      <th className="text-right">Available Days</th>
                      <th className="text-right">Outage Days</th>
                      <th className="text-right">Utilisation %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.unitUtilisation.map((row) => (
                      <tr key={row.fleetItemId}>
                        <td>
                          <span className="font-semibold">{row.name}</span>{' '}
                          <span className="plate text-xs">{row.registrationOrAssetCode}</span>
                          {row.openOutage && row.openOutageReason && (
                            <p className="mt-1 text-xs text-red">Outage: {row.openOutageReason}</p>
                          )}
                        </td>
                        <td data-label="Category" className="text-muted">{machineTypes[row.category]}</td>
                        <td data-label="Days On Site" className="text-right">{row.daysOnSite}</td>
                        <td data-label="Available Days" className="text-right">{row.availableDays}</td>
                        <td data-label="Outage Days" className="text-right">{row.outageDays > 0 ? <span className="font-semibold text-amber-text">{row.outageDays}</span> : 0}</td>
                        <td data-label="Utilisation %" className="text-right whitespace-nowrap">
                          {row.utilisationPct === null ? (
                            <Pill className="border-red bg-red-wash text-red">In outage</Pill>
                          ) : (
                            <span className={row.utilisationPct === 0 ? 'font-bold text-red' : 'font-semibold'}>
                              {row.utilisationPct}%
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* 6. Downtime Ranking table */}
          <section aria-labelledby="downtime-heading" className="space-y-3">
            <div>
              <h2 id="downtime-heading" className="title text-xl">Downtime Ranking</h2>
              <p className="text-sm text-muted">Units with the most outage days and breakdowns in range.</p>
            </div>
            {report.downtimeRanking.length === 0 ? (
              <div className="border border-line bg-white px-6 py-10 text-center text-muted">No outages or breakdowns in this range.</div>
            ) : (
              <div className="overflow-x-auto border border-line bg-white">
                <table className="data-table stack-table tabular">
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>Unit</th>
                      <th>Category</th>
                      <th className="text-right">Outage Days</th>
                      <th className="text-right">Breakdowns</th>
                      <th>Current Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.downtimeRanking.map((row) => (
                      <tr key={row.fleetItemId}>
                        <td data-label="Rank" className="font-semibold text-muted">#{row.rank}</td>
                        <td className="font-semibold">{row.unitLabel}</td>
                        <td data-label="Category" className="text-muted">{machineTypes[row.category]}</td>
                        <td data-label="Outage Days" className="text-right font-semibold">{row.outageDays}</td>
                        <td data-label="Breakdowns" className="text-right">{row.breakdownCount}</td>
                        <td data-label="Current Status">
                          {row.openOutage ? (
                            <>
                              <Pill className="border-red bg-red text-white">Open outage</Pill>
                              {row.openOutageReason && <span className="ml-2 text-sm text-muted">{row.openOutageReason}</span>}
                            </>
                          ) : (
                            <span className="text-sm text-muted">Cleared</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* 7. Top Units & Categories tables */}
          <section aria-labelledby="revenue-ranking-heading" className="space-y-3">
            <div>
              <h2 id="revenue-ranking-heading" className="title text-xl">Top Units &amp; Categories</h2>
              <p className="text-sm text-muted">Ex-VAT hire, mobilization, and holdover charges falling due in the selected range (management reporting basis).</p>
            </div>
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="overflow-x-auto border border-line bg-white">
                <div className="border-b border-line px-4 py-3">
                  <h3 className="title text-base">Categories</h3>
                </div>
                {report.categoryRanking.length === 0 ? (
                  <p className="px-4 py-8 text-center text-muted">No category data in this range.</p>
                ) : (
                  <table className="data-table stack-table tabular">
                    <thead>
                      <tr>
                        <th>Rank</th>
                        <th>Category</th>
                        <th className="text-right">Revenue (ex-VAT)</th>
                        <th className="text-right">Share</th>
                        <th className="text-right">Bookings</th>
                        <th className="text-right">Units</th>
                        <th className="text-right">Outage Days</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.categoryRanking.map((row) => (
                        <tr key={row.category}>
                          <td data-label="Rank" className="font-semibold text-muted">#{row.rank}</td>
                          <td className="font-semibold">{machineTypes[row.category]}</td>
                          <td data-label="Revenue (ex-VAT)" className="text-right font-semibold whitespace-nowrap">{kes(row.revenueKes)}</td>
                          <td data-label="Share" className="text-right text-muted">{row.revenueSharePct}%</td>
                          <td data-label="Bookings" className="text-right">{row.bookingCount}</td>
                          <td data-label="Units" className="text-right">{row.unitCount}</td>
                          <td data-label="Outage Days" className="text-right">{row.outageDays}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="overflow-x-auto border border-line bg-white">
                <div className="border-b border-line px-4 py-3">
                  <h3 className="title text-base">Top Units</h3>
                </div>
                {report.topUnits.length === 0 ? (
                  <p className="px-4 py-8 text-center text-muted">No ex-VAT charges fell due in this range.</p>
                ) : (
                  <table className="data-table stack-table tabular">
                    <thead>
                      <tr>
                        <th>Rank</th>
                        <th>Unit</th>
                        <th>Category</th>
                        <th className="text-right">Revenue (ex-VAT)</th>
                        <th className="text-right">Bookings</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.topUnits.map((row) => (
                        <tr key={row.fleetItemId}>
                          <td data-label="Rank" className="font-semibold text-muted">#{row.rank}</td>
                          <td className="font-semibold">{row.unitLabel}</td>
                          <td data-label="Category" className="text-muted">{machineTypes[row.category]}</td>
                          <td data-label="Revenue (ex-VAT)" className="text-right font-semibold whitespace-nowrap">{kes(row.revenueKes)}</td>
                          <td data-label="Bookings" className="text-right">{row.bookingCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
