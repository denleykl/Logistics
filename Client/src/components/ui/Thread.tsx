'use client'

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { dateTime } from '@/lib/format'
import { RequestError } from '@/lib/request'
import type { ThreadEntry } from '@/lib/types'
import Field from './Field'
import Notice from './Notice'

interface Props {
  entries: ThreadEntry[]
  /** What to call each side, seen from whoever is reading. */
  nameOf: (entry: ThreadEntry) => string
  /** Shown while there is nothing yet. */
  empty: string
  label: string
  hint: ReactNode
  /** How many of the newest entries to show. The rest are one press away. */
  shown?: number
  /** Keeps the text box behind a button, for places where writing is the exception. */
  folded?: boolean
  onSend: (body: string) => Promise<void>
}

/** The conversation on a booking: typed messages, and the steps the system writes down by itself. Used by the client and by staff. */
export default function Thread({ entries, nameOf, empty, label, hint, shown = 5, folded = false, onSend }: Props) {
  const [all, setAll] = useState(false)
  const [writing, setWriting] = useState(false)
  const [body, setBody] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState<RequestError | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (error?.fields.body) formRef.current?.querySelector('textarea')?.focus()
  }, [error])

  async function submit(event: FormEvent) {
    event.preventDefault()
    setState('sending')
    setError(null)
    try {
      await onSend(body)
      setBody('')
      setState('sent')
      setWriting(false)
    } catch (e) {
      setError(e instanceof RequestError ? e : new RequestError('Something went wrong. Try again.', 0))
      setState('idle')
    }
  }

  const hidden = all ? 0 : Math.max(0, entries.length - shown)
  // The version matters only once there has been more than one.
  const several = entries.some((e) => (e.revision ?? 1) > 1)
  return (
    <>
      {entries.length === 0 && <p className="text-muted">{empty}</p>}
      {hidden > 0 && <button type="button" onClick={() => setAll(true)} className="link mb-3 font-semibold">Show {hidden} earlier {hidden === 1 ? 'entry' : 'entries'}</button>}
      <ol className="space-y-4">
        {entries.slice(hidden).map((e) => (
          <li key={e.id} className={`border-l-4 pl-4 ${e.author === 'SYSTEM' ? 'border-line' : e.author === 'CLIENT' ? 'border-amber' : 'border-ink'}`}>
            <p className="tabular text-sm text-muted">
              {e.author !== 'SYSTEM' && <span className="font-semibold text-ink">{nameOf(e)}, </span>}
              {dateTime(e.createdAt)}
              {e.author !== 'SYSTEM' && several && e.revision && `, about version ${e.revision}`}
            </p>
            <p className={`whitespace-pre-line [overflow-wrap:anywhere] ${e.author === 'SYSTEM' ? 'text-[0.9375rem] text-muted' : ''}`}>{e.body.replaceAll('KES ', 'KES\u00a0')}</p>
          </li>
        ))}
      </ol>
      {folded && !writing ? (
        <p className={`flex flex-wrap items-baseline gap-x-4 ${entries.length ? 'mt-4' : 'mt-2'}`}>
          <button type="button" onClick={() => {
            setWriting(true)
            setState('idle')
          }} className="link font-semibold">+ {label}</button>
          <span role="status" className="font-medium text-emerald">{state === 'sent' ? 'Sent.' : ''}</span>
        </p>
      ) : <form ref={formRef} onSubmit={submit} noValidate className={entries.length ? 'mt-5' : 'mt-4'}>
        <Field label={label} hint={hint} error={error?.fields.body}>
          <textarea rows={3} autoFocus={writing} maxLength={2000} value={body} onChange={(e) => {
            setBody(e.target.value)
            if (state === 'sent') setState('idle')
          }} />
        </Field>
        {error && !error.fields.body && <Notice tone="error" className="mt-3">{error.message}</Notice>}
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <button type="submit" disabled={state === 'sending'} className="btn btn-dark">{state === 'sending' ? 'Sending…' : 'Send message'}</button>
          <p role="status" className="font-medium text-emerald">{state === 'sent' ? 'Sent.' : ''}</p>
        </div>
      </form>}
    </>
  )
}
