import { SERVICES } from '@/lib/constants'

export default function ServicesGrid() {
  return (
    <section id="services" className="px-8 md:px-16 py-24 bg-[var(--color-cream)]">
      <div className="max-w-6xl mx-auto">
        <div className="mb-16 flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div>
            <p className="font-display text-xs uppercase tracking-widest mb-3 text-[var(--color-amber)]">
              What We Do
            </p>
            <h2 className="font-display text-5xl md:text-6xl font-black uppercase leading-none text-[var(--color-navy)]">
              Core
              <br />
              Services
            </h2>
          </div>
          <p className="text-base max-w-xs text-[var(--color-slate-muted)]" style={{ lineHeight: '1.7' }}>
            Comprehensive logistics solutions built around the needs of local businesses — without the
            impersonal scale of a national carrier.
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-px bg-[var(--color-cream-border)]">
          {SERVICES.map((s) => (
            <div
              key={s.label}
              className="p-10 flex flex-col gap-4 group cursor-default bg-[var(--color-cream)] hover:bg-[var(--color-navy)] focus-within:bg-[var(--color-navy)] transition-colors"
            >
              <span className="font-display text-xs font-bold tracking-widest text-[var(--color-amber)]">
                {s.label}
              </span>
              <h3 className="font-display text-3xl font-black uppercase leading-tight text-[var(--color-navy)] group-hover:text-white transition-colors">
                {s.title}
              </h3>
              <p className="text-sm text-[var(--color-slate-muted)] group-hover:text-slate-300 transition-colors" style={{ lineHeight: '1.75' }}>
                {s.desc}
              </p>
              <span className="font-display mt-2 text-xs uppercase tracking-widest font-bold text-[var(--color-amber)]">
                Learn more →
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
