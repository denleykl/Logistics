'use client'

import Link from 'next/link'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import Dialog from '@/components/ui/Dialog'
import Field from '@/components/ui/Field'
import { Ledger, LedgerRow } from '@/components/ui/Ledger'
import Notice from '@/components/ui/Notice'
import { isoDay, kes, months } from '@/lib/format'
import { RequestError, send } from '@/lib/request'
import type { CatalogItem, Terms } from '@/lib/types'
import TermsDocument from './TermsDocument'

const EMPTY = { clientName: '', companyName: '', kraPin: '', clientEmail: '', clientPhone: '', siteLocation: '', startDate: '', durationMonths: 1 }
type Form = typeof EMPTY

interface Props {
  item: CatalogItem
  terms: Terms
  onClose: () => void
}

export default function QuoteDialog({ item, terms, onClose }: Props) {
  const [form, setForm] = useState<Form>(EMPTY)
  const [accepted, setAccepted] = useState(false)
  const [readingTerms, setReadingTerms] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<RequestError | null>(null)
  const [result, setResult] = useState<{ referenceCode: string; trackingKey: string } | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const [today] = useState(() => isoDay(new Date()))

  // Take the person to the first field the API refused.
  useEffect(() => {
    if (error) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [error])

  const set = (key: keyof Form) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: key === 'durationMonths' ? Number(e.target.value) : e.target.value })),
  })
  const fieldError = (key: string) => error?.fields[key]

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      setResult(await send('/api/quote', 'POST', { ...form, fleetItemId: item.id, termsAccepted: accepted, termsVersion: terms.version }))
    } catch (e) {
      setError(e as RequestError)
    } finally {
      setBusy(false)
    }
  }

  if (result) {
    return (
      <Dialog title="Thank you. We have your request" onClose={onClose} variant="narrow">
        <p>Your booking reference is</p>
        <p className="display tabular my-2 text-4xl">{result.referenceCode}</p>
        <p className="text-muted">We have also sent it to {form.clientEmail} and {form.clientPhone}. Next, we work out transport to {form.siteLocation} and send you the full price.</p>
        <Notice className="mt-5">There is nothing to pay now. Once you are happy with the quote, tell us and we will reserve the {item.name} for you. Until then it stays open to others.</Notice>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href={`/quote/${result.referenceCode}?k=${result.trackingKey}`} className="btn btn-primary">Follow this request</Link>
          <button type="button" onClick={onClose} className="btn btn-plain">Back to the fleet</button>
        </div>
      </Dialog>
    )
  }

  return (
    <Dialog title={`Get a quote for the ${item.name}`} description={<>{kes(item.monthlyRateKes)} a month. <span className="plate text-xs">{item.registrationOrAssetCode}</span></>} onClose={onClose}>
      <form ref={formRef} onSubmit={submit} noValidate className="space-y-8">
        <p className="text-lg">Sending this is free. You pay only after you have seen the full price and we have reserved the machine.</p>
        <fieldset className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
          <legend className="title mb-3 text-lg">About the job</legend>
          <Field label="How long do you need it?" error={fieldError('durationMonths')}>
            <select {...set('durationMonths')}>{Array.from({ length: 36 }, (_, i) => <option key={i} value={i + 1}>{months(i + 1)}</option>)}</select>
          </Field>
          <Field label="When would you like it?" error={fieldError('startDate')}><input type="date" min={today} {...set('startDate')} /></Field>
          <Field label="Where is the site?" hint="Town and county. A landmark helps too." error={fieldError('siteLocation')} className="sm:col-span-2">
            <input autoComplete="off" placeholder="Ruiru, Kiambu County" {...set('siteLocation')} />
          </Field>
        </fieldset>

        <fieldset className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
          <legend className="title mb-3 text-lg">About you</legend>
          <Field label="Your name" error={fieldError('clientName')}><input autoComplete="name" {...set('clientName')} /></Field>
          <Field label="Company name" error={fieldError('companyName')}><input autoComplete="organization" {...set('companyName')} /></Field>
          <Field label="Phone" hint="We will text you updates here." error={fieldError('clientPhone')}><input type="tel" autoComplete="tel" placeholder="0712 345 678" {...set('clientPhone')} /></Field>
          <Field label="Email" error={fieldError('clientEmail')}><input type="email" autoComplete="email" {...set('clientEmail')} /></Field>
          <Field label="KRA PIN" hint="We need this for your invoice. It looks like P051234567X." error={fieldError('kraPin')}><input autoComplete="off" autoCapitalize="characters" maxLength={14} className="uppercase" {...set('kraPin')} /></Field>
        </fieldset>

        <section aria-labelledby="estimate" className="bg-paper px-5 py-4">
          <h3 id="estimate" className="title text-lg">What it should cost</h3>
          <Ledger className="mt-1">
            <LedgerRow label={`${months(form.durationMonths)} × ${kes(item.monthlyRateKes)}`} value={kes(item.monthlyRateKes * form.durationMonths)} />
            <LedgerRow label="Transport to site" value={item.estimatedMobilizationKes ? `from ${kes(item.estimatedMobilizationKes)}` : 'In your quote'} />
          </Ledger>
          <p className="mt-2 text-sm text-muted">Your quote will show the exact transport cost, and VAT if it applies.</p>
        </section>

        <section aria-labelledby="terms-summary">
          <h3 id="terms-summary" className="title text-lg">What to expect, in plain words</h3>
          <dl className="mt-3 grid gap-x-8 gap-y-4 sm:grid-cols-2">
            {terms.summary.map((t) => (
              <div key={t.title}>
                <dt className="font-semibold">{t.title}</dt>
                <dd className="text-[0.9375rem] text-muted">{t.text}</dd>
              </div>
            ))}
          </dl>
          <button type="button" onClick={() => setReadingTerms(true)} className="link mt-4 font-semibold">Read the full Dry-Lease Agreement</button>

          <label className={`mt-5 flex items-start gap-3 border-[1.5px] p-4 ${fieldError('termsAccepted') ? 'border-red bg-red-wash' : 'border-ink'}`}>
            <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} aria-invalid={Boolean(fieldError('termsAccepted'))} className="mt-0.5 size-5 shrink-0 accent-ink" />
            <span className="font-semibold">I have read and accept the Dry-Lease Terms & Conditions</span>
          </label>
          {fieldError('termsAccepted') && <p className="mt-1.5 text-sm font-medium text-red">{fieldError('termsAccepted')}</p>}
        </section>

        {error && <Notice tone="error">{Object.keys(error.fields).length > 1 ? `Almost there. ${Object.keys(error.fields).length} answers above need another look.` : error.message}</Notice>}
        <button type="submit" disabled={busy || !accepted} className="btn btn-primary w-full text-lg">{busy ? 'Sending request…' : 'Request quote'}</button>
        {!accepted && <p className="-mt-5 text-center text-sm text-muted">Tick the box above when you have read the terms.</p>}
      </form>

      {readingTerms && (
        <Dialog title="Dry-Lease Agreement" onClose={() => setReadingTerms(false)}>
          <TermsDocument terms={terms} headingLevel="h3" />
          <button type="button" onClick={() => setReadingTerms(false)} className="btn btn-dark mt-8">Back to my request</button>
        </Dialog>
      )}
    </Dialog>
  )
}
