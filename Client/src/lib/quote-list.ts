'use client'

import { useMemo, useSyncExternalStore } from 'react'

/** A value that lasts for the visit: it survives a refresh and is gone when the tab closes. Nothing here is sent anywhere. */
function stored<T>(key: string, empty: T, read: (saved: unknown) => T) {
  const listeners = new Set<() => void>()
  const none = JSON.stringify(empty)
  let current: string | null = null
  const raw = () => {
    if (current === null) {
      try {
        current = sessionStorage.getItem(key) ?? none
      } catch {
        current = none // Storage is blocked. The value then lasts until the page is refreshed.
      }
    }
    return current
  }
  const parse = (text: string): T => {
    try {
      return read(JSON.parse(text))
    } catch {
      return empty
    }
  }
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }
  return {
    get: () => parse(raw()),
    set(value: T) {
      current = JSON.stringify(value)
      try {
        if (current === none) sessionStorage.removeItem(key)
        else sessionStorage.setItem(key, current)
      } catch {}
      listeners.forEach((notify) => notify())
    },
    use() {
      const text = useSyncExternalStore(subscribe, raw, () => none)
      return useMemo(() => parse(text), [text])
    },
  }
}
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** A machine a visitor has picked. The name is kept so we can still say which one it was after it is gone from the catalog. */
export interface Picked {
  id: string
  name: string
}
const list = stored<Picked[]>('quote-list', [], (saved) =>
  // Lists saved before names were kept are plain ids.
  (Array.isArray(saved) ? saved : []).flatMap((entry) => (typeof entry === 'string' ? { id: entry, name: '' } : isObject(entry) && typeof entry.id === 'string' ? { id: entry.id, name: String(entry.name ?? '') } : [])))
export const quoteList = {
  add: ({ id, name }: Picked) => list.get().some((p) => p.id === id) || list.set([...list.get(), { id, name }]),
  remove: (...ids: string[]) => list.set(list.get().filter((p) => !ids.includes(p.id))),
  clear: () => list.set([]),
}
export const useQuoteList = list.use

export interface Dates {
  leaseUnit: 'MONTHS' | 'DAYS'
  startDate: string
  endDate: string
  durationMonths: number
}
const NOBODY = { clientName: '', companyName: '', clientEmail: '', clientPhone: '', siteLocation: '' }
export type Client = typeof NOBODY
/** What has been typed in the quote form so far. The agreement is never remembered as accepted. */
const draft = stored<{ client: Client; dates: Record<string, Dates> }>('quote-draft', { client: NOBODY, dates: {} }, (saved) => {
  const { client, dates } = isObject(saved) ? saved : {}
  return {
    client: Object.fromEntries(Object.keys(NOBODY).map((key) => [key, isObject(client) && typeof client[key] === 'string' ? client[key] : ''])) as Client,
    dates: Object.fromEntries(
      Object.entries(isObject(dates) ? dates : {}).flatMap(([id, entry]): [string, Dates][] => {
        if (!isObject(entry) || typeof entry.startDate !== 'string' || typeof entry.durationMonths !== 'number') return []
        const leaseUnit = entry.leaseUnit === 'DAYS' ? 'DAYS' : 'MONTHS'
        const endDate = typeof entry.endDate === 'string' ? entry.endDate : ''
        return [[id, { leaseUnit, startDate: entry.startDate, endDate, durationMonths: entry.durationMonths }]]
      }),
    ),
  }
})
export const quoteDraft = {
  use: draft.use,
  setClient: (change: Partial<Client>) => draft.set({ ...draft.get(), client: { ...draft.get().client, ...change } }),
  setDates: (change: Record<string, Dates>) => draft.set({ ...draft.get(), dates: { ...draft.get().dates, ...change } }),
  clear: () => draft.set({ client: NOBODY, dates: {} }),
}
