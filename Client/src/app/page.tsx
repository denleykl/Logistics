import AboutStats from '@/components/marketing/AboutStats'
import Coverage from '@/components/marketing/Coverage'
import Fleet from '@/components/marketing/Fleet'
import Footer from '@/components/marketing/Footer'
import Header from '@/components/marketing/Header'
import Hero from '@/components/marketing/Hero'
import QuoteForm from '@/components/marketing/QuoteForm'
import ServicesGrid from '@/components/marketing/ServicesGrid'
import Testimonials from '@/components/marketing/Testimonials'
import Ticker from '@/components/marketing/Ticker'

export default function Home() {
  return (
    <div className="bg-[var(--color-cream)]">
      <Header />
      <main>
        <Hero />
        <Ticker />
        <ServicesGrid />
        <Fleet />
        <Coverage />
        <AboutStats />
        <Testimonials />
        <QuoteForm />
      </main>
      <Footer />
    </div>
  )
}
