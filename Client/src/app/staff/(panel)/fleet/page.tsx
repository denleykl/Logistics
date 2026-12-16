import type { Metadata } from 'next'
import Fleet from '@/components/staff/Fleet'

export const metadata: Metadata = { title: 'Fleet' }

export default function FleetPage() {
  return <Fleet />
}
