import '@fontsource-variable/archivo/wdth.css'
import './globals.css'
import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'

export const metadata: Metadata = {
  title: { default: 'Logistics', template: '%s | Logistics' },
  description: 'Monthly dry lease of commercial vehicles and plant machinery in Kenya.',
}
export const viewport: Viewport = { themeColor: '#171d23', colorScheme: 'light' }

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-KE" data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  )
}
