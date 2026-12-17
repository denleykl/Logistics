'use client'

import { useBusiness } from './BusinessProvider'

/** The mark is an excavator bucket's cutting edge. */
export default function Wordmark() {
  const { name } = useBusiness()
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <svg viewBox="0 0 28 28" className="size-7 flex-none fill-amber" aria-hidden="true"><path d="M2 2h24v15l-3 9-3-7-3 7-3-7-3 7-3-7-3 7-3-9z" /></svg>
      <span className={`title leading-tight text-balance ${name.length > 14 ? 'text-sm lg:text-lg' : 'text-lg'}`}>{name}</span>
    </span>
  )
}
