import type { Metadata } from 'next'
import Link from 'next/link'
import CallbackForm from '@/components/site/CallbackForm'
import ContactButtons from '@/components/site/ContactButtons'
import Lineup from '@/components/site/Lineup'
import { business } from '@/lib/business'

export const metadata: Metadata = {
  title: { absolute: `Plant machinery and truck hire by the month in Nairobi | ${business.name}` },
  description: 'Inspected, insured and GPS-tracked machines for hire by the month, from our yard in Syokimau to your site. Look around, or ask us anything. No commitment.',
}

// This page is for people who are still deciding, so it has no prices. Rates are on /fleet.
// What it promises must stay true to the agreement in Server/src/lib/terms.ts.
const REASONS = [
  ['Easier on your cash', 'Buying a machine can tie up millions before the job has paid you anything. A monthly rate is easy to plan for, and leaves that money free for materials and wages.'],
  ['Checked before it reaches you', 'We inspect every machine at our yard, service it on a 250-hour cycle, insure it and track it by GPS. Your team starts with a machine it can trust.'],
  ['No surprises on the bill', 'Every monthly rate is published, and transport has its own line in your quote. You pay only after you have seen the full price and we have reserved your machine.'],
] as const

const STEPS = [
  ['Tell us about the job', 'Choose a machine yourself, or describe the work and we will suggest one.'],
  ['See the full price', 'We send a clear quote with transport to your site. Take your time with it.'],
  ['Say yes when you are ready', 'Reply with your LPO or call us, and we reserve the machine for you.'],
  ['Pay the first month', 'By M-Pesa or bank transfer. We confirm every payment by email and SMS.'],
  ['We deliver and check it together', 'We go over the machine with your team before we hand it over.'],
] as const

const COSTS = [
  {
    title: 'Included in the monthly rate',
    items: [
      ['Scheduled servicing', 'Including the 250-hour engine and hydraulic service.'],
      ['Insurance', 'Comprehensive commercial or plant cover.'],
      ['GPS tracking', 'Fitted to every machine.'],
    ],
  },
  {
    title: 'Managed by your site team',
    items: [
      ['Your own operator', 'Someone licensed or certified, whom you already know.'],
      ['Fuel and daily checks', 'Diesel, greasing and fluid levels.'],
      ['Overnight security', 'A safe place to park on site.'],
    ],
  },
  {
    title: 'Priced in your quote',
    items: [
      ['Transport', 'From our yard to your site and back.'],
      ['VAT', 'On its own line, where it applies.'],
    ],
  },
] as const

const section = 'mx-auto max-w-7xl px-4 py-16 sm:px-8 sm:py-24'
const heading = 'display text-3xl sm:text-4xl'

export default function Home() {
  return (
    <>
      <section className="bg-amber pb-10">
        <div className="mx-auto max-w-7xl px-4 pt-14 pb-14 sm:px-8 sm:pt-20 sm:pb-20">
          <h1 className="display max-w-[17ch] text-[2.75rem] sm:text-6xl lg:text-7xl">The right machine for your site, without buying it</h1>
          <p className="mt-6 max-w-[50ch] text-lg sm:text-xl">Inspected, insured and ready to work, from our yard in Syokimau to your site. Hire by the month and keep your money on the job.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/fleet" className="btn btn-dark px-6 text-lg">Explore the fleet</Link>
            <a href="#talk" className="btn border-ink px-6 text-lg hover:bg-amber-press">Talk to dispatch</a>
          </div>
          <p className="mt-5">Looking around is free, and so is asking.</p>
        </div>
        <Lineup />
      </section>

      <section id="why-us" className={section}>
        <h2 className={`${heading} max-w-[22ch]`}>Hiring a machine should feel safe</h2>
        <ul className="mt-12 grid gap-x-14 gap-y-10 md:grid-cols-3">
          {REASONS.map(([title, text]) => (
            <li key={title} className="border-t-4 border-amber pt-5">
              <h3 className="title text-xl">{title}</h3>
              <p className="mt-3 text-lg text-muted">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section id="how-it-works" className="bg-white">
        <div className={section}>
          <h2 className={heading}>How monthly hire works</h2>
          <p className="mt-3 max-w-[55ch] text-lg text-muted">Five simple steps, and you can stop at any point before you pay.</p>
          <ol className="mt-12 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-5 lg:gap-x-6">
            {STEPS.map(([title, text], i) => (
              <li key={title} className="border-t-4 border-ink pt-4">
                <h3 className="title text-lg">{i + 1}. {title}</h3>
                <p className="mt-2 text-muted">{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="whats-included" className="bg-fog">
        <div className={section}>
          <h2 className={heading}>What we look after, and what you do</h2>
          <div className="mt-12 grid gap-x-12 gap-y-10 md:grid-cols-3">
            {COSTS.map(({ title, items }) => (
              <div key={title}>
                <h3 className="title border-b-2 border-ink pb-3 text-xl">{title}</h3>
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
          <p className="mt-8 text-muted">You can hire for as little as one month. <Link href="/terms" className="link font-semibold text-ink">Read the full terms</Link></p>
        </div>
      </section>

      <section id="talk" className="bg-amber">
        <div className={`${section} grid items-start gap-x-16 gap-y-10 lg:grid-cols-[1fr_30rem]`}>
          <div>
            <h2 className="display max-w-[15ch] text-4xl sm:text-5xl">Not sure what you need? Let’s talk it through</h2>
            <p className="mt-5 max-w-[46ch] text-lg">Tell us a little about the job and someone from dispatch will call you back. There is nothing to sign, nothing to pay and no pressure to book.</p>
            <div className="mt-7 flex flex-wrap gap-3"><ContactButtons className="border-ink hover:bg-amber-press" /></div>
          </div>
          <CallbackForm />
        </div>
      </section>
    </>
  )
}
