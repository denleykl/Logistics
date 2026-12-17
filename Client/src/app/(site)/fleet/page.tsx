import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import FleetCatalog from '@/components/site/FleetCatalog'
import Notice from '@/components/ui/Notice'
import { readApi } from '@/lib/api-server'
import type { CatalogItem, Terms } from '@/lib/types'

export const metadata: Metadata = {
  title: 'Our fleet: backhoes, excavators, tippers, trucks and pickups',
  description: 'See which machines are in our Nairobi yard today, with monthly rates in KES. Asking for a quote is free.',
}

async function LiveCatalog() {
  const [fleet, terms] = await Promise.all([readApi<CatalogItem[]>('/api/quote/fleet'), readApi<Terms>('/api/quote/terms')])
  if (!fleet.data || !terms.data) {
    return <Notice tone="warning">We cannot show the live fleet just now. Please refresh in a few minutes, or <Link href="/#talk" className="link font-semibold">ask us for a callback</Link> and we will tell you what is free.</Notice>
  }
  return <FleetCatalog items={fleet.data} terms={terms.data} />
}

export default function FleetPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-8 sm:py-16">
      <h1 className="display text-4xl sm:text-5xl">In the yard today</h1>
      <p className="mt-4 mb-10 max-w-[60ch] text-lg text-muted">Asking for a quote is free. Need more than one machine? Add them to your list and get one quote for all of them. You pay only after you have seen the full price and we have reserved them for you.</p>
      <Suspense fallback={<p className="py-20 text-muted" role="status">Checking what is in the yard…</p>}><LiveCatalog /></Suspense>
      <p className="mt-12 border-t border-line pt-6 text-lg">Not sure which one suits the work? <Link href="/#talk" className="link font-semibold">Ask us for a callback</Link></p>
    </div>
  )
}
