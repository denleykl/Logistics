'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import Wordmark from '@/components/site/Wordmark'
import { staffSend } from '@/lib/request'
import type { StaffSession } from '@/lib/session'
import type { InquiryList } from '@/lib/types'

const SessionContext = createContext<StaffSession | null>(null)
export const useSession = () => useContext(SessionContext)!

const LINKS: { href: string; label: string; roles?: StaffSession['role'][] }[] = [
  { href: '/staff', label: 'Bookings' },
  { href: '/staff/callbacks', label: 'Callbacks' },
  { href: '/staff/fleet', label: 'Fleet' },
  { href: '/staff/finance', label: 'Finance', roles: ['ADMIN', 'FINANCE'] },
  { href: '/staff/team', label: 'Team', roles: ['ADMIN'] },
  { href: '/staff/agreement', label: 'Agreement' },
]

export default function StaffShell({ session, children }: { session: StaffSession; children: ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()

  const [waiting, setWaiting] = useState(0)

  // Someone asked for a call, so the number shows on every staff page.
  useEffect(() => {
    const check = () => void staffSend<InquiryList>('inquiries').then((list) => setWaiting(list.open)).catch(() => {})
    const first = setTimeout(check, 0)
    const timer = setInterval(check, 60_000)
    window.addEventListener('callbacks-changed', check)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
      window.removeEventListener('callbacks-changed', check)
    }
  }, [])

  async function signOut() {
    await fetch('/staff-api/session', { method: 'DELETE' })
    router.replace('/staff/login')
    router.refresh()
  }

  return (
    <SessionContext value={session}>
      <header className="bg-ink text-white print:hidden">
        <div className="mx-auto flex max-w-[100rem] flex-wrap items-center gap-x-8 px-4 sm:px-6">
          <Link href="/staff" className="py-4"><Wordmark /></Link>
          <nav aria-label="Staff" className="order-last flex w-full gap-5 sm:order-none sm:gap-6 sm:w-auto">
            {LINKS.filter((link) => !link.roles || link.roles.includes(session.role)).map((link) => (
              <Link key={link.href} href={link.href} aria-current={pathname === link.href ? 'page' : undefined} className="border-b-4 border-transparent py-3 font-semibold text-faint hover:text-white aria-[current]:border-amber aria-[current]:text-white sm:py-5">
                {link.label}
                {link.href === '/staff/callbacks' && waiting > 0 && <span className="tabular ml-2 rounded-control bg-amber px-1.5 text-sm text-ink">{waiting}<span className="sr-only"> waiting</span></span>}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-4 text-sm">
            <span className="hidden text-faint sm:block">{session.name}</span>
            <button type="button" onClick={signOut} className="link font-semibold">Sign out</button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[100rem] px-4 py-6 sm:px-6 sm:py-8">{children}</main>
    </SessionContext>
  )
}
