import { Suspense } from 'react'
import Sidebar from '@/components/staff/Sidebar'
import SessionTopBar from '@/components/staff/SessionTopBar'
import TopBar from '@/components/staff/TopBar'

export default function PanelLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="md:flex min-h-screen">
      <Sidebar />
      <div className="flex-1 min-w-0">
        <Suspense fallback={<TopBar email="" />}>
          <SessionTopBar />
        </Suspense>
        <main className="p-4 md:p-6">{children}</main>
      </div>
    </div>
  )
}
