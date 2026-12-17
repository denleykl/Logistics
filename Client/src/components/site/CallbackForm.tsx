'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import Field from '@/components/ui/Field'
import Notice from '@/components/ui/Notice'
import { send, type RequestError } from '@/lib/request'
import { useBusiness } from './BusinessProvider'

export default function CallbackForm() {
  const { hours } = useBusiness()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<RequestError | null>(null)
  const [sent, setSent] = useState<{ name: string; phone: string } | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const doneRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    const field = error && formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
    if (!field) return
    // The site scrolls smoothly, and a scroll already under way can cancel the one focus() makes.
    field.focus({ preventScroll: true })
    field.scrollIntoView({ block: 'center', behavior: 'instant' })
  }, [error])
  useEffect(() => {
    if (sent) doneRef.current?.focus()
  }, [sent])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = Object.fromEntries(new FormData(event.currentTarget)) as Record<'name' | 'phone' | 'message' | 'website', string>
    setBusy(true)
    setError(null)
    try {
      await send('/api/inquiry', 'POST', form)
      setSent(form)
    } catch (e) {
      setError(e as RequestError)
    } finally {
      setBusy(false)
    }
  }

  if (sent) {
    return (
      <div className="border-t-4 border-amber bg-white p-6 sm:p-8">
        <h3 ref={doneRef} tabIndex={-1} className="title text-2xl outline-none">Thank you, {sent.name.trim().split(/\s+/)[0]}</h3>
        <p className="mt-3 text-lg">We have your message and will call you on <strong className="tabular whitespace-nowrap">{sent.phone}</strong>.</p>
        {hours && <p className="mt-2 text-muted">Dispatch hours: {hours}</p>}
        <button type="button" onClick={() => setSent(null)} className="link mt-6 font-semibold">Send another message</button>
      </div>
    )
  }

  const fields = error?.fields ?? {}
  return (
    <form ref={formRef} onSubmit={submit} noValidate className="space-y-5 border-t-4 border-amber bg-white p-6 sm:p-8">
      <Field label="Name" error={fields.name}><input name="name" autoComplete="name" /></Field>
      <Field label="Phone or WhatsApp" error={fields.phone}><input name="phone" type="tel" autoComplete="tel" placeholder="0712 345 678" /></Field>
      <Field label="About the job" error={fields.message}><textarea name="message" rows={3} placeholder="Drainage work in Ruiru, about two months" /></Field>
      {/* Invisible to people. Bots that fill in every field give themselves away. */}
      <div className="hidden" aria-hidden="true"><input name="website" tabIndex={-1} autoComplete="off" /></div>
      {error && Object.keys(fields).length === 0 && <Notice tone="error">{error.message}</Notice>}
      <button type="submit" disabled={busy} className="btn btn-primary w-full text-lg">{busy ? 'Sending…' : 'Ask for a callback'}</button>
      <p className="text-sm text-muted">We use your number only to talk to you about your job.</p>
    </form>
  )
}
