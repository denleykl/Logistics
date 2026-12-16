'use client'

import { useRouter } from 'next/navigation'

export default function TopBar({ email }: { email: string }) {
  const router = useRouter()

  async function signOut() {
    await fetch('/staff-api/session', { method: 'DELETE' })
    router.replace('/staff/login')
    router.refresh()
  }

  return (
    <header className="flex items-center justify-end gap-4 px-4 md:px-6 h-14 bg-white border-b border-[var(--color-dash-border)]">
      <span className="text-sm text-[var(--color-dash-muted)] truncate">{email}</span>
      <button onClick={signOut} className="text-sm font-medium px-3 py-1.5 rounded-md border border-[var(--color-dash-border)] hover:bg-[var(--color-dash-bg)]">
        Sign out
      </button>
    </header>
  )
}
