import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import Link from 'next/link'
import Team from '@/components/staff/Team'
import Notice from '@/components/ui/Notice'
import { SESSION_COOKIE, verifyToken } from '@/lib/session'

export const metadata: Metadata = { title: 'Team' }

export default async function TeamPage() {
  const session = await verifyToken((await cookies()).get(SESSION_COOKIE)?.value)
  if (!session || session.role !== 'ADMIN') {
    return (
      <div className="mx-auto max-w-xl py-10">
        <Notice tone="error">Team management is restricted to Admin accounts.</Notice>
        <p className="mt-4">
          <Link href="/staff" className="link font-semibold">Back to Bookings</Link>
        </p>
      </div>
    )
  }
  return <Team />
}
