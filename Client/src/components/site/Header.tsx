import Link from 'next/link'
import { business, phoneLink } from '@/lib/business'
import Wordmark from './Wordmark'

const LINKS = [
  { href: '/fleet', label: 'Fleet' },
  { href: '/#how-it-works', label: 'How it works' },
  { href: '/terms', label: 'Terms' },
]

export default function Header() {
  return (
    <header className="sticky top-0 z-20 bg-ink text-white print:hidden">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-8">
        <Link href="/" aria-label={`${business.name} home`}><Wordmark /></Link>
        <nav aria-label="Main" className="flex items-center gap-1 sm:gap-2">
          {LINKS.map((link, i) => (
            <Link key={link.href} href={link.href} className={`rounded-control px-3 py-2 font-medium hover:bg-charcoal md:block ${i > 0 ? 'hidden' : ''}`}>{link.label}</Link>
          ))}
          {phoneLink && <a href={phoneLink} className="tabular hidden rounded-control px-3 py-2 font-semibold text-amber hover:bg-charcoal lg:block">{business.phone}</a>}
          <Link href="/quote" className="ml-2 rounded-control border-[1.5px] border-faint px-3 py-1.5 font-semibold hover:border-amber">Track a booking</Link>
        </nav>
      </div>
    </header>
  )
}
