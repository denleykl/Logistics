'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import Field from '@/components/ui/Field'
import Notice from '@/components/ui/Notice'
import { send } from '@/lib/request'

export default function LoginForm() {
  const router = useRouter()
  const next = useSearchParams().get('next')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      await send('/staff-api/session', 'POST', { email: form.get('email'), password: form.get('password') })
      // Only ever return to a staff page, so a crafted link cannot send someone elsewhere after sign-in.
      router.replace(next && /^\/staff(?:[/?]|$)/.test(next) ? next : '/staff')
      router.refresh()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Email"><input name="email" type="email" required autoComplete="username" /></Field>
      <Field label="Password"><input name="password" type="password" required autoComplete="current-password" /></Field>
      {error && <Notice tone="error">{error}</Notice>}
      <button type="submit" disabled={busy} className="btn btn-primary w-full">{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  )
}
