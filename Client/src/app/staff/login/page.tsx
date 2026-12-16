import type { Metadata } from 'next'
import { Suspense } from 'react'
import Wordmark from '@/components/site/Wordmark'
import LoginForm from '@/components/staff/LoginForm'

export const metadata: Metadata = { title: 'Sign in' }

export default function LoginPage() {
  return (
    <main className="flex min-h-dvh flex-col bg-ink px-4 py-10">
      <div className="mx-auto w-full max-w-sm text-white"><Wordmark /></div>
      <div className="m-auto w-full max-w-sm border-t-8 border-amber bg-white p-7">
        <h1 className="title mb-6 text-2xl">Staff sign in</h1>
        <Suspense><LoginForm /></Suspense>
      </div>
    </main>
  )
}
