import '@fontsource-variable/archivo/wdth.css'
import './globals.css'
import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import { business } from '@/lib/business'

export const metadata: Metadata = {
  title: { default: business.name, template: `%s | ${business.name}` },
  description: 'Plant machinery and commercial vehicles for hire by the month, across Kenya.',
}
export const viewport: Viewport = { themeColor: '#171d23', colorScheme: 'light' }

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-KE" data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  )
}
