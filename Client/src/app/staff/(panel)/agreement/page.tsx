import type { Metadata } from 'next'
import Agreement from '@/components/staff/Agreement'

export const metadata: Metadata = { title: 'Agreement' }

export default function AgreementPage() {
  return <Agreement />
}
