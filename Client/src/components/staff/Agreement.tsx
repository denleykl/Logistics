'use client'

import { useEffect, useState } from 'react'
import PrintButton from '@/components/site/PrintButton'
import TermsDocument from '@/components/site/TermsDocument'
import Notice from '@/components/ui/Notice'
import { staffSend } from '@/lib/request'
import type { Agreement as AgreementData } from '@/lib/types'

/** The newest agreement. While it is a draft it says so everywhere, on paper too, so it cannot be mistaken for the live one. */
export default function Agreement() {
  const [data, setData] = useState<AgreementData | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    staffSend<AgreementData>('terms').then((loaded) => current && setData(loaded), (e: Error) => current && setError(e.message))
    return () => {
      current = false
    }
  }, [])
  if (error) return <Notice tone="error">{error}</Notice>
  if (!data) return <p role="status" className="text-muted">Loading the agreement…</p>
  const { live, newest, isDraft, questions } = data
  return (
    <div className={`mx-auto max-w-4xl ${isDraft ? 'draft-pages' : ''}`}>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="display text-3xl sm:text-4xl">{isDraft ? 'Draft agreement' : 'Agreement'}</h1>
        <span className="print:hidden"><PrintButton fileName={`Dry-Lease Agreement ${newest.version}${isDraft ? ' DRAFT' : ''}`} /></span>
      </div>
      {isDraft ? (
        <Notice tone="warning" className="mb-6">
          <strong>Draft for advocate review. Not in force.</strong> Clients still see and accept version {live}.
          <span className="print:hidden"> Print this page for your advocate. To change the wording, edit <code className="font-semibold">Server/content/agreements/{newest.version}.md</code> and refresh. When it is approved, set <code className="font-semibold">liveAgreement: &apos;{newest.version}&apos;</code> in <code className="font-semibold">Server/content/rules.ts</code> and restart the server. That locks this wording for good, and later changes need a new version.</span>
        </Notice>
      ) : <Notice tone="success" className="mb-6">This version is live. New clients accept it when they ask for a quote.</Notice>}
      <div className="bg-white p-5 sm:p-8 print:p-0">
        {isDraft && (
          <section className="mb-8 border-b border-line pb-8">
            <h2 className="title mb-3 text-lg">Questions for the advocate</h2>
            <ol className="max-w-[70ch] list-decimal space-y-2 pl-6">{questions.map((q) => <li key={q}>{q}</li>)}</ol>
          </section>
        )}
        <TermsDocument terms={newest} draft={isDraft} />
        <section className="mt-8 border-t border-line pt-8">
          <h2 className="title mb-3 text-lg">The short version clients see first</h2>
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">{newest.summary.map((s) => <div key={s.title} className="break-inside-avoid"><dt className="font-semibold">{s.title}</dt><dd className="text-[0.9375rem] text-muted">{s.text}</dd></div>)}</dl>
        </section>
      </div>
    </div>
  )
}
