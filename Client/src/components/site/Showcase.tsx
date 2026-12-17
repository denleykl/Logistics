import Photo from '@/components/ui/Photo'
import type { Deployment, ShowcasePart, Testimonial, YardProof } from '@/lib/types'

// Past jobs and proof, from Server/content/showcase.ts. A part that is empty there arrives as null, and draws nothing.
const heading = 'display text-3xl sm:text-4xl'

/** How machines are kept and checked, with the paperwork to show it. */
export function Yard({ part, className }: { part: ShowcasePart<YardProof> | null | undefined; className: string }) {
  if (!part) return null
  return (
    <section id="yard" className="border-b border-line">
      <div className={className}>
        <h2 className={`${heading} max-w-[26ch]`}>{part.title}</h2>
        <ul className="mt-10 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {part.items.map((y) => (
            <li key={y.title}>
              <Photo src={y.photo} alt={y.title} />
              <div className={`border-t-4 border-amber ${y.photo ? 'pt-4' : 'pt-5'}`}>
                <h3 className="title text-xl">{y.title}</h3>
                <p className="mt-2 text-muted">{y.text}</p>
                {y.document && <p className="mt-3"><a href={y.document} target="_blank" rel="noopener" className="link font-semibold">Open the document<span className="sr-only">: {y.title}</span></a></p>}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/** Past jobs side by side. More than fit scroll sideways. */
export function Deployments({ part, className }: { part: ShowcasePart<Deployment> | null | undefined; className: string }) {
  if (!part) return null
  return (
    <section id="deployments" className="bg-white">
      <div className={className}>
        <h2 className={heading}>{part.title}</h2>
        <ul tabIndex={0} aria-label={part.title} className="-mx-4 mt-10 flex snap-x scroll-px-4 gap-6 overflow-x-auto px-4 pb-4 sm:-mx-8 sm:scroll-px-8 sm:px-8">
          {part.items.map((d, i) => (
            <li key={i} className="w-[min(20rem,78vw)] shrink-0 snap-start">
              <Photo src={d.photo} alt={`${d.title}, ${d.place}`} />
              <div className="border-t-4 border-ink pt-4">
                <h3 className="title text-lg">{d.title}</h3>
                <p className="mt-1 text-muted">{[d.place, d.period].filter(Boolean).join(', ')}</p>
                {d.machine && <p className="mt-1 font-medium">{d.machine}</p>}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

export function Testimonials({ part, className }: { part: ShowcasePart<Testimonial> | null | undefined; className: string }) {
  if (!part) return null
  return (
    <section id="clients" className="border-b border-line">
      <div className={className}>
        <h2 className={heading}>{part.title}</h2>
        <ul className={`mt-10 grid gap-x-14 gap-y-10 ${part.items.length > 1 ? 'md:grid-cols-2' : ''}`}>
          {part.items.map((t) => (
            <li key={t.quote}>
              <figure className="border-l-4 border-amber pl-6">
                <blockquote className="max-w-[55ch] text-xl">“{t.quote}”</blockquote>
                <figcaption className="mt-4"><span className="font-semibold">{t.name}</span>{(t.role || t.company) && <span className="text-muted">, {[t.role, t.company].filter(Boolean).join(', ')}</span>}</figcaption>
              </figure>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
