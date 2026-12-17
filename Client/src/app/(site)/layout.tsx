import { Suspense, type ReactNode } from 'react'
import Footer from '@/components/site/Footer'
import Header from '@/components/site/Header'
import QuickBar from '@/components/site/QuickBar'

export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col print:block print:min-h-0">
      <a href="#main" className="sr-only z-30 bg-amber px-4 py-2 font-semibold focus:not-sr-only focus:absolute print:hidden">Skip to content</a>
      <Header />
      <main id="main">{children}</main>
      <Footer />
      <Suspense><QuickBar /></Suspense>
    </div>
  )
}
