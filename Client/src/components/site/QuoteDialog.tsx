'use client'

import Link from 'next/link'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import Dialog from '@/components/ui/Dialog'
import Field from '@/components/ui/Field'
import { Ledger, LedgerRow } from '@/components/ui/Ledger'
import Notice from '@/components/ui/Notice'
import { capitalise, isoDay, kes, months } from '@/lib/format'
import { previewQuote } from '@/lib/pricing'
import { quoteDraft, quoteList, type Client, type Dates } from '@/lib/quote-list'
import { RequestError, send } from '@/lib/request'
import type { CatalogItem, Site, Terms } from '@/lib/types'
import TermsDocument from './TermsDocument'

/** The numbers our SMS reach: 0712..., 0110..., +254712... */
const KENYAN_PHONE = /^(?:\+?254|0)?[17]\d{8}$/

interface Props {
  machines: CatalogItem[]
  terms: Terms
  site: Site
  onClose: () => void
}

/** One request for one or several machines. Each has its own dates; everything else is asked once. */
export default function QuoteDialog({ machines, terms, site, onClose }: Props) {
  const { rules: limits, delivery } = site
  const { client, dates } = quoteDraft.use()
  const [accepted, setAccepted] = useState(false)
  const [readingTerms, setReadingTerms] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<RequestError | null>(null)
  const [result, setResult] = useState<{ referenceCode: string; trackingKey: string; what: string; client: Client } | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const [today] = useState(() => isoDay(new Date()))

  // Take the person to the first field the API refused.
  useEffect(() => {
    if (error) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [error])

  // In an effect, so the thank-you is already on screen when the machines go.
  useEffect(() => {
    if (!result) return
    quoteList.clear()
    quoteDraft.clear()
  }, [result])

  const set = (key: keyof Client) => ({
    value: client[key],
    onChange: (e: { target: { value: string } }) => quoteDraft.setClient({ [key]: e.target.value }),
  })
  const noDates: Dates = { startDate: '', durationMonths: limits.minHireMonths }
  const datesOf = (id: string): Dates => {
    const { startDate, durationMonths } = dates[id] ?? noDates
    // A draft can be left open overnight, or be older than a change of rules.
    return { startDate: startDate < today ? '' : startDate, durationMonths: Math.min(limits.maxHireMonths, Math.max(limits.minHireMonths, durationMonths)) }
  }
  const setDatesOf = (id: string, change: Partial<Dates>) => quoteDraft.setDates({ [id]: { ...datesOf(id), ...change } })
  const fieldError = (key: string) => error?.fields[key]

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const sent = await send<{ referenceCode: string; trackingKey: string }>('/api/quote', 'POST', {
        ...client,
        items: machines.map((m) => ({ fleetItemId: m.id, ...datesOf(m.id) })),
        termsAccepted: accepted,
        termsVersion: terms.version,
      })
      setResult({ ...sent, client, what: machines.length === 1 ? `the ${machines[0].name}` : `all ${machines.length} machines` })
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
        <p className="text-muted">We have also sent it to {result.client.clientEmail}{KENYAN_PHONE.test(result.client.clientPhone.replace(/[\s\-()]/g, '')) && ` and ${result.client.clientPhone}`}. Next, we work out delivery to {result.client.siteLocation} and send you the full price.</p>
        <Notice className="mt-5">There is nothing to pay now. Once you accept the quote, we will reserve {result.what} for you. Until then, other people can still book {result.what.startsWith('all') ? 'them' : 'it'}.</Notice>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href={`/quote/${result.referenceCode}?k=${result.trackingKey}`} className="btn btn-primary">Follow this request</Link>
          <button type="button" onClick={onClose} className="btn btn-plain">Back to the fleet</button>
        </div>
      </Dialog>
    )
  }

  if (!machines.length) return null
  const several = machines.length > 1
  const [first] = machines
  const firstDates = datesOf(first.id)
  const canCopyDates = several && firstDates.startDate && machines.some((m) => datesOf(m.id).startDate !== firstDates.startDate || datesOf(m.id).durationMonths !== firstDates.durationMonths)
  const estimate = previewQuote(machines.map((m) => ({ monthlyRate: m.monthlyRateKes, months: datesOf(m.id).durationMonths, mobilizationFee: m.estimatedMobilizationKes })), null)
  const transportKnown = machines.every((m) => m.estimatedMobilizationKes > 0)

  return (
    <Dialog
      title={several ? `Get a quote for ${machines.length} machines` : `Get a quote for the ${first.name}`}
      description={several ? 'One request and one reference for all of them.' : <>{kes(first.monthlyRateKes)} a month. <span className="plate text-xs">{first.registrationOrAssetCode}</span></>}
      onClose={onClose}
    >
      <form ref={formRef} onSubmit={submit} noValidate className="space-y-8">
        <p className="text-lg">Sending this is free. You pay only after you have seen the full price and we have reserved {several ? 'your machines' : 'the machine'}.</p>
        <section aria-labelledby="about-job">
          <h3 id="about-job" className="title mb-3 text-lg">{several ? 'Your machines' : 'About the job'}</h3>
          <ul className={several ? 'mb-5 border-t border-line' : 'mb-4'}>
            {machines.map((m, i) => {
              const gone = fieldError(`items.${i}.fleetItemId`)
              return (
                <li key={m.id} role="group" aria-label={`${m.name}, ${m.registrationOrAssetCode}`} className={several ? 'border-b border-line py-4' : ''}>
                  {several && (
                    <div className="mb-3 flex items-start justify-between gap-4">
                      <p><span className="font-semibold">{m.name}</span> <span className="plate ml-1 text-xs">{m.registrationOrAssetCode}</span><br /><span className="tabular text-[0.9375rem] text-muted">{kes(m.monthlyRateKes)} a month</span>{gone && <><br /><span className="text-[0.9375rem] font-semibold text-red">{gone}</span></>}</p>
                      <button type="button" className="link text-[0.9375rem] font-semibold" onClick={() => {
                        setError(null) // Messages are numbered by position, which has just changed.
                        quoteList.remove(m.id)
                      }}>Remove<span className="sr-only"> {m.name}, {m.registrationOrAssetCode}</span></button>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-x-5 gap-y-4">
                    <Field label={several ? 'Start date' : 'When would you like it?'} error={fieldError(`items.${i}.startDate`)}>
                      <input type="date" min={today} value={datesOf(m.id).startDate} onChange={(e) => setDatesOf(m.id, { startDate: e.target.value })} />
                    </Field>
                    <Field label={several ? 'For how long' : 'How long do you need it?'} error={fieldError(`items.${i}.durationMonths`)}>
                      <select value={datesOf(m.id).durationMonths} onChange={(e) => setDatesOf(m.id, { durationMonths: Number(e.target.value) })}>{Array.from({ length: limits.maxHireMonths - limits.minHireMonths + 1 }, (_, n) => limits.minHireMonths + n).map((n) => <option key={n} value={n}>{months(n)}</option>)}</select>
                    </Field>
                  </div>
                  {i === 0 && canCopyDates && <button type="button" className="link mt-3 text-[0.9375rem] font-semibold" onClick={() => quoteDraft.setDates(Object.fromEntries(machines.map((other) => [other.id, firstDates])))}>Use these dates for every machine</button>}
                </li>
              )
            })}
          </ul>
          <Field label={several ? 'Where is the site? We deliver them all here' : 'Where is the site?'} hint="Town and county. A landmark helps too." error={fieldError('siteLocation')}>
            <input autoComplete="off" placeholder="Ruiru, Kiambu County" {...set('siteLocation')} />
          </Field>
        </section>

        <fieldset className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
          <legend className="title mb-3 text-lg">About you</legend>
          <Field label="Your name" error={fieldError('clientName')}><input autoComplete="name" {...set('clientName')} /></Field>
          <Field label="Company name" error={fieldError('companyName')}><input autoComplete="organization" {...set('companyName')} /></Field>
          <Field label="Phone" hint={client.clientPhone.trim().startsWith('+') && !client.clientPhone.trim().startsWith('+254') ? 'We will send your updates by email. Our texts reach Kenyan numbers only.' : 'We will text you updates here. Outside Kenya? Start with + and your country code.'} error={fieldError('clientPhone')}><input type="tel" autoComplete="tel" placeholder="0712 345 678" {...set('clientPhone')} /></Field>
          <Field label="Email" error={fieldError('clientEmail')}><input type="email" autoComplete="email" {...set('clientEmail')} /></Field>
        </fieldset>

        <section aria-labelledby="estimate" className="bg-paper px-5 py-4">
          <h3 id="estimate" className="title text-lg">What it should cost</h3>
          <Ledger className="mt-1">
            {machines.map((m) => {
              const { durationMonths } = datesOf(m.id)
              return <LedgerRow key={m.id} label={`${several ? `${m.name}, ` : ''}${months(durationMonths)} × ${kes(m.monthlyRateKes)}`} value={kes(m.monthlyRateKes * durationMonths)} />
            })}
            <LedgerRow label={`${several ? capitalise(delivery.term) : first.deliveryLabel} to site`} value={transportKnown ? `from ${kes(estimate.transport)}` : 'In your quote'} />
            {several && <LedgerRow strong label="Estimate" value={`from ${kes(estimate.total)}`} />}
          </Ledger>
          <p className="mt-2 text-sm text-muted">Your quote will show the exact delivery cost, and VAT if it applies.{delivery.note && ` ${delivery.note}`}</p>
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

        {error && <Notice tone="error">{error.code === 'INVALID' && Object.keys(error.fields).length > 1 ? `Almost there. ${Object.keys(error.fields).length} answers above need another look.` : error.message}</Notice>}
        <button type="submit" disabled={busy || !accepted} className="btn btn-primary w-full text-lg">{busy ? 'Sending request…' : several ? `Request quote for ${machines.length} machines` : 'Request quote'}</button>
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
