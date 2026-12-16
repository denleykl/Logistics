import type { Metadata } from 'next'
import { Suspense } from 'react'
import Bookings from '@/components/staff/Bookings'

export const metadata: Metadata = { title: 'Bookings' }

export default function BookingsPage() {
  return <Suspense><Bookings /></Suspense>
}
