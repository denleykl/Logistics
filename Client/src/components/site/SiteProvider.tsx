'use client'

import { createContext, useContext, type ReactNode } from 'react'
import type { Site } from '@/lib/types'

const SiteContext = createContext<Site | null>(null)
/** Business details, labels and text, in components that run in the browser. On the server, use readSite() from lib/site.ts. */
export const useSite = () => useContext(SiteContext)!
export const useBusiness = () => useSite().business

export default function SiteProvider({ site, children }: { site: Site; children: ReactNode }) {
  return <SiteContext value={site}>{children}</SiteContext>
}
