import '@fontsource-variable/archivo/wdth.css'
import './globals.css'
import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import BusinessProvider from '@/components/site/BusinessProvider'
import { readBusiness } from '@/lib/site'

export async function generateMetadata(): Promise<Metadata> {
  const { name } = await readBusiness()
  return { title: { default: name, template: `%s | ${name}` }, description: 'Plant machinery and commercial vehicles for hire by the month, across Kenya.' }
}
export const viewport: Viewport = { themeColor: '#171d23', colorScheme: 'light' }

export default async function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-KE" data-scroll-behavior="smooth">
      <body><BusinessProvider business={await readBusiness()}>{children}</BusinessProvider></body>
    </html>
  )
}
