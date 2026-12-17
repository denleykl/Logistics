import type { Metadata } from 'next'
import { Suspense } from 'react'
import BookingView from '@/components/site/BookingView'
import TrackForm from '@/components/site/TrackForm'
import Notice from '@/components/ui/Notice'
import { readApi } from '@/lib/api-server'
import { readSite, usableSite } from '@/lib/site'
import type { Site, TrackedBooking } from '@/lib/types'

export const metadata: Metadata = { title: 'Your booking', robots: { index: false, follow: false } }

type Props = PageProps<'/quote/[referenceCode]'>

async function Booking({ params, searchParams }: Props) {
  const { referenceCode } = await params
  const { k } = await searchParams
  const trackingKey = typeof k === 'string' && /^[\w-]{1,64}$/.test(k) ? k : ''
  const details = readApi<Site>('/api/site')
  const { data, error } = await readApi<TrackedBooking>(`/api/quote/${encodeURIComponent(decodeURIComponent(referenceCode))}`, {
    headers: trackingKey ? { 'X-Tracking-Key': trackingKey } : {},
  })
  // Asked for now rather than taken from the kept copy, because a printed quote must carry today's contacts.
  if (data) {
    const business = usableSite((await details).data)?.business ?? (await readSite())?.business
    return business ? <BookingView booking={data} business={business} trackingKey={trackingKey} /> : null
  }
  if (error === 404) {
    return (
      <>
        <h1 className="display text-4xl">No booking with that reference</h1>
        <p className="mt-4 mb-8 max-w-[55ch] text-lg text-muted">Check the reference in your email or SMS. It looks like {(await readSite())?.business.exampleReference}.</p>
        <div className="max-w-md"><TrackForm /></div>
      </>
    )
  }
  return <Notice tone="warning">{error === 429 ? 'Too many lookups from this connection. Wait a few minutes, then refresh.' : 'We cannot load your booking right now. Refresh in a few minutes.'}</Notice>
}

export default function BookingPage(props: Props) {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-8 sm:py-14 print:max-w-none print:p-0">
      <Suspense fallback={<p role="status" className="text-muted">Loading your booking…</p>}><Booking {...props} /></Suspense>
    </div>
  )
}
