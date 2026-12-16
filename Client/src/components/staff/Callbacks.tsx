'use client'

import { useCallback, useEffect, useState } from 'react'
import Notice from '@/components/ui/Notice'
import { dateTime } from '@/lib/format'
import { staffSend } from '@/lib/request'
import type { InquiryList } from '@/lib/types'
import PhoneLinks from './PhoneLinks'
import { useAction } from './useAction'

export default function Callbacks() {
  const [view, setView] = useState<'open' | 'handled'>('open')
  const [list, setList] = useState<(InquiryList & { view: string }) | null>(null)
  const [loadError, setLoadError] = useState('')
  const { busy, run, formError } = useAction()

  const load = useCallback(async () => {
    try {
      setList({ ...(await staffSend<InquiryList>(`inquiries?view=${view}`)), view })
      setLoadError('')
    } catch (e) {
      setLoadError((e as Error).message)
    }
  }, [view])
  useEffect(() => {
    const first = setTimeout(load, 0)
    const timer = setInterval(load, 30_000)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [load])

  const ready = list?.view === view ? list : null
  return (
    <>
      <h1 className="display mb-5 text-3xl">Callbacks</h1>
      <div role="group" aria-label="Show callbacks" className="mb-5 flex gap-2">
        <button type="button" aria-pressed={view === 'open'} onClick={() => setView('open')} className="chip">To call <span className="tabular font-medium">{list?.open ?? ''}</span></button>
        <button type="button" aria-pressed={view === 'handled'} onClick={() => setView('handled')} className="chip">Done</button>
      </div>
      {(loadError || formError) && <Notice tone="error" className="mb-5">{loadError || formError}</Notice>}
      {!ready && !loadError && <p role="status" className="py-10 text-muted">Loading callbacks…</p>}
      {ready?.items.length === 0 && (
        <div className="bg-white px-6 py-14 text-center">
          <p className="title text-lg">{view === 'open' ? 'Nobody is waiting for a call' : 'No calls marked as done yet'}</p>
          <p className="mt-1 text-muted">Callback requests from the homepage appear here, longest wait first.</p>
        </div>
      )}
      {ready && ready.items.length > 0 && (
        <ul className="divide-y divide-line bg-white">
          {ready.items.map((i) => (
            <li key={i.id} className="grid gap-x-8 gap-y-3 p-5 lg:grid-cols-[17rem_1fr_auto]">
              <div>
                <p className="text-lg font-bold [overflow-wrap:anywhere]">{i.name}</p>
                <PhoneLinks phone={i.phone} />
              </div>
              <div>
                <p className="max-w-[70ch] whitespace-pre-line [overflow-wrap:anywhere]">{i.message}</p>
                <p className="tabular mt-1 text-sm text-muted">Asked {dateTime(i.createdAt)}{i.handledAt && `. Called ${dateTime(i.handledAt)}${i.handledBy ? ` by ${i.handledBy.name}` : ''}`}</p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(async () => {
                  await staffSend(`inquiries/${i.id}`, 'PATCH', { handled: view === 'open' })
                  window.dispatchEvent(new Event('callbacks-changed'))
                  await load()
                })}
                className="btn btn-plain btn-sm justify-self-start"
              >
                {view === 'open' ? 'Mark as called' : 'Move back to To call'}<span className="sr-only">: {i.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
