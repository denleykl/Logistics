'use client'

import { useState, FormEvent } from 'react'
import { useRouter } from 'next/navigation'

export default function StaffLogin() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/staff-api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error ?? 'Sign in failed.')
        return
      }
      router.replace('/staff')
      router.refresh()
    } catch {
      setError('Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const field =
    'w-full px-3 py-2.5 text-sm bg-white border border-[var(--color-dash-border)] rounded-md outline-none focus:border-[var(--color-dash-accent)] focus:ring-2 focus:ring-[var(--color-dash-accent)]/20'

  return (
    <main className="min-h-screen flex items-center justify-center px-4">
      <form onSubmit={onSubmit} className="w-full max-w-sm bg-white border border-[var(--color-dash-border)] rounded-xl p-8 space-y-5 shadow-sm">
        <div>
          <h1 className="text-xl font-semibold">Staff sign in</h1>
          <p className="text-sm text-[var(--color-dash-muted)] mt-1">Authorised personnel only.</p>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="email" className="text-xs font-medium">Email</label>
          <input id="email" type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="password" className="text-xs font-medium">Password</label>
          <input id="password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={field} />
        </div>
        {error && <p role="alert" className="text-sm text-[var(--color-status-danger)]">{error}</p>}
        <button type="submit" disabled={busy} className="w-full py-2.5 text-sm font-semibold rounded-md bg-[var(--color-dash-accent)] text-white hover:brightness-95 disabled:opacity-60 transition">
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </main>
  )
}
