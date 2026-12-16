import type { Metadata } from 'next'
import Link from 'next/link'
import { cache, Suspense } from 'react'
import ContactButtons from '@/components/site/ContactButtons'
import FleetCatalog from '@/components/site/FleetCatalog'
import Lineup from '@/components/site/Lineup'
import Notice from '@/components/ui/Notice'
import { readApi } from '@/lib/api-server'
import { business } from '@/lib/business'
import type { CatalogItem, Terms } from '@/lib/types'

export const metadata: Metadata = {
  title: { absolute: `Backhoe, excavator, tipper and truck hire in Nairobi | ${business.name}` },
  description: 'Monthly hire of serviced, insured plant machinery and commercial vehicles from our yard in Syokimau, Nairobi. See what is available today, with rates in KES.',
}

// What we say here must stay true to the agreement in Server/src/lib/terms.ts.
const REASONS = [
  ['Ready when it arrives', 'Every unit is serviced before it leaves the yard. Scheduled maintenance carries on while the machine is with you.'],
  ['Published rates', 'The monthly rate is on this page. Transport is priced to your site as its own line, so you see the full cost before you commit.'],
  ['Easy to follow', 'Your quote, payments and hire dates sit on a single page you can open at any time and share with your finance team.'],
] as const

const STEPS = [
  ['Choose a machine', 'Tell us the site, your start date and how many months you need.'],
  ['Get your quote', 'We price transport from Syokimau and send the full quote by email and SMS.'],
  ['Confirm', 'Reply with your LPO or call us. We reserve the machine in your name.'],
  ['Pay month one', 'The first month plus transport, by M-Pesa Paybill or bank transfer.'],
  ['Take delivery', 'We check the machine over with your team on site, and the hire begins.'],
] as const

const COSTS = [
  {
    title: 'Included in the monthly rate',
    items: [
      ['Scheduled servicing', 'Including the 250-hour engine and hydraulic service.'],
      ['Insurance', 'Comprehensive commercial or plant cover.'],
      ['GPS tracking', 'Fitted to every unit.'],
    ],
  },
  {
    title: 'Managed by your site team',
    items: [
      ['Operator or driver', 'NTSA-licensed or plant-certified, from your own crew.'],
      ['Fuel and daily checks', 'Diesel, greasing and fluid levels.'],
      ['Overnight security', 'Safe parking at your site.'],
    ],
  },
  {
    title: 'Priced in your quote',
    items: [
      ['Transport', 'From our yard to your site. Plant travels by low‑loader.'],
      ['VAT', 'Shown as a separate line where it applies.'],
    ],
  },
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

const section = 'mx-auto max-w-7xl px-4 py-16 sm:px-8 sm:py-20'
const heading = 'display text-3xl sm:text-4xl'

export default function Home() {
  return (
    <>
      <section className="bg-amber pb-8">
        <div className="mx-auto max-w-7xl px-4 pt-12 pb-10 sm:px-8 sm:pt-16 sm:pb-14">
          <h1 className="display max-w-[16ch] text-[2.75rem] sm:text-6xl lg:text-7xl">Site-ready plant and trucks, at a clear monthly rate</h1>
          <p className="mt-6 max-w-[54ch] text-lg sm:text-xl">Backhoes, excavators, tippers and trucks from our yard in Syokimau to sites across Kenya. Serviced, insured and ready to work.</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <a href="#fleet" className="btn btn-dark px-6 text-lg">See what’s available</a>
            <ContactButtons className="border-ink hover:bg-amber-press" />
          </div>
        </div>
        <Suspense fallback={<Lineup items={null} />}><LiveLineup /></Suspense>
      </section>

      <section id="about" className={`${section} grid gap-x-20 gap-y-10 lg:grid-cols-[5fr_7fr]`}>
        <div>
          <h2 className={heading}>Machines you can plan a job around</h2>
          <p className="mt-5 max-w-[48ch] text-lg text-muted">We hire out plant machinery and commercial vehicles by the month from our yard on Mombasa Road. Contractors come to us when a job needs a machine for a few months and buying one would tie up the money that pays for materials and wages.</p>
        </div>
        <dl className="border-b border-line">
          {REASONS.map(([title, text]) => (
            <div key={title} className="grid gap-x-8 gap-y-1 border-t border-line py-5 sm:grid-cols-[13rem_1fr]">
              <dt className="title text-lg">{title}</dt>
              <dd className="text-muted">{text}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section id="fleet" className="bg-fog">
        <div className={section}>
          <h2 className={heading}>In the yard today</h2>
          <p className="mt-3 mb-8 text-lg text-muted">Live availability and monthly rates.</p>
          <Suspense fallback={<p className="py-20 text-muted" role="status">Loading the live fleet…</p>}><LiveCatalog /></Suspense>
        </div>
      </section>

      <section id="how-it-works" className={section}>
        <h2 className={heading}>From quote to first day on site</h2>
        <ol className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-5 lg:gap-x-6">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="border-t-4 border-ink pt-4">
              <h3 className="title text-lg">{i + 1}. {title}</h3>
              <p className="mt-2 text-muted">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="whats-included" className="bg-white">
        <div className={section}>
          <h2 className={heading}>What the monthly rate covers</h2>
          <div className="mt-10 grid gap-x-12 gap-y-10 md:grid-cols-3">
            {COSTS.map(({ title, items }, i) => (
              <div key={title}>
                <h3 className={`title border-b-4 pb-3 text-xl ${i === 0 ? 'border-amber' : 'border-line'}`}>{title}</h3>
                <dl>
                  {items.map(([name, detail]) => (
                    <div key={name} className="border-b border-line py-4">
                      <dt className="font-semibold">{name}</dt>
                      <dd className="text-muted">{detail}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
          <p className="mt-8 text-muted">The minimum hire is one month. <Link href="/terms" className="link font-semibold text-ink">Read the full terms of hire</Link></p>
        </div>
      </section>
    </>
  )
}
