'use client'

import { useState } from 'react'
import { TESTIMONIALS } from '@/lib/constants'

export default function Testimonials() {
  const [active, setActive] = useState(0)
  const current = TESTIMONIALS[active]

  return (
    <section className="px-8 md:px-16 py-24 bg-[var(--color-cream)]">
      <div className="max-w-4xl mx-auto">
        <p className="font-display text-xs uppercase tracking-widest mb-3 text-[var(--color-amber)]">
          Client Voices
        </p>
        <h2 className="font-display text-5xl md:text-6xl font-black uppercase leading-none mb-16 text-[var(--color-navy)]">
          What Our
          <br />
          Clients Say.
        </h2>

        <div className="relative min-h-48">
          <blockquote className="font-display text-2xl md:text-3xl font-semibold italic leading-snug mb-8 text-[var(--color-navy)]">
            "{current.quote}"
          </blockquote>
          <div className="flex items-center gap-4">
            <div className="w-10 h-10 flex-shrink-0 bg-[var(--color-amber)] flex items-center justify-center">
              <span className="font-display text-sm font-black text-[var(--color-navy)]">
                {current.name[0]}
              </span>
            </div>
            <div>
              <p className="text-sm font-semibold text-[var(--color-navy)]">{current.name}</p>
              <p className="text-xs text-[var(--color-slate-muted)]">{current.role}</p>
            </div>
          </div>
        </div>

        <div className="flex gap-3 mt-10">
          {TESTIMONIALS.map((_, i) => (
            <button
              key={i}
              onClick={() => setActive(i)}
              className={`h-1 transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-amber)] ${
                active === i ? 'w-12 bg-[var(--color-amber)]' : 'w-6 bg-[var(--color-cream-border)]'
              }`}
              aria-label={`Testimonial ${i + 1}`}
            />
          ))}
        </div>
      </div>
    </section>
  )
}
