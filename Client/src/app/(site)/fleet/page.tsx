import type { Metadata } from 'next'
import { Suspense } from 'react'
import FleetCatalog from '@/components/site/FleetCatalog'
import Notice from '@/components/ui/Notice'
import SectionLink from '@/components/site/SectionLink'
import { readApi, readFleet } from '@/lib/api-server'
import { readSite, usableSite } from '@/lib/site'
import type { Site, Terms } from '@/lib/types'

export async function generateMetadata(): Promise<Metadata> {
  const site = await readSite()
  return site ? { title: site.copy.fleet.searchTitle, description: site.copy.fleet.searchDescription } : {}
}

async function LiveCatalog() {
  const [fleet, terms, site] = await Promise.all([readFleet(), readApi<Terms>('/api/quote/terms'), readApi<Site>('/api/site')])
  const details = usableSite(site.data)
  if (!fleet.data || !terms.data || !details) {
    return <Notice tone="warning">We cannot show the live fleet just now. Please refresh in a few minutes, or <SectionLink section="callback" className="link font-semibold">ask us for a callback</SectionLink> and we will tell you what is free.</Notice>
  }
  return <FleetCatalog items={fleet.data} terms={terms.data} site={details} />
}

export default async function FleetPage() {
  const site = await readSite()
  if (!site) return null
  const text = site.copy.fleet
  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-8 sm:py-16">
      <h1 className="display text-4xl sm:text-5xl">{text.title}</h1>
      <p className="mt-4 max-w-[62ch] text-lg text-muted">{text.introduction}</p>
      <p className="mt-2 mb-8 text-muted">{text.ratesNote}</p>
      <Suspense fallback={<p className="py-20 text-muted" role="status">Loading the fleet…</p>}><LiveCatalog /></Suspense>
      <p className="mt-12 border-t border-line pt-6 text-lg">Not sure which one suits the work? <SectionLink section="callback" className="link font-semibold">Ask us for a callback</SectionLink></p>
    </div>
  )
}
