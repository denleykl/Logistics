import type { Metadata } from 'next'
import { Suspense } from 'react'
import TermsDocument from '@/components/site/TermsDocument'
import Notice from '@/components/ui/Notice'
import { readApi } from '@/lib/api-server'
import type { Terms } from '@/lib/types'

export const metadata: Metadata = { title: 'Terms of hire' }

async function CurrentTerms() {
  const { data } = await readApi<Terms>('/api/quote/terms')
  return data ? <TermsDocument terms={data} /> : <Notice tone="warning">The agreement cannot be loaded right now. Refresh in a few minutes.</Notice>
}

export default function TermsPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-14 sm:px-8">
      <h1 className="display mb-3 text-4xl sm:text-5xl">Terms of hire</h1>
      <p className="mb-8 text-lg text-muted">The full Dry-Lease Agreement that applies to every booking.</p>
      <Suspense fallback={<p role="status" className="text-muted">Loading the agreement…</p>}><CurrentTerms /></Suspense>
    </div>
  )
}
