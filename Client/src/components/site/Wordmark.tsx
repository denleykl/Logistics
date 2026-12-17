'use client'

import { useSite } from './SiteProvider'

/** The company's mark and name. The mark is in Server/content/brand.ts. */
export default function Wordmark() {
  const { business: { name }, brand: { mark } } = useSite()
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <svg viewBox={`0 0 ${mark.size} ${mark.size}`} className="size-7 flex-none fill-amber" aria-hidden="true"><path d={mark.path} /></svg>
      <span className={`title leading-tight text-balance ${name.length > 14 ? 'text-sm lg:text-lg' : 'text-lg'}`}>{name}</span>
    </span>
  )
}
