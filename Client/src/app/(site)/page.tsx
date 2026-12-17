import type { Metadata } from 'next'
import Link from 'next/link'
import CallbackForm from '@/components/site/CallbackForm'
import ContactButtons from '@/components/site/ContactButtons'
import Lineup from '@/components/site/Lineup'
import SectionLink from '@/components/site/SectionLink'
import { readBusiness } from '@/lib/site'

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: { absolute: `Plant machinery and truck hire by the month in Nairobi | ${(await readBusiness()).name}` },
    description: 'Inspected, insured and GPS-tracked machines for hire by the month, delivered to your site from our yard in Syokimau. You provide the licensed operator.',
  }
}

// The brand page. It shows only a "from" rate for each type, read live (components/site/Lineup.tsx).
// Full rates are on /fleet. Do not promise here what the live agreement in Server/content/agreements does not.
const REASONS = [
  ['Easier on your cash', 'A monthly rate is easy to plan for, and leaves your money free for materials and wages.'],
  ['Checked before it reaches you', 'We inspect every machine at our yard, service it on a 250-hour cycle, insure it and track it by GPS.'],
  ['A clear bill', 'Every monthly rate is published. Delivery and VAT each have their own line in your quote.'],
] as const

const STEPS = [
  ['Choose your machine', 'Pick one from the fleet, or describe the work and we will suggest one.'],
  ['Check your quote', 'It shows the monthly rate, one-way delivery, and VAT where it applies.'],
  ['Confirm the booking', 'Reply with your LPO or call us, and we reserve the machine.'],
  ['Pay the first month and delivery', 'By M-Pesa or bank transfer. We confirm every payment by email and SMS.'],
  ['Receive the machine', 'We go over it with your team on site before we hand it over.'],
] as const

const COSTS = [
  {
    title: 'Included in monthly hire',
    items: [
      ['Scheduled servicing', 'Including the 250-hour engine and hydraulic service.'],
      ['Insurance', 'Comprehensive commercial or plant cover.'],
      ['GPS tracking', 'Fitted to every machine.'],
    ],
  },
  {
    title: 'Your responsibility',
    items: [
      ['Your own operator', 'Someone licensed or certified, employed by you.'],
      ['Fuel and daily checks', 'Diesel, greasing and fluid levels.'],
      ['Overnight security', 'You provide secure overnight parking on site.'],
    ],
  },
  {
    title: 'Charged separately',
    items: [
      ['Transport', 'One-way delivery to your site — low-bed transport for heavy machinery. Return collection is quoted separately.'],
      ['VAT', 'On its own line, where it applies.'],
    ],
  },
] as const

const section = 'mx-auto max-w-7xl px-4 py-16 sm:px-8 sm:py-24'
const heading = 'display text-3xl sm:text-4xl'

export default async function Home() {
  const business = await readBusiness()
  return (
    <>
      <section className="bg-amber pb-8">
        <div className={`mx-auto max-w-7xl px-4 pt-10 pb-10 sm:px-8 sm:pt-14 sm:pb-12 ${business.heroPhoto ? 'grid items-center gap-x-12 gap-y-8 xl:grid-cols-[1fr_30rem]' : ''}`}>
          <div>
            <h1 className="display max-w-[17ch] text-[2.5rem] sm:text-6xl lg:text-[4.25rem]">The right machine for your site, without buying it</h1>
            <p className="mt-5 max-w-[50ch] text-lg sm:text-xl">Inspected, insured and ready to work. Hire by the month and keep your money on the job.</p>
            <p className="mt-2 max-w-[50ch] text-lg sm:text-xl">Based in Syokimau. You provide the licensed operator; we provide the machine.</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/fleet" className="btn btn-dark px-5 text-lg">View machines &amp; monthly rates</Link>
              <SectionLink section="callback" className="btn border-ink px-5 text-lg hover:bg-amber-press">Talk to dispatch</SectionLink>
            </div>
          </div>
          {business.heroPhoto && (
            // The address can be on any host, which next/image would reject.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={business.heroPhoto} alt={`Machines from the ${business.name} yard`} className="aspect-[4/3] w-full max-w-xl bg-amber-press object-cover xl:max-w-none" />
          )}
        </div>
        <Lineup />
      </section>

      <section id="why-us" className={section}>
        <h2 className={`${heading} max-w-[26ch]`}>Know what is included before the machine reaches your site</h2>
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
          <ol className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-5 lg:gap-x-6">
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

      <section id="callback">
        <div className={`${section} grid items-start gap-x-16 gap-y-10 lg:grid-cols-[1fr_30rem]`}>
          <div>
            <h2 className={`${heading} max-w-[20ch]`}>Not sure which machine suits your site? Speak with dispatch.</h2>
            <p className="mt-4 max-w-[46ch] text-lg text-muted">Tell us the work, the site and when you want to start. We will call you back and help you choose the machine and the number of months.</p>
            {(business.phone || business.whatsappLink) && <div className="mt-7 flex flex-wrap gap-3"><ContactButtons business={business} className="border-ink bg-white hover:bg-fog" /></div>}
            {business.hours && <p className="mt-4 text-muted">Dispatch hours: {business.hours}</p>}
          </div>
          <CallbackForm />
        </div>
      </section>
    </>
  )
}
