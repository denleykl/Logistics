import 'server-only'
import { cacheLife } from 'next/cache'
import { API_URL } from './api-server'
import type { Site } from './types'

/** While developing, Next does not keep old pages, so the last good answer is kept here. */
const memory = globalThis as { lastSite?: Site }

/**
 * Who the company is, what it says, its labels and its colours: everything in Server/content/ that the
 * website needs, through GET /api/site. To change any of it, edit the files there.
 *
 * Null only if the API has never answered. There is then nothing to show, and app/layout.tsx says so.
 *
 * It is part of every page, so it is kept and refreshed in the background about once a minute. If the
 * API stops answering, a running site must go on showing the last good answer. Next does that by itself
 * when this function throws: it keeps the page it has. So do not return a substitute here, which would
 * replace the good copy. The two exceptions have no page to keep.
 */
export async function readSite(): Promise<Site | null> {
  'use cache'
  try {
    const res = await fetch(`${API_URL}/api/site`, { signal: AbortSignal.timeout(5000) })
    if (!res.ok) throw new Error(`GET /api/site answered ${res.status}`)
    const site = (await res.json()) as Site
    cacheLife({ stale: 300, revalidate: 60, expire: 60 * 60 * 24 * 365 })
    if (process.env.NODE_ENV === 'development') memory.lastSite = site
    return site
  } catch (error) {
    const building = process.env.NEXT_PHASE === 'phase-production-build'
    if (!building && process.env.NODE_ENV === 'production') throw error
    console.warn(`The API at ${API_URL} did not answer GET /api/site. ${building ? 'The site is being built without its text, and opens once the API answers.' : 'Start it with `npm run dev` in Server/.'}`)
    cacheLife({ stale: 300, revalidate: 1, expire: 60 * 60 * 24 * 365 }) // Ask again at the first chance. Next wants a `stale` of 5 minutes or more on every page.
    return memory.lastSite ?? null
  }
}
