import '@fontsource-variable/archivo/wdth.css'
import './globals.css'
import type { Metadata, Viewport } from 'next'
import type { CSSProperties, ReactNode } from 'react'
import NotReady from '@/components/site/NotReady'
import SiteProvider from '@/components/site/SiteProvider'
import { readSite } from '@/lib/site'

export async function generateMetadata(): Promise<Metadata> {
  const site = await readSite()
  if (!site) return { title: 'Starting up', robots: { index: false } }
  const { name } = site.business
  return { title: { default: name, template: `%s | ${name}` }, description: site.copy.tagline }
}
export async function generateViewport(): Promise<Viewport> {
  const site = await readSite()
  return { colorScheme: 'light', ...(site ? { themeColor: site.brand.colours.ink } : {}) }
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const site = await readSite()
  // The colours in Server/content/brand.ts, as --brand-accent, --brand-ink and so on. globals.css builds on them.
  const colours = Object.fromEntries(Object.entries(site?.brand.colours ?? {}).map(([name, value]) => [`--brand-${name}`, value])) as CSSProperties
  return (
    <html lang="en-KE" data-scroll-behavior="smooth" style={colours}>
      <body>{site ? <SiteProvider site={site}>{children}</SiteProvider> : <NotReady />}</body>
    </html>
  )
}
