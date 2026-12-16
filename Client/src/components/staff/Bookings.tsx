'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import Notice from '@/components/ui/Notice'
import StatusPill from '@/components/ui/StatusPill'
import { date, dateTime, kes, months, STATUS_LABELS, STATUS_ORDER } from '@/lib/format'
import { staffSend } from '@/lib/request'
import type { BookingList, BookingRow, BookingStatus } from '@/lib/types'
import BookingDrawer from './BookingDrawer'

const REFRESH_MS = 30_000

/** What someone needs to know at a glance, depending on where the booking is. */
function Timing({ b, now }: { b: BookingRow; now: number }) {
  if (b.status === 'APPROVED' && b.holdExpiresAt) {
    const expired = new Date(b.holdExpiresAt).getTime() < now
    return <span className={expired ? 'font-semibold text-red' : ''}>{expired ? 'Hold expired' : 'Hold ends'} {dateTime(b.holdExpiresAt)}</span>
  }
  if (b.status === 'ACTIVE' || b.status === 'OVERDUE') return <span className={b.status === 'OVERDUE' ? 'font-semibold text-red' : ''}>{b.status === 'OVERDUE' ? 'Ended' : 'Ends'} {date(b.endDate)}</span>
  if (b.status === 'COMPLETED' || b.status === 'REJECTED' || b.status === 'CANCELLED') return <span className="text-muted">Requested {date(b.createdAt)}</span>
  return <>Starts {date(b.startDate)}</>
}

export default function Bookings() {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const status = params.get('status') as BookingStatus | null
  const query = params.get('q') ?? ''
  const page = Number(params.get('page')) || 1
  const openId = params.get('booking')

  const [list, setList] = useState<BookingList | null>(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState(query)
  const [now, setNow] = useState(0)
  const latest = useRef(0)

  const navigate = useCallback(
    (changes: Record<string, string | null>) => {
      const next = new URLSearchParams(params)
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value)
        else next.delete(key)
      }
      router.replace(`${pathname}${next.size ? `?${next}` : ''}`, { scroll: false })
    },
    [params, pathname, router],
  )

  const load = useCallback(async () => {
    const request = ++latest.current
    const search = new URLSearchParams({ page: String(page), ...(status ? { status } : {}), ...(query ? { q: query } : {}) })
    try {
      const data = await staffSend<BookingList>(`bookings?${search}`)
      if (request !== latest.current) return // A newer filter has been chosen since.
      setList(data)
      setNow(Date.now())
      setError('')
    } catch (e) {
      if (request === latest.current) setError((e as Error).message)
    }
  }, [status, query, page])

  useEffect(() => {
    const first = setTimeout(load, 0)
    const timer = setInterval(load, REFRESH_MS)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [load])

  useEffect(() => {
    if (search === query) return
    const timer = setTimeout(() => navigate({ q: search || null, page: null }), 300)
    return () => clearTimeout(timer)
  }, [search, query, navigate])

  const counts = list?.counts ?? {}
  const all = Object.values(counts).reduce((sum, n) => sum + n, 0)
  const tab = (on: boolean) => `flex items-center gap-2 border-b-4 px-1 pb-2 font-semibold whitespace-nowrap ${on ? 'border-amber text-ink' : 'border-transparent text-muted hover:text-ink'}`
  const pages = list ? Math.ceil(list.total / list.pageSize) : 1

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <h1 className="display text-3xl">Bookings</h1>
        <input type="search" aria-label="Search bookings" placeholder="Reference, client, plate, receipt…" value={search} onChange={(e) => setSearch(e.target.value)} className="field max-w-80" />
      </div>

      <div role="group" aria-label="Filter by status" className="-mx-4 mb-5 flex gap-5 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0">
        <button type="button" aria-pressed={!status} onClick={() => navigate({ status: null, page: null })} className={tab(!status)}>All <span className="tabular font-medium">{all}</span></button>
        {STATUS_ORDER.map((s) => (
          <button key={s} type="button" aria-pressed={status === s} onClick={() => navigate({ status: s, page: null })} className={tab(status === s)}>
            {STATUS_LABELS[s]} <span className={`tabular font-medium ${s === 'OVERDUE' && counts[s] ? 'text-red' : ''}`}>{counts[s] ?? 0}</span>
          </button>
        ))}
      </div>

      {error && <Notice tone="error" className="mb-5">{error}</Notice>}
      {!list && !error && <p role="status" className="py-10 text-muted">Loading bookings…</p>}
      {list && list.items.length === 0 && (
        <div className="bg-white px-6 py-14 text-center">
          <p className="title text-lg">{query ? `Nothing matches “${query}”` : status ? `No bookings are ${STATUS_LABELS[status].toLowerCase()}` : 'No bookings yet'}</p>
          <p className="mt-1 text-muted">{query ? 'Try a reference, company name, number plate or payment receipt.' : 'New quote requests from the website appear here.'}</p>
        </div>
      )}
      {list && list.items.length > 0 && (
        <div className="overflow-x-auto bg-white">
          <table className="data-table tabular">
            <thead>
              <tr><th>Reference</th><th>Client</th><th>Machine</th><th>Site</th><th className="!text-right">Value</th><th>Dates</th><th>Status</th></tr>
            </thead>
            <tbody>
              {list.items.map((b) => (
                <tr key={b.id} onClick={() => navigate({ booking: b.id })} className="cursor-pointer hover:bg-paper">
                  <td><button type="button" className="link font-bold whitespace-nowrap">{b.referenceCode}</button></td>
                  <td><span className="font-semibold">{b.companyName}</span><br /><span className="text-muted">{b.clientName}</span></td>
                  <td className="min-w-48">{b.fleetItem.name}<br /><span className="plate mt-1 text-xs">{b.fleetItem.registrationOrAssetCode}</span></td>
                  <td className="min-w-40">{b.siteLocation}</td>
                  <td className="text-right whitespace-nowrap"><span className="font-semibold">{kes(b.totalQuoteAmount ?? b.monthlyRateSnapshot * b.durationMonths)}</span><br /><span className="text-muted">{months(b.durationMonths)}{b.totalQuoteAmount === null && ', estimate'}</span></td>
                  <td className="whitespace-nowrap"><Timing b={b} now={now} /></td>
                  <td><StatusPill status={b.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <nav aria-label="Pages" className="mt-5 flex items-center justify-between">
          <button type="button" disabled={page <= 1} onClick={() => navigate({ page: String(page - 1) })} className="btn btn-plain btn-sm">Newer</button>
          <span className="tabular text-muted">Page {page} of {pages}</span>
          <button type="button" disabled={page >= pages} onClick={() => navigate({ page: String(page + 1) })} className="btn btn-plain btn-sm">Older</button>
        </nav>
      )}

      {openId && <BookingDrawer key={openId} id={openId} onClose={() => navigate({ booking: null })} onOpen={(id) => navigate({ booking: id })} onChange={load} />}
    </>
  )
}
