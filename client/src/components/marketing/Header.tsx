'use client'

import { useState } from 'react'
import { NAV_LINKS } from '@/lib/constants'

export default function Header() {
  const [mobileOpen, setMobileOpen] = useState(false)

  return (
    <>
      <nav className="fixed top-0 left-0 right-0 z-50 flex items-center justify-between px-6 md:px-12 h-16 bg-[var(--color-navy)] border-b border-[var(--color-amber)]/20">
        <div className="flex items-center gap-3">
          <div className="w-7 h-7 flex items-center justify-center bg-[var(--color-amber)]">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <rect x="1" y="9" width="14" height="6" rx="1" fill="#0f1923" />
              <path d="M1 9 L5 3 L12 3 L15 9" stroke="#0f1923" strokeWidth="1.5" fill="none" />
              <circle cx="4" cy="15" r="1.5" fill="#0f1923" />
              <circle cx="12" cy="15" r="1.5" fill="#0f1923" />
            </svg>
          </div>
          <span className="font-display text-white font-bold tracking-widest text-sm uppercase">
            Logistics
          </span>
        </div>

        <div className="hidden md:flex items-center gap-8">
          {NAV_LINKS.map((link) => (
            <a
              key={link}
              href={`#${link.toLowerCase()}`}
              className="font-display text-xs uppercase tracking-widest text-[var(--color-slate)] hover:text-[var(--color-amber)] focus-visible:text-[var(--color-amber)] focus-visible:outline-none transition-colors"
            >
              {link}
            </a>
          ))}
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event('open-quote-form'))}
            className="font-display px-5 py-2 text-xs uppercase tracking-widest font-semibold bg-[var(--color-amber)] text-[var(--color-navy)] hover:bg-[var(--color-amber-dark)] focus-visible:bg-[var(--color-amber-dark)] focus-visible:outline-none transition-colors"
          >
            Get a Quote
          </button>
        </div>

        <button
          className="md:hidden text-white"
          onClick={() => setMobileOpen(!mobileOpen)}
          aria-label="Toggle menu"
        >
          <svg width="22" height="16" viewBox="0 0 22 16" fill="none">
            {mobileOpen ? (
              <>
                <line x1="2" y1="2" x2="20" y2="14" stroke="currentColor" strokeWidth="2" />
                <line x1="20" y1="2" x2="2" y2="14" stroke="currentColor" strokeWidth="2" />
              </>
            ) : (
              <>
                <line x1="0" y1="2" x2="22" y2="2" stroke="currentColor" strokeWidth="2" />
                <line x1="0" y1="8" x2="22" y2="8" stroke="currentColor" strokeWidth="2" />
                <line x1="0" y1="14" x2="22" y2="14" stroke="currentColor" strokeWidth="2" />
              </>
            )}
          </svg>
        </button>
      </nav>

      {mobileOpen && (
        <div className="fixed top-16 left-0 right-0 z-40 flex flex-col bg-[var(--color-navy)] border-b-2 border-[var(--color-amber)]">
          {NAV_LINKS.map((link) => (
            <a
              key={link}
              href={`#${link.toLowerCase()}`}
              onClick={() => setMobileOpen(false)}
              className="font-display px-8 py-4 text-sm uppercase tracking-widest text-[var(--color-slate)] border-b border-white/10"
            >
              {link}
            </a>
          ))}
        </div>
      )}
    </>
  )
}
