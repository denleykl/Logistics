import type { Metadata } from 'next'
import Link from 'next/link'
import { cache, Suspense } from 'react'
import FleetCatalog from '@/components/site/FleetCatalog'
import Lineup from '@/components/site/Lineup'
import Notice from '@/components/ui/Notice'
import { readApi } from '@/lib/api-server'
import type { CatalogItem, Terms } from '@/lib/types'

export const metadata: Metadata = {
  title: { absolute: 'Monthly hire of backhoes, excavators, tippers and trucks in Nairobi | Logistics' },
  description: 'Lease serviced, insured vehicles and plant machinery by the month from Nairobi. See what is available today, with rates in KES. You bring the operator.',
}

const WE_COVER = ['Scheduled servicing, including the 250-hour service', 'Comprehensive commercial or plant insurance', 'GPS tracking on every unit']
const YOU_COVER = ['A licensed driver or certified plant operator', 'Diesel, daily greasing and fluid checks', 'Overnight security on site', 'Transport to and from your site']

const STEPS = [
  ['Request a quote', 'Pick a machine and tell us the site, start date and number of months.'],
  ['Get your official quote', 'We work out transport from our Syokimau yard and send an itemised price by email and SMS.'],
  ['Approve it', 'Send your LPO or call us. We lock the machine to your booking and hold it while you pay.'],
  ['Pay month 1 and transport', 'By M-Pesa Paybill or bank transfer, quoting your booking reference.'],
  ['Take delivery', 'We record the meter, fuel and condition together, you sign the checklist, and the lease starts.'],
] as const

/** Shared by the line-up and the catalog, so one page view makes one request. */
const loadFleet = cache(() => readApi<CatalogItem[]>('/api/quote/fleet'))

async function LiveLineup() {
  return <Lineup items={(await loadFleet()).data} />
}

async function LiveCatalog() {
  const [fleet, terms] = await Promise.all([loadFleet(), readApi<Terms>('/api/quote/terms')])
  if (!fleet.data || !terms.data) {
    return <Notice tone="warning">We cannot show the live fleet right now. Refresh in a few minutes to see today’s machines and rates.</Notice>
  }
  return <FleetCatalog items={fleet.data} terms={terms.data} />
}

export default function Home() {
  return (
    <>
      <section className="bg-amber pb-8">
        <div className="mx-auto max-w-7xl px-4 pt-12 pb-10 sm:px-8 sm:pt-16 sm:pb-14">
          <h1 className="display max-w-[17ch] text-[2.75rem] sm:text-6xl lg:text-7xl">Plant and trucks by the month. You bring the operator.</h1>
          <p className="mt-6 max-w-[52ch] text-lg sm:text-xl">Serviced, insured and tracked machines from our Nairobi yard to your site, at one monthly rate in shillings.</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <a href="#fleet" className="btn btn-dark px-6 text-lg">See available machines</a>
          </div>
        </div>
        <Suspense fallback={<Lineup items={null} />}><LiveLineup /></Suspense>
      </section>

      <section id="fleet" className="mx-auto max-w-7xl px-4 py-16 sm:px-8 sm:py-20">
        <h2 className="display mb-8 text-3xl sm:text-4xl">In the yard today</h2>
        <Suspense fallback={<p className="py-20 text-muted" role="status">Loading the live fleet…</p>}><LiveCatalog /></Suspense>
      </section>

      <section className="bg-ink text-white">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-8 sm:py-20">
          <h2 className="display text-3xl sm:text-4xl">Who covers what on a dry lease</h2>
          <div className="mt-10 grid gap-10 md:grid-cols-2 md:gap-16">
            {([['We cover', WE_COVER], ['You cover', YOU_COVER]] as const).map(([title, items]) => (
              <div key={title}>
                <h3 className="title border-b-4 border-amber pb-3 text-xl">{title}</h3>
                <ul>{items.map((text) => <li key={text} className="border-b border-charcoal py-3.5 text-lg">{text}</li>)}</ul>
              </div>
            ))}
          </div>
          <p className="mt-8"><Link href="/terms" className="link font-semibold">Read the full Dry-Lease Agreement</Link></p>
        </div>
      </section>

      <section id="how-it-works" className="mx-auto max-w-7xl px-4 py-16 sm:px-8 sm:py-20">
        <h2 className="display text-3xl sm:text-4xl">From request to delivery</h2>
        <ol className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-5 lg:gap-x-6">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="border-t-4 border-ink pt-4">
              <h3 className="title text-lg">{i + 1}. {title}</h3>
              <p className="mt-2 text-muted">{text}</p>
            </li>
          ))}
        </ol>
      </section>
    </>
  )
}
