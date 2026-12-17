'use client'

import { useSyncExternalStore } from 'react'

/** The machines a visitor has picked, by id. Kept for the visit, so a refresh does not lose them. */
const KEY = 'quote-list'
const listeners = new Set<() => void>()
let current: string | null = null

function read() {
  if (current === null) {
    try {
      current = sessionStorage.getItem(KEY) ?? '[]'
    } catch {
      current = '[]' // Storage is blocked. The list then lasts until the page is refreshed.
    }
  }
  return current
}
function write(ids: string[]) {
  current = JSON.stringify(ids)
  try {
    sessionStorage.setItem(KEY, current)
  } catch {}
  listeners.forEach((notify) => notify())
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
function parse(raw: string): string[] {
  try {
    const ids: unknown = JSON.parse(raw)
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []
  } catch {
    return []
  }
}

const ids = () => parse(read())
export const quoteList = {
  add: (id: string) => void (ids().includes(id) || write([...ids(), id])),
  remove: (id: string) => write(ids().filter((other) => other !== id)),
  clear: () => write([]),
}
export const useQuoteList = () => parse(useSyncExternalStore(subscribe, read, () => '[]'))
