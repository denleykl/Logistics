import { STATS } from '@/lib/constants'

export default function AboutStats() {
  return (
    <section id="about" className="grid md:grid-cols-2 bg-[var(--color-navy)]">
      <div className="relative min-h-64 overflow-hidden bg-[var(--color-navy-light)]">
        <img
          src="https://images.unsplash.com/photo-1616432043562-3671ea2e5242?w=800&h=700&fit=crop&auto=format"
          alt="Freight truck on open road"
          className="w-full h-full object-cover opacity-60"
        />
        <div
          className="absolute inset-0"
          style={{ background: 'linear-gradient(to right, transparent 60%, #0f1923 100%)' }}
        />
      </div>

      <div className="flex flex-col justify-center px-10 md:px-16 py-20">
        <p className="font-display text-xs uppercase tracking-widest mb-4 text-[var(--color-amber)]">
          Our Story
        </p>
        <h2 className="font-display text-5xl md:text-6xl font-black uppercase leading-none text-white mb-8">
          Built Here,
          <br />
          Runs Here.
        </h2>
        <p className="text-base mb-6 text-[var(--color-slate)]" style={{ lineHeight: '1.8' }}>
          Founded in 2006 by a pair of long-haul drivers who knew the region better than any dispatch
          system, Logistics has grown from two vans to a 47-vehicle mixed fleet — all while
          staying owner-operated and community-focused.
        </p>
        <p className="text-base mb-10 text-[var(--color-slate)]" style={{ lineHeight: '1.8' }}>
          We're not a national brand with a local sticker on it. Every driver, every dispatcher, every
          account manager lives and works in this area.
        </p>

        <div className="grid grid-cols-2 gap-px bg-white/10">
          {STATS.map((s) => (
            <div key={s.label} className="px-6 py-6 flex flex-col bg-[var(--color-navy)]">
              <span className="font-display text-4xl font-black leading-none text-[var(--color-amber)]">
                {s.value}
                <span className="text-xl ml-1 text-[var(--color-slate-muted)]">{s.unit}</span>
              </span>
              <span className="text-xs uppercase tracking-wider mt-2 text-[var(--color-slate)]">
                {s.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
