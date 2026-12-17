'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react'
import Field from '@/components/ui/Field'
import Notice from '@/components/ui/Notice'
import { CLIENT_TYPES, kes } from '@/lib/format'
import { RequestError, send } from '@/lib/request'
import type { Business, ClientType } from '@/lib/types'
import PhoneNumber from './PhoneNumber'

interface Props {
  referenceCode: string
  trackingKey: string
  /** The version on screen. The server refuses an answer to any other. */
  revision: number
  total: number
  withVat: boolean
  hasKraPin: boolean
  accepted: boolean
  /** False while a machine has changed and the new quote is not out yet. */
  canAccept: boolean
  business: Business
}
type Choice = 'accept' | 'decline' | 'call'

/** The three answers to a quote. There is no online way to ask for changes: those are talked through on the phone. */
export default function QuoteDecision({ referenceCode, trackingKey, revision, total, withVat, hasKraPin, accepted, canAccept, business }: Props) {
  const router = useRouter()
  const [choice, setChoice] = useState<Choice | null>(null)
  const [clientType, setClientType] = useState<ClientType>('KENYAN')
  const [values, setValues] = useState({ kraPin: '', taxReference: '', reason: '' })
  const [busy, setBusy] = useState(false)
  const [refreshing, startRefresh] = useTransition()
  const [error, setError] = useState<RequestError | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (error) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [error])

  const open = (next: Choice) => {
    setError(null)
    setChoice(choice === next ? null : next)
  }
  const set = (name: keyof typeof values) => ({ value: values[name], onChange: (e: { target: { value: string } }) => setValues((v) => ({ ...v, [name]: e.target.value })) })
  /** An exempt client never agrees to a price with VAT in it. We check the exemption first, by phone. */
  const exemptBlocked = clientType === 'TAX_EXEMPT' && withVat

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await send(`/api/quote/${referenceCode}/${choice}`, 'POST', {
        key: trackingKey,
        ...(choice === 'decline' ? { reason: values.reason } : { revision, clientType, kraPin: clientType === 'KENYAN' ? values.kraPin : '', taxReference: clientType === 'KENYAN' ? '' : values.taxReference }),
      })
      setChoice(null)
      startRefresh(() => router.refresh())
    } catch (e) {
      setError(e as RequestError)
    } finally {
      setBusy(false)
    }
  }
  const reload = () => {
    setError(null)
    setChoice(null)
    startRefresh(() => router.refresh())
  }

  const stale = error && ['QUOTE_CHANGED', 'ALREADY_ACCEPTED', 'INVALID_TRANSITION'].includes(error.code ?? '')
  const problem = error && Object.keys(error.fields).length === 0 && (
    <Notice tone="error">{error.message}{stale && <> <button type="button" onClick={reload} className="link font-semibold">Show the latest version</button></>}</Notice>
  )
  const button = (id: Choice, text: string, tone: string) => (
    <button type="button" aria-expanded={choice === id} aria-controls="quote-answer" onClick={() => open(id)} className={`btn ${tone} ${choice === id ? 'border-ink' : ''}`}>{text}</button>
  )
  const working = busy || refreshing
  return (
    <section aria-labelledby="your-answer" className="mt-6" aria-busy={working}>
      <h2 id="your-answer" className="title text-xl">{accepted ? 'Need to change something?' : 'What would you like to do?'}</h2>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {canAccept && !accepted && button('accept', 'Accept quote', 'btn-primary')}
        {button('call', 'Call for inquiry', 'btn-plain')}
        {button('decline', 'Decline', 'btn-plain')}
      </div>

      <div id="quote-answer" className="max-w-2xl">
        {choice === 'accept' && (
          <form ref={formRef} onSubmit={submit} noValidate className="mt-5 space-y-5 border-t border-line pt-5">
            <p>You are accepting a total of <strong className="tabular">{kes(total)}</strong>{withVat ? ', with VAT' : ', with no VAT'}. There is nothing to pay yet. We send you the payment details once everything on this quote is reserved for you.</p>
            <Field label="What kind of client are you?" error={error?.fields.clientType}>
              <select value={clientType} onChange={(e) => {
                setClientType(e.target.value as ClientType)
                setError(null)
              }}>{Object.entries(CLIENT_TYPES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select>
            </Field>
            {clientType === 'KENYAN' && <Field label="KRA PIN" hint={hasKraPin ? 'We already have the one you gave us. Type here only if it has changed.' : 'For your invoice. It looks like P051234567X.'} error={error?.fields.kraPin}><input autoComplete="off" autoCapitalize="characters" maxLength={14} className="uppercase" {...set('kraPin')} /></Field>}
            {clientType === 'FOREIGN' && <Field label="Tax or company number (optional)" hint="From your own country, if you would like it on the invoice." error={error?.fields.taxReference}><input autoComplete="off" maxLength={60} {...set('taxReference')} /></Field>}
            {clientType === 'TAX_EXEMPT' && !exemptBlocked && <Field label="Exemption certificate number (optional)" error={error?.fields.taxReference}><input autoComplete="off" maxLength={60} {...set('taxReference')} /></Field>}
            {exemptBlocked ? (
              <Notice tone="warning">This quote includes VAT, so please do not accept it yet. Call us, and once we have checked your exemption we will send you a quote without VAT. <button type="button" onClick={() => open('call')} className="link font-semibold">Call for inquiry</button></Notice>
            ) : (
              <>
                {problem}
                <button type="submit" disabled={working} className="btn btn-primary">{working ? 'Sending…' : `Accept ${kes(total)}`}</button>
              </>
            )}
          </form>
        )}
        {choice === 'decline' && (
          <form ref={formRef} onSubmit={submit} noValidate className="mt-5 space-y-5 border-t border-line pt-5">
            <p>This closes the booking. If only the price or the dates are wrong, call us first, because we can often change them.</p>
            <Field label="Why are you declining?" hint="A few words are enough. It helps us do better." error={error?.fields.reason}><textarea rows={2} maxLength={500} {...set('reason')} /></Field>
            {problem}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <button type="submit" disabled={working} className="btn btn-danger">{working ? 'Sending…' : 'Decline this quote'}</button>
              <button type="button" onClick={() => setChoice(null)} className="link font-semibold">Keep it open</button>
            </div>
          </form>
        )}
        {choice === 'call' && (
          <div className="mt-5 border-t border-line pt-5">
            <p>Questions, other dates, a different machine or VAT: call us and quote <strong className="tabular">{referenceCode}</strong>. If anything changes, we send you a new version to accept.</p>
            {business.phone && <p className="title mt-3 text-2xl"><PhoneNumber business={business} className={business.phoneLink ? 'link' : ''} /></p>}
            {business.demoNote && <p className="mt-1 text-sm text-muted">{business.demoNote}</p>}
            {business.hours && <p className="mt-1 text-muted">Dispatch hours: {business.hours}</p>}
            {!business.phone && business.email && <p className="mt-3">Write to us at <a className="link font-semibold" href={`mailto:${business.email}`}>{business.email}</a>.</p>}
            {business.whatsappLink && !business.demoNote && <p className="mt-3"><a href={business.whatsappLink} target="_blank" rel="noopener" className="link font-semibold">Ask on WhatsApp instead</a></p>}
          </div>
        )}
      </div>
    </section>
  )
}
