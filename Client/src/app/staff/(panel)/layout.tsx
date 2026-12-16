import { cookies } from 'next/headers'
import { Suspense, type ReactNode } from 'react'
import StaffShell from '@/components/staff/StaffShell'
import { SESSION_COOKIE, verifyToken } from '@/lib/session'

async function Shell({ children }: { children: ReactNode }) {
  const session = await verifyToken((await cookies()).get(SESSION_COOKIE)?.value)
  // proxy.ts has already redirected signed-out visitors.
  return session ? <StaffShell session={session}>{children}</StaffShell> : null
}

export default function PanelLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<div className="h-16 bg-ink" />}><Shell>{children}</Shell></Suspense>
}
