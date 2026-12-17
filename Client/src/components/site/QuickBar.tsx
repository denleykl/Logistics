'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useQuoteList } from '@/lib/quote-list'
import { useBusiness } from './BusinessProvider'
import SectionLink from './SectionLink'

/** Pages for people who are still choosing. Someone following a booking does not need to be sold to. */
const PAGES = ['/', '/fleet', '/terms']

/**
 * The two next steps, at the thumb, on phones only. It gives way to the quote list on the fleet page,
 * and globals.css hides it while someone is in a form, so it never covers a field or a send button.
 */
export default function QuickBar() {
  const pathname = usePathname()
  const { whatsappLink } = useBusiness()
  const onFleet = pathname === '/fleet'
  const listed = useQuoteList().length > 0
  if (!PAGES.includes(pathname) || (onFleet && listed)) return null
  return (
    <nav aria-label="Quick actions" className="quick-bar fixed inset-x-0 bottom-0 z-20 flex gap-2 border-t border-charcoal bg-ink px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:hidden print:hidden">
      {!onFleet && <Link href="/fleet" className="btn btn-primary flex-1">View fleet</Link>}
      {whatsappLink
        ? <a href={whatsappLink} target="_blank" rel="noopener" className="btn flex-1 border-faint px-2 whitespace-nowrap text-white">WhatsApp</a>
        : <SectionLink section="callback" className="btn flex-1 border-faint px-2 whitespace-nowrap text-white">Ask for a callback</SectionLink>}
    </nav>
  )
}
