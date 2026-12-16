import type { Metadata } from 'next'
import TrackForm from '@/components/site/TrackForm'

export const metadata: Metadata = { title: 'Track a booking' }

export default function TrackPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-14 sm:px-8">
      <h1 className="display text-4xl sm:text-5xl">Track a booking</h1>
      <p className="mt-4 mb-8 max-w-[55ch] text-lg text-muted">See your quote, payment details and lease dates. The link in our emails and SMS opens the same page directly.</p>
      <div className="max-w-md"><TrackForm /></div>
    </div>
  )
}
