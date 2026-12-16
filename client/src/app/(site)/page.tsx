import type { Metadata } from 'next'
import Header from '@/components/marketing/Header'
import Hero from '@/components/marketing/Hero'
import Ticker from '@/components/marketing/Ticker'
import ServicesGrid from '@/components/marketing/ServicesGrid'
import AboutStats from '@/components/marketing/AboutStats'
import Fleet from '@/components/marketing/Fleet'
import Coverage from '@/components/marketing/Coverage'
import Testimonials from '@/components/marketing/Testimonials'
import QuoteForm from '@/components/marketing/QuoteForm'
import Footer from '@/components/marketing/Footer'

export const metadata: Metadata = {
  title: 'Logistics — Regional Freight, Delivery & Warehousing',
  description:
    'Local-rooted, professionally run freight and delivery serving the metro and surrounding region. Request a quote today.',
  openGraph: {
    title: 'Logistics — Regional Freight & Delivery',
    description: 'Freight, parcels, and peace of mind across the metro and surrounding region.',
    type: 'website',
  },
}

export default function Home() {
  return (
    <div className="min-h-screen">
      <Header />
      <Hero />
      <Ticker />
      <ServicesGrid />
      <AboutStats />
      <Fleet />
      <Coverage />
      <Testimonials />
      <QuoteForm />
      <Footer />
    </div>
  )
}
