import type { ReactNode } from 'react'

const TONES = { error: 'bg-red-wash border-red', warning: 'bg-amber-wash border-amber', success: 'bg-emerald-wash border-emerald', info: 'bg-fog border-faint' }

export default function Notice({ tone = 'info', children, className = '' }: { tone?: keyof typeof TONES; children: ReactNode; className?: string }) {
  return (
    <div role={tone === 'error' ? 'alert' : undefined} className={`border-l-4 px-4 py-3 text-[0.9375rem] ${TONES[tone]} ${className}`}>
      {children}
    </div>
  )
}
