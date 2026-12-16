import type { Metadata } from 'next'
import type { ReactNode } from 'react'

export const metadata: Metadata = { title: { default: 'Staff', template: '%s | Staff' }, robots: { index: false, follow: false } }

export default function StaffLayout({ children }: { children: ReactNode }) {
  return children
}
