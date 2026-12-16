'use client'

import { STATS } from '@/lib/constants'

export default function Hero() {
  return (
    <section className="relative min-h-screen grid md:grid-cols-2 pt-16">
      <div className="flex flex-col justify-end px-8 md:px-16 pb-16 pt-20 md:pt-32 bg-[var(--color-navy)]">
        <div className="font-display text-xs uppercase tracking-widest mb-6 text-[var(--color-amber)]">
          Est. 2006 — Regional Freight &amp; Delivery
        </div>
        <h1 className="font-display text-6xl md:text-8xl font-black uppercase leading-none mb-8 text-white" style={{ lineHeight: '0.92' }}>
          Moving
          <br />
          <span className="text-[var(--color-amber)]">What</span>
          <br />
          Matters.
        </h1>
        <p className="text-base md:text-lg max-w-sm mb-10 text-[var(--color-slate)]" style={{ lineHeight: '1.7' }}>
          Local-rooted, professionally run. Logistics delivers freight, parcels, and peace of mind
          across the metro and surrounding region.
        </p>
        <div className="flex flex-wrap gap-4">
          <button
            type="button"
            onClick={(event) => {
              window.dispatchEvent(new Event('open-quote-form'))
            }}
            className="font-display px-8 py-4 text-sm uppercase tracking-widest font-bold bg-[var(--color-amber)] text-[var(--color-navy)] hover:bg-[var(--color-amber-dark)] focus-visible:bg-[var(--color-amber-dark)] focus-visible:outline-none transition-colors"
          >
            Request a Quote
          </button>
          <a
            href="#services"
            className="font-display px-8 py-4 text-sm uppercase tracking-widest font-bold border border-white/40 text-[var(--color-slate)] hover:border-[var(--color-amber)] hover:text-[var(--color-amber)] focus-visible:border-[var(--color-amber)] focus-visible:text-[var(--color-amber)] focus-visible:outline-none transition-colors"
          >
            Our Services
          </a>
        </div>
      </div>

      <div className="relative min-h-64 md:min-h-0 overflow-hidden bg-[var(--color-navy-light)]">
        <img
          src="https://images.unsplash.com/photo-1565793298595-6a879b1d9492?w=900&h=900&fit=crop&auto=format"
          alt="Fleet of parked freight trucks"
          className="w-full h-full object-cover opacity-75"
        />
        <div className="absolute bottom-0 left-0 right-0 h-1 bg-[var(--color-amber)]" />
        <div className="absolute bottom-8 left-6 right-6 grid grid-cols-2 gap-px bg-black/15">
          {STATS.slice(0, 2).map((s) => (
            <div key={s.label} className="px-5 py-4 flex flex-col bg-[var(--color-navy)]/85">
              <span className="font-display text-3xl font-black leading-none text-[var(--color-amber)]">
                {s.value}
                <span className="text-lg ml-1 text-[var(--color-slate-muted)]">{s.unit}</span>
              </span>
              <span className="text-xs uppercase tracking-wider mt-1 text-[var(--color-slate)]">
                {s.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
