import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = { title: 'Page not found' }

export default function NotFound() {
  return (
    <main className="mx-auto max-w-7xl px-4 py-24 sm:px-8">
      <h1 className="display text-5xl">Page not found</h1>
      <p className="mt-4 mb-8 text-lg text-muted">The address may be mistyped, or the page has moved.</p>
      <div className="flex flex-wrap gap-3"><Link href="/fleet" className="btn btn-primary">See the fleet</Link><Link href="/quote" className="btn btn-plain">Track a booking</Link></div>
    </main>
  )
}
