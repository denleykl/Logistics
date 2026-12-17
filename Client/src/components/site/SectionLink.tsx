'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'

/**
 * Link to a section of the homepage, from any page. A plain link does nothing when the address already ends
 * in the same #section, so someone who scrolled away could not get back with a second click.
 */
export default function SectionLink({ section, className, children }: { section: 'how-it-works' | 'callback'; className?: string; children: ReactNode }) {
  return (
    <Link
      href={`/#${section}`}
      className={className}
      onClick={() => {
        if (window.location.pathname === '/' && window.location.hash === `#${section}`) document.getElementById(section)?.scrollIntoView()
      }}
    >
      {children}
    </Link>
  )
}
