'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { createContext, useContext, type ReactNode } from 'react'
import Wordmark from '@/components/site/Wordmark'
import type { StaffSession } from '@/lib/session'

const SessionContext = createContext<StaffSession | null>(null)
export const useSession = () => useContext(SessionContext)!

const LINKS = [
  { href: '/staff', label: 'Bookings' },
  { href: '/staff/fleet', label: 'Fleet' },
]

export default function StaffShell({ session, children }: { session: StaffSession; children: ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()

  async function signOut() {
    await fetch('/staff-api/session', { method: 'DELETE' })
    router.replace('/staff/login')
    router.refresh()
  }

  return (
    <SessionContext value={session}>
      <header className="bg-ink text-white">
        <div className="mx-auto flex max-w-[100rem] flex-wrap items-center gap-x-8 px-4 sm:px-6">
          <Link href="/staff" className="py-4"><Wordmark /></Link>
          <nav aria-label="Staff" className="order-last flex w-full gap-6 sm:order-none sm:w-auto">
            {LINKS.map((link) => (
              <Link key={link.href} href={link.href} aria-current={pathname === link.href ? 'page' : undefined} className="border-b-4 border-transparent py-3 font-semibold text-faint hover:text-white aria-[current]:border-amber aria-[current]:text-white sm:py-5">
                {link.label}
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
