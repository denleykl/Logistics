'use client'

export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto max-w-7xl px-4 py-24 sm:px-8">
      <h1 className="display text-5xl">This page did not load</h1>
      <p className="mt-4 mb-8 text-lg text-muted">Something failed on our side. Your booking is not affected.</p>
      <button type="button" onClick={retry} className="btn btn-primary">Try again</button>
    </main>
  )
}
