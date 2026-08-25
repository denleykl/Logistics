import { VEHICLES } from '@/lib/constants'

export default function Fleet() {
  return (
    <section id="fleet" className="px-8 md:px-16 py-24 bg-[var(--color-cream)]">
      <div className="max-w-6xl mx-auto">
        <p className="font-display text-xs uppercase tracking-widest mb-3 text-[var(--color-amber)]">
          Our Fleet
        </p>
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-8 mb-16">
          <h2 className="font-display text-5xl md:text-6xl font-black uppercase leading-none text-[var(--color-navy)]">
            Right Vehicle
            <br />
            Right Job.
          </h2>
          <p className="text-base max-w-sm text-[var(--color-slate-muted)]" style={{ lineHeight: '1.7' }}>
            From cargo vans for urban parcels to 18-wheelers for regional freight — our fleet is matched
            to the task, not the other way around.
          </p>
        </div>

        <div className="grid md:grid-cols-3 gap-px bg-[var(--color-cream-border)]">
          {VEHICLES.map((v) => (
            <div key={v.type} className="flex flex-col bg-[var(--color-cream)]">
              <div className="relative h-48 overflow-hidden bg-[var(--color-navy-light)]">
                <img
                  src={`https://images.unsplash.com/${v.img}?w=500&h=300&fit=crop&auto=format`}
                  alt={v.type}
                  className="w-full h-full object-cover opacity-70"
                  loading="lazy"
                />
              </div>
              <div className="p-8">
                <div className="flex items-baseline gap-3 mb-2">
                  <span className="font-display text-4xl font-black text-[var(--color-navy)]">
                    {v.count}
                  </span>
                  <span className="font-display text-xs uppercase tracking-widest font-bold text-[var(--color-amber)]">
                    Vehicles
                  </span>
                </div>
                <h3 className="font-display text-2xl font-black uppercase mb-1 text-[var(--color-navy)]">
                  {v.type}
                </h3>
                <p className="text-xs mb-1 text-[var(--color-slate-muted)]">Max payload: {v.payload}</p>
                <p className="text-xs text-[var(--color-slate-muted)]">{v.use}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
