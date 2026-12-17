import Link from 'next/link'
import { readBusiness } from '@/lib/site'
import PhoneNumber from './PhoneNumber'
import Wordmark from './Wordmark'
import SectionLink from './SectionLink'

const item = 'rounded-control px-3 py-2 font-medium whitespace-nowrap hover:bg-charcoal'

/** New clients come first: the fleet is the one button. People who already have a booking get a quiet link. */
export default async function Header() {
  const business = await readBusiness()
  return (
    <header className="sticky top-0 z-20 bg-ink text-white print:hidden">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-8">
        <Link href="/" aria-label={`${business.name} home`}><Wordmark /></Link>
        <nav aria-label="Main" className="flex items-center gap-1">
          <SectionLink section="how-it-works" className={`${item} hidden md:block`}>How it works</SectionLink>
          <Link href="/terms" className={`${item} hidden lg:block`}>Terms</Link>
          <PhoneNumber business={business} className={`hidden lg:block ${business.phoneLink ? item : 'px-3 py-2 font-medium whitespace-nowrap'}`} />
          {business.whatsappLink && <a href={business.whatsappLink} target="_blank" rel="noopener" className={`${item} hidden sm:block`}>WhatsApp</a>}
          <Link href="/quote" className="rounded-control px-2 py-2 text-[0.9375rem] whitespace-nowrap text-faint underline-offset-4 hover:underline sm:px-3">Track booking</Link>
          <Link href="/fleet" className="btn btn-primary ml-1 min-h-10 px-4 py-1.5 whitespace-nowrap sm:ml-2">
            <span className="sm:hidden">Fleet</span>
            <span className="max-sm:hidden">View machines</span>
          </Link>
        </nav>
      </div>
    </header>
  )
}
