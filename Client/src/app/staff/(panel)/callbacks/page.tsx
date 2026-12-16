import type { Metadata } from 'next'
import Callbacks from '@/components/staff/Callbacks'

export const metadata: Metadata = { title: 'Callbacks' }

export default function CallbacksPage() {
  return <Callbacks />
}
