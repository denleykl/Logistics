import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import Link from 'next/link'
import Finance from '@/components/staff/Finance'
import Notice from '@/components/ui/Notice'
import { SESSION_COOKIE, verifyToken } from '@/lib/session'

export const metadata: Metadata = { title: 'Finance' }

export default async function FinancePage() {
  const session = await verifyToken((await cookies()).get(SESSION_COOKIE)?.value)
  if (!session || (session.role !== 'ADMIN' && session.role !== 'FINANCE')) {
    return (
      <div className="mx-auto max-w-xl py-10">
        <Notice tone="error">Finance reports are restricted to Admin and Finance accounts.</Notice>
        <p className="mt-4">
          <Link href="/staff" className="link font-semibold">Back to Bookings</Link>
        </p>
      </div>
    )
  }
  return <Finance />
}
