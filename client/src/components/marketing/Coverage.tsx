import { COVERAGE_ZONES } from '@/lib/constants'

export default function Coverage() {
  return (
    <section id="coverage" className="px-8 md:px-16 py-24 bg-[var(--color-navy)]">
      <div className="max-w-6xl mx-auto">
        <p className="font-display text-xs uppercase tracking-widest mb-3 text-[var(--color-amber)]">
          Service Area
        </p>
        <h2 className="font-display text-5xl md:text-6xl font-black uppercase leading-none text-white mb-12">
          We Know
          <br />
          This Region.
        </h2>

        <div className="grid md:grid-cols-2 gap-16 items-start">
          <div>
            <p className="text-base mb-8 text-[var(--color-slate)]" style={{ lineHeight: '1.8' }}>
              Our primary service area covers the metro and a 250 km radius, with established routes
              to regional hubs. We don't outsource to sub-contractors — every delivery is handled by
              our own drivers on familiar roads.
            </p>
            <div className="space-y-4">
              {COVERAGE_ZONES.map((z) => (
                <div key={z.zone} className="flex items-center justify-between px-6 py-4 border border-white/15">
                  <div>
                    <p className="font-display text-sm font-bold uppercase text-white tracking-wide">
                      {z.zone}
                    </p>
                    <p className="text-xs mt-0.5 text-[var(--color-slate-muted)]">{z.radius}</p>
                  </div>
                  <span className="font-display text-xs uppercase tracking-widest font-bold px-3 py-1 bg-[var(--color-amber)]/15 text-[var(--color-amber)]">
                    {z.turnaround}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="relative aspect-square bg-[var(--color-navy-light)] border border-white/10">
            <svg viewBox="0 0 300 300" className="w-full h-full" role="img" aria-label="Stylized coverage radius map">
              {[1, 2, 3, 4, 5].map((i) => (
                <line key={`h${i}`} x1="0" y1={i * 50} x2="300" y2={i * 50} stroke="rgba(200,208,218,0.06)" strokeWidth="1" />
              ))}
              {[1, 2, 3, 4, 5].map((i) => (
                <line key={`v${i}`} x1={i * 50} y1="0" x2={i * 50} y2="300" stroke="rgba(200,208,218,0.06)" strokeWidth="1" />
              ))}
              <circle cx="150" cy="150" r="130" fill="rgba(245,166,35,0.04)" stroke="rgba(245,166,35,0.15)" strokeWidth="1" strokeDasharray="4 4" />
              <circle cx="150" cy="150" r="80" fill="rgba(245,166,35,0.06)" stroke="rgba(245,166,35,0.25)" strokeWidth="1" />
              <circle cx="150" cy="150" r="40" fill="rgba(245,166,35,0.12)" stroke="rgba(245,166,35,0.5)" strokeWidth="1.5" />
              <circle cx="150" cy="150" r="6" fill="#f5a623" />
              <circle cx="150" cy="150" r="3" fill="#0f1923" />
              {[[90, 80], [210, 70], [240, 180], [60, 200], [170, 50]].map(([x, y], i) => (
                <g key={i}>
                  <line x1="150" y1="150" x2={x} y2={y} stroke="rgba(245,166,35,0.2)" strokeWidth="0.75" strokeDasharray="3 3" />
                  <circle cx={x} cy={y} r="3.5" fill="rgba(245,166,35,0.4)" stroke="#f5a623" strokeWidth="1" />
                </g>
              ))}
            </svg>
            <div className="absolute bottom-4 left-4 font-display text-xs uppercase tracking-widest text-[var(--color-slate-muted)]">
              Coverage Map — Not to scale
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
