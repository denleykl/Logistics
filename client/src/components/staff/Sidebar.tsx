'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const LINKS = [
  { href: '/staff', label: 'Bookings' },
  { href: '/staff/drivers', label: 'Drivers' },
  { href: '/staff/fleet', label: 'Fleet' },
]

export default function Sidebar() {
  const pathname = usePathname()
  return (
    <aside className="md:w-56 md:min-h-screen shrink-0 bg-[var(--color-dash-text)] text-white">
      <div className="px-5 py-4 md:py-6 font-display text-lg font-bold uppercase tracking-widest">Logistics</div>
      <nav className="flex md:flex-col gap-1 px-3 pb-3 md:pb-0 overflow-x-auto">
        {LINKS.map((l) => {
          const active = pathname === l.href
          return (
            <Link
              key={l.href}
              href={l.href}
              className={`px-3 py-2 rounded-md text-sm font-medium whitespace-nowrap transition-colors ${
                active ? 'bg-[var(--color-dash-accent)] text-white' : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              {l.label}
            </Link>
          )
        })}
      </nav>
    </aside>
  )
}
