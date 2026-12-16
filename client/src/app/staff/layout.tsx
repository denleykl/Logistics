import type { Metadata } from 'next'

// Keep every staff page out of search engines. (Deliberately NOT listed in robots.txt —
// that file is public and would advertise the path.)
export const metadata: Metadata = {
  title: 'Staff',
  robots: { index: false, follow: false, nocache: true },
}

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-[var(--color-dash-bg)] text-[var(--color-dash-text)]">{children}</div>
}
