'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSite } from '@/components/site/SiteProvider'
import Notice from '@/components/ui/Notice'
import { staffSend } from '@/lib/request'
import type { BookingAttentionCounts, BookingList, BookingStatus } from '@/lib/types'
import BookingDrawer from './BookingDrawer'
import BookingTable, { type BookingGroup } from './BookingTable'
import { CLOSED, countOf, viewOf, VIEWS, type ViewId } from './bookingViews'

const REFRESH_MS = 30_000
type AttentionFilter = 'overdue' | 'expired_holds' | 'due_now'
const ATTENTION_FILTERS: { id: AttentionFilter; label: string; countKey: keyof BookingAttentionCounts }[] = [
  { id: 'overdue', label: 'Overdue', countKey: 'overdueBookings' },
  { id: 'expired_holds', label: 'Expired holds', countKey: 'expiredHolds' },
  { id: 'due_now', label: 'Due now balances', countKey: 'dueNowBalances' },
]

interface Loaded {
  /** Identifies the filter these rows belong to, so rows from the previous one are never shown. */
  key: string
  groups: BookingGroup[]
  counts: BookingList['counts']
  attention: BookingAttentionCounts
  total: number
  pages: number
  now: number
}

export default function Bookings() {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const { statuses } = useSite().labels
  const statusParam = params.get('status')
  const status = statusParam && statusParam in statuses ? (statusParam as BookingStatus) : null
  const attentionParam = params.get('attention')
  const attention: AttentionFilter | null =
    attentionParam === 'overdue' || attentionParam === 'expired_holds' || attentionParam === 'due_now' ? attentionParam : null
  const viewParam = params.get('view')
  const view: ViewId = status ? viewOf(status) : viewParam && viewParam in VIEWS ? (viewParam as ViewId) : 'open'
  const query = params.get('q') ?? ''
  const page = Number(params.get('page')) || 1
  const openId = params.get('booking')
  // Closed work is looked up, not triaged, so it shows one status at a time.
  const single = query || attention ? null : (status ?? (view === 'closed' ? 'COMPLETED' : null))
  const key = `${query}|${attention ?? ''}|${single ?? view}|${page}`

  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState(query)
  const latest = useRef(0)

  const navigate = useCallback(
    (changes: Record<string, string | null>) => {
      const next = new URLSearchParams(params)
      for (const [name, value] of Object.entries(changes)) {
        if (value) next.set(name, value)
        else next.delete(name)
      }
      router.replace(`${pathname}${next.size ? `?${next}` : ''}`, { scroll: false })
    },
    [params, pathname, router],
  )

  const load = useCallback(async () => {
    const request = ++latest.current
    const fetchList = (filter: Record<string, string>) => staffSend<BookingList>(`bookings?${new URLSearchParams({ page: String(page), ...filter })}`)
    try {
      // Search and attention filters fetch one filtered page across statuses.
      const lists = attention
        ? [await fetchList({ attention, ...(query ? { q: query } : {}) })]
        : query
          ? [await fetchList({ q: query })]
          : await Promise.all((single ? [single] : VIEWS[view].statuses).map((s) => fetchList({ status: s })))
      if (request !== latest.current) return // A newer filter has been chosen since.
      const order = Object.values(VIEWS).flatMap((v) => v.statuses)
      const groups =
        query || attention
          ? order.map((s) => {
              const rows = lists[0].items.filter((b) => b.status === s)
              return { status: s, items: rows, total: attention ? rows.length : (lists[0].counts[s] ?? 0) }
            })
          : lists.map((list, i) => ({ status: single ?? VIEWS[view].statuses[i], items: list.items, total: list.total }))
      const paged = query || attention || single ? lists[0] : null
      const counts = lists[0].counts
      setLoaded({
        key,
        groups: groups.filter((g) => g.items.length),
        counts,
        attention: lists[0].attention ?? { overdueBookings: counts.OVERDUE ?? 0, expiredHolds: 0, dueNowBalances: 0 },
        total: lists.reduce((sum, list) => sum + list.total, 0),
        pages: paged ? Math.ceil(paged.total / paged.pageSize) : 1,
        now: Date.now(),
      })
      setError('')
    } catch (e) {
      if (request === latest.current) setError((e as Error).message)
    }
  }, [query, attention, single, view, page, key])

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
    const timer = setTimeout(() => navigate({ q: search.trim() || null, page: null }), 300)
    return () => clearTimeout(timer)
  }, [search, query, navigate])

  const counts = loaded?.counts ?? {}
  const attentionCounts = loaded?.attention ?? { overdueBookings: counts.OVERDUE ?? 0, expiredHolds: 0, dueNowBalances: 0 }
  const overdue = counts.OVERDUE ?? 0
  const ready = loaded?.key === key ? loaded : null
  const show = (next: ViewId) => navigate({ view: next === 'open' ? null : next, status: null, attention: null, page: null })
  const toggleAttention = (id: AttentionFilter) =>
    navigate({ attention: attention === id ? null : id, status: null, view: null, page: null })

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <h1 className="display text-3xl">Bookings</h1>
        <input type="search" aria-label="Search all bookings" placeholder="Reference, client, plate, receipt…" value={search} onChange={(e) => setSearch(e.target.value)} className="field sm:max-w-80" />
      </div>

      <div role="group" aria-label="Attention filters" className="mb-5 flex flex-wrap items-center gap-2">
        {ATTENTION_FILTERS.map((item) => {
          const count = attentionCounts[item.countKey]
          const active = attention === item.id
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => toggleAttention(item.id)}
              className="chip flex items-center gap-2 text-sm"
            >
              <span>{item.label}</span>
              <span
                className={`tabular rounded-control px-1.5 text-xs font-bold ${
                  active ? 'bg-amber text-ink' : count > 0 ? 'bg-red text-white' : 'bg-fog text-muted'
                }`}
              >
                {loaded ? count : '–'}
              </span>
            </button>
          )
        })}
        {attention && (
          <button type="button" onClick={() => navigate({ attention: null, page: null })} className="link ml-1 text-sm font-semibold">
            Clear filter
          </button>
        )}
      </div>

      {query ? (
        <div className="mb-5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <p aria-live="polite">{ready ? <><strong className="tabular">{ready.total}</strong> {ready.total === 1 ? 'booking matches' : 'bookings match'} “{query}”</> : 'Searching…'}</p>
          <button type="button" onClick={() => { setSearch(''); navigate({ q: null, page: null }) }} className="link font-semibold">Clear search</button>
        </div>
      ) : !attention ? (
        <>
          <div role="group" aria-label="Show bookings" className="mb-5 grid grid-cols-3 border-b border-line sm:flex sm:gap-8">
            {(Object.keys(VIEWS) as ViewId[]).map((id) => (
              <button key={id} type="button" aria-pressed={view === id} onClick={() => show(id)} className="-mb-px flex flex-wrap items-baseline justify-center gap-x-2 border-b-4 border-transparent px-1 pb-2.5 text-lg font-semibold text-muted hover:text-ink aria-pressed:border-amber aria-pressed:text-ink">
                {VIEWS[id].label}
                <span className="tabular text-base font-medium">{loaded ? countOf(id, counts) : ''}</span>
                {id === 'field' && overdue > 0 && <span className="tabular rounded-control bg-red px-1.5 text-[0.8125rem] font-semibold text-white">{overdue} overdue</span>}
              </button>
            ))}
          </div>

          {view === 'closed' && (
            <div role="group" aria-label="Closed as" className="mb-5 flex flex-wrap gap-2">
              {CLOSED.map((s) => (
                <button key={s} type="button" aria-pressed={single === s} onClick={() => navigate({ view: 'closed', status: s, page: null })} className="chip">
                  {statuses[s]} <span className="tabular font-medium">{counts[s] ?? 0}</span>
                </button>
              ))}
            </div>
          )}
          {status && view !== 'closed' && <button type="button" onClick={() => show(view)} className="link mb-5 font-semibold">Back to {VIEWS[view].label.toLowerCase()}</button>}
        </>
      ) : null}

      {error && <Notice tone="error" className="mb-5">{error}</Notice>}
      {!ready && !error && <p role="status" className="py-10 text-muted">Loading bookings…</p>}
      {ready && ready.groups.length === 0 && (() => {
        const attentionLabel = attention ? ATTENTION_FILTERS.find((f) => f.id === attention)?.label.toLowerCase() : null
        return (
          <div className="bg-white px-6 py-14 text-center">
            <p className="title text-lg">
              {query && attentionLabel
                ? `No matching ${attentionLabel} bookings found`
                : attentionLabel
                  ? `No ${attentionLabel} right now`
                  : query
                    ? 'No bookings found'
                    : single
                      ? `No ${statuses[single].toLowerCase()} bookings`
                      : VIEWS[view].empty}
            </p>
            <p className="mt-1 text-muted">
              {query && attentionLabel
                ? `No bookings in “${attentionLabel}” matched “${query}”.`
                : attentionLabel
                  ? 'Everything in this attention queue is clear.'
                  : query
                    ? 'Try a reference, company name, number plate or payment receipt.'
                    : view === 'open'
                      ? 'New quote requests from the website appear here.'
                      : 'Bookings move here as their status changes.'}
            </p>
            {query && attentionLabel && (
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => {
                    setSearch('')
                    navigate({ q: null, page: null })
                  }}
                  className="btn btn-plain btn-sm"
                >
                  Clear search
                </button>
              </div>
            )}
          </div>
        )
      })()}
      {ready && ready.groups.length > 0 && (
        <BookingTable
          groups={ready.groups}
          now={ready.now}
          plain={(view === 'closed' && !query && !attention) || attention === 'overdue' || attention === 'expired_holds'}
          onOpen={(id) => navigate({ booking: id })}
          onShowAll={single || query || attention ? undefined : (s) => navigate({ status: s, page: null })}
        />
      )}
      {ready && ready.pages > 1 && (
        <nav aria-label="Pages" className="mt-5 flex items-center justify-between">
          <button type="button" disabled={page <= 1} onClick={() => navigate({ page: String(page - 1) })} className="btn btn-plain btn-sm">Newer</button>
          <span className="tabular text-muted">Page {page} of {ready.pages}</span>
          <button type="button" disabled={page >= ready.pages} onClick={() => navigate({ page: String(page + 1) })} className="btn btn-plain btn-sm">Older</button>
        </nav>
      )}

      {openId && <BookingDrawer key={openId} id={openId} onClose={() => navigate({ booking: null })} onOpen={(id) => navigate({ booking: id })} onChange={load} />}
    </>
  )
}
