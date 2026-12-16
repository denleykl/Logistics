import { business } from '@/lib/business'

/** The mark is an excavator bucket's cutting edge. */
export default function Wordmark() {
  return (
    <span className="flex items-center gap-2.5">
      <svg viewBox="0 0 28 28" className="size-7 fill-amber" aria-hidden="true"><path d="M2 2h24v15l-3 9-3-7-3 7-3-7-3 7-3-7-3 7-3-9z" /></svg>
      <span className="title text-lg">{business.name}</span>
    </span>
  )
}
