import 'server-only'
import { cacheLife } from 'next/cache'
import { API_URL } from './api-server'
import type { Business, Site } from './types'

/** Shown only when there has never been an answer from the API: a page with a name and nothing to call. */
const NOTHING_YET: Business = {
  name: 'Machine hire', phone: '', email: '', yard: '', hours: '', mapUrl: '', heroPhoto: '', phoneLink: null, whatsappLink: null, demoNote: null, exampleReference: 'LGS-2026-0418',
}
/** While developing, Next does not keep old pages, so the last good answer is kept here. */
const memory = globalThis as { lastBusiness?: Business }

/**
 * The business details, from Server/content/business.ts through GET /api/site. To change them, edit that file.
 *
 * They are part of every page, so they are kept and refreshed in the background about once a minute. If the
 * API stops answering, a running site must go on showing the last good details. Next does that by itself
 * when this function throws: it keeps the page it has. So do not return a substitute here, which would
 * replace the good copy. The two exceptions have no page to keep.
 */
export async function readBusiness(): Promise<Business> {
  'use cache'
  try {
    const res = await fetch(`${API_URL}/api/site`, { signal: AbortSignal.timeout(5000) })
    if (!res.ok) throw new Error(`GET /api/site answered ${res.status}`)
    const { business } = (await res.json()) as Site
    cacheLife({ stale: 300, revalidate: 60, expire: 60 * 60 * 24 * 365 })
    if (process.env.NODE_ENV === 'development') memory.lastBusiness = business
    return business
  } catch (error) {
    const building = process.env.NEXT_PHASE === 'phase-production-build'
    if (!building && process.env.NODE_ENV === 'production') throw error
    console.warn(`The API at ${API_URL} gave no business details. ${building ? 'The site is being built without them, and picks them up once the API answers.' : 'Start it with `npm run dev` in Server/.'}`)
    cacheLife({ stale: 300, revalidate: 1, expire: 60 * 60 * 24 * 365 }) // Ask again at the first chance. Next wants a `stale` of 5 minutes or more on every page.
    return memory.lastBusiness ?? NOTHING_YET
  }
}
