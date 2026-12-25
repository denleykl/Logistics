import 'server-only'
import { cacheLife } from 'next/cache'
import { API_URL } from './api-server'
import type { Site } from './types'

/** While developing, Next does not keep old pages, so the last good answer is kept here. */
const memory = globalThis as { lastSite?: unknown }

/**
 * Part of the key under which Next keeps the answer. Raise it whenever `Site` in types.ts gains something
 * the pages depend on. An answer kept by an older build is then never shown to the newer one.
 */
const SHAPE = 6

/** What the pages cannot do without, as "path: type". */
const NEEDED = {
  'business.name': 'string', 'business.exampleReference': 'string',
  'rules.minHireMonths': 'number', 'rules.maxHireMonths': 'number', 'rules.minHireDays': 'number', 'rules.maxHireDays': 'number', 'delivery.term': 'string',
  'copy.tagline': 'string', 'copy.home.headline': 'string', 'copy.home.introduction': 'list', 'copy.home.reasons': 'list', 'copy.home.steps': 'list', 'copy.home.costs': 'list', 'copy.fleet.title': 'string',
  'labels.machineTypes': 'object', 'labels.statuses': 'object', 'labels.progress': 'list',
  'brand.colours.ink': 'string', 'brand.colours.accent': 'string', 'brand.mark.path': 'string', 'brand.mark.size': 'number',
} as const

const at = (value: unknown, path: string) => path.split('.').reduce<unknown>((v, key) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[key] : undefined), value)
const missing = (value: unknown) => Object.entries(NEEDED).filter(([path, type]) => {
  const found = at(value, path)
  return type === 'list' ? !Array.isArray(found) : type === 'object' ? !found || typeof found !== 'object' : typeof found !== type
}).map(([path]) => path)

/** The same answer if a page can be drawn from it, or null. An older API, or a half-started one, leaves parts out. */
export const usableSite = (value: unknown): Site | null => (missing(value).length ? null : (value as Site))

/**
 * Who the company is, what it says, its labels and its colours: everything in Server/content/ that the
 * website needs, through GET /api/site. To change any of it, edit the files there.
 *
 * Null only if the API has never given a complete answer. There is then nothing to show, and app/layout.tsx
 * says so. Callers never get part of an answer.
 */
export const readSite = async (): Promise<Site | null> => usableSite(await fetchSite(SHAPE))

/**
 * It is part of every page, so it is kept and refreshed in the background about once a minute. If the
 * API stops answering, a running site must go on showing the last good answer. Next does that by itself
 * when this function throws: it keeps the page it has. So do not return a substitute here, which would
 * replace the good copy. The two exceptions have no page to keep.
 */
async function fetchSite(shape: number): Promise<unknown> {
  'use cache'
  try {
    const res = await fetch(`${API_URL}/api/site`, { signal: AbortSignal.timeout(5000) })
    if (!res.ok) throw new Error(`it answered ${res.status}`)
    const site: unknown = await res.json()
    const gaps = missing(site)
    if (gaps.length) throw new Error(`its answer has no ${gaps.join(', ')}. Server/ is probably older than Client/ (this one expects shape ${shape}), so update and restart it`)
    cacheLife({ stale: 300, revalidate: 60, expire: 60 * 60 * 24 * 365 })
    if (process.env.NODE_ENV === 'development') memory.lastSite = site
    return site
  } catch (error) {
    const building = process.env.NEXT_PHASE === 'phase-production-build'
    if (!building && process.env.NODE_ENV === 'production') throw error
    const reason = error instanceof Error ? error.message : 'unknown'
    console.warn(`No usable answer from GET ${API_URL}/api/site: ${reason}. ${building ? 'The site is being built without its text, and opens once the API answers.' : 'Start it with `npm run dev` in Server/.'}`)
    cacheLife({ stale: 300, revalidate: 1, expire: 60 * 60 * 24 * 365 }) // Ask again at the first chance. Next wants a `stale` of 5 minutes or more on every page.
    return memory.lastSite ?? null
  }
}
