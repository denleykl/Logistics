import Link from 'next/link'
import { readBusiness } from '@/lib/site'
import PhoneNumber from './PhoneNumber'
import Wordmark from './Wordmark'
import SectionLink from './SectionLink'

export default async function Footer() {
  const business = await readBusiness()
  const hasContact = Boolean(business.phone || business.whatsappLink || business.email)
  return (
    <footer className="mt-auto bg-ink text-white print:hidden">
      <div className="mx-auto grid max-w-7xl gap-x-16 gap-y-10 px-4 pt-12 pb-28 sm:grid-cols-2 sm:pb-12 sm:px-8 lg:grid-cols-[2fr_1fr_1fr]">
        <div>
          <Wordmark />
          <p className="mt-4 max-w-sm text-faint">Plant machinery and commercial vehicles for hire by the month, across Kenya.</p>
          {business.demoNote && <p className="mt-4 max-w-sm border-l-4 border-amber pl-3 text-sm">{business.demoNote}</p>}
        </div>
        {(hasContact || business.yard) && <address className="not-italic">
          <h2 className="font-semibold">{hasContact ? 'Talk to us' : 'Our yard'}</h2>
          <ul className="mt-3 space-y-2 text-faint">
            {business.phone && <li><PhoneNumber business={business} className={business.phoneLink ? 'link' : ''} /></li>}
            {business.whatsappLink && <li><a href={business.whatsappLink} target="_blank" rel="noopener" className="link">WhatsApp</a></li>}
            {business.email && <li><a href={`mailto:${business.email}`} className="link">{business.email}</a></li>}
            {business.yard && <li>{business.mapUrl ? <a href={business.mapUrl} target="_blank" rel="noopener" className="link">{business.yard}</a> : business.yard}</li>}
            {business.hours && <li>{business.hours}</li>}
          </ul>
        </address>}
        <nav aria-label="Footer">
          <h2 className="font-semibold">Find your way</h2>
          <ul className="mt-3 space-y-2 text-faint">
            <li><Link href="/fleet" className="link">Our fleet</Link></li>
            <li><SectionLink section="how-it-works" className="link">How it works</SectionLink></li>
            <li><Link href="/quote" className="link">Track booking</Link></li>
            <li><SectionLink section="callback" className="link">Ask for a callback</SectionLink></li>
            <li><Link href="/terms" className="link">Terms of hire</Link></li>
          </ul>
        </nav>
      </div>
    </footer>
  )
}
