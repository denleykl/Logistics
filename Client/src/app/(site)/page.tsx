import type { Metadata } from 'next'
import Link from 'next/link'
import CallbackForm from '@/components/site/CallbackForm'
import ContactButtons from '@/components/site/ContactButtons'
import Lineup from '@/components/site/Lineup'
import SectionLink from '@/components/site/SectionLink'
import { Deployments, Testimonials, Yard } from '@/components/site/Showcase'
import { readSite } from '@/lib/site'

export async function generateMetadata(): Promise<Metadata> {
  const site = await readSite()
  return site ? { title: { absolute: site.copy.home.searchTitle }, description: site.copy.home.searchDescription } : {}
}

// The brand page. Its text is in Server/content/copy.ts. It shows only a "from" rate for each type, read
// live (components/site/Lineup.tsx). Full rates are on /fleet.
const section = 'mx-auto max-w-7xl px-4 py-16 sm:px-8 sm:py-24'
const heading = 'display text-3xl sm:text-4xl'

export default async function Home() {
  const site = await readSite()
  if (!site) return null
  const { business, labels, showcase, copy: { home: text } } = site
  return (
    <>
      <section className="bg-amber pb-8">
        <div className={`mx-auto max-w-7xl px-4 pt-10 pb-10 sm:px-8 sm:pt-14 sm:pb-12 ${business.heroPhoto ? 'grid items-center gap-x-12 gap-y-8 xl:grid-cols-[1fr_30rem]' : ''}`}>
          <div>
            <h1 className="display max-w-[17ch] text-[2.5rem] sm:text-6xl lg:text-[4.25rem]">{text.headline}</h1>
            {text.introduction.map((line, i) => <p key={line} className={`${i ? 'mt-2' : 'mt-5'} max-w-[50ch] text-lg sm:text-xl`}>{line}</p>)}
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/fleet" className="btn btn-dark px-5 text-lg">View machines &amp; monthly rates</Link>
              <SectionLink section="callback" className="btn border-ink px-5 text-lg hover:bg-amber-press">Talk to dispatch</SectionLink>
            </div>
          </div>
          {business.heroPhoto && (
            // The address can be on any host, which next/image would reject.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={business.heroPhoto} alt={text.photoDescription} className="aspect-[4/3] w-full max-w-xl bg-amber-press object-cover xl:max-w-none" />
          )}
        </div>
        <Lineup machineTypes={labels.machineTypes} note={text.ratesNote} />
      </section>

      <section id="why-us" className={section}>
        <h2 className={`${heading} max-w-[26ch]`}>{text.reasonsTitle}</h2>
        <ul className="mt-12 grid gap-x-14 gap-y-10 md:grid-cols-3">
          {text.reasons.map(({ title, text }) => (
            <li key={title} className="border-t-4 border-amber pt-5">
              <h3 className="title text-xl">{title}</h3>
              <p className="mt-3 text-lg text-muted">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section id="how-it-works" className="bg-white">
        <div className={section}>
          <h2 className={heading}>{text.stepsTitle}</h2>
          <ol className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-5 lg:gap-x-6">
            {text.steps.map(({ title, text }, i) => (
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
          <h2 className={heading}>{text.costsTitle}</h2>
          <div className="mt-12 grid gap-x-12 gap-y-10 md:grid-cols-3">
            {text.costs.map(({ title, items }) => (
              <div key={title}>
                <h3 className="title border-b-2 border-ink pb-3 text-xl">{title}</h3>
                <dl>
                  {items.map(({ title, text }) => (
                    <div key={title} className="border-b border-line py-4">
                      <dt className="font-semibold">{title}</dt>
                      <dd className="text-muted">{text}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
          <p className="mt-8 text-muted">{text.shortestHire} <Link href="/terms" className="link font-semibold text-ink">Read the full terms</Link></p>
        </div>
      </section>

      <Yard part={showcase?.yard} className={section} />
      <Deployments part={showcase?.deployments} className={section} />
      <Testimonials part={showcase?.testimonials} className={section} />

      <section id="callback">
        <div className={`${section} grid items-start gap-x-16 gap-y-10 lg:grid-cols-[1fr_30rem]`}>
          <div>
            <h2 className={`${heading} max-w-[20ch]`}>{text.callbackTitle}</h2>
            <p className="mt-4 max-w-[46ch] text-lg text-muted">{text.callbackText}</p>
            {(business.phone || business.whatsappLink) && <div className="mt-7 flex flex-wrap gap-3"><ContactButtons business={business} className="border-ink bg-white hover:bg-fog" /></div>}
            {business.hours && <p className="mt-4 text-muted">Dispatch hours: {business.hours}</p>}
          </div>
          <CallbackForm />
        </div>
      </section>
    </>
  )
}
