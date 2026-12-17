'use client'

import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import Field from '@/components/ui/Field'
import Notice from '@/components/ui/Notice'
import { send } from '@/lib/request'
import { useBusiness } from './BusinessProvider'

/** Exchanges a reference and the phone or email on the booking for its private link. */
export default function TrackForm({ referenceCode: known }: { referenceCode?: string }) {
  const router = useRouter()
  const { exampleReference } = useBusiness()
  const [reference, setReference] = useState(known ?? '')
  const [contact, setContact] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const code = reference.trim().toUpperCase()
    setBusy(true)
    setError('')
    try {
      const { trackingKey } = await send<{ trackingKey: string }>(`/api/quote/${encodeURIComponent(code)}/verify`, 'POST', { contact })
      router.push(`/quote/${encodeURIComponent(code)}?k=${trackingKey}`)
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {!known && (
        <Field label="Booking reference" hint={`It looks like ${exampleReference}.`}>
          <input required autoComplete="off" value={reference} onChange={(e) => setReference(e.target.value)} className="uppercase" />
        </Field>
      )}
      <Field label="Phone or email on the booking"><input required autoComplete="email" value={contact} onChange={(e) => setContact(e.target.value)} /></Field>
      {error && <Notice tone="error">{error}</Notice>}
      <button type="submit" disabled={busy} className="btn btn-primary">{busy ? 'Checking…' : 'Open booking'}</button>
    </form>
  )
}
