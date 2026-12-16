import Link from 'next/link'
import Wordmark from './Wordmark'

export default function Footer() {
  return (
    <footer className="mt-auto bg-ink text-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-10 sm:flex-row sm:items-end sm:justify-between sm:px-8">
        <div>
          <Wordmark />
          <p className="mt-3 max-w-sm text-faint">Monthly dry lease of commercial vehicles and plant machinery. Yard: Syokimau, Mombasa Road, Nairobi.</p>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2">
          <Link href="/#fleet" className="link">Fleet</Link>
          <Link href="/terms" className="link">Dry-Lease Agreement</Link>
          <Link href="/quote" className="link">Track a booking</Link>
        </nav>
      </div>
    </footer>
  )
}
