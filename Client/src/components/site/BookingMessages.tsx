'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef } from 'react'
import Thread from '@/components/ui/Thread'
import { send } from '@/lib/request'
import type { Business, ThreadEntry } from '@/lib/types'

/** The client's side of the conversation, on their private page. */
export default function BookingMessages({ referenceCode, trackingKey, messages, business }: { referenceCode: string; trackingKey: string; messages: ThreadEntry[]; business: Business }) {
  const router = useRouter()
  const ref = useRef<HTMLElement>(null)
  // The link in our email ends in #messages, and this part arrives after the browser has looked for it.
  useEffect(() => {
    if (window.location.hash === '#messages') ref.current?.scrollIntoView()
  }, [])
  return (
    <section id="messages" ref={ref} aria-labelledby="messages-title" className="scroll-mt-24 bg-white p-5 sm:p-7">
      <h2 id="messages-title" className="title mb-4 text-xl">Messages</h2>
      <div className="max-w-[70ch]">
        <Thread
          entries={messages}
          nameOf={(m) => (m.author === 'CLIENT' ? 'You' : business.name)}
          empty="Nothing here yet. Every step of your booking is written down here, and so is anything you ask us."
          label="Write to us"
          hint="We answer here, and send you an email when we do."
          onSend={async (body) => {
            await send(`/api/quote/${referenceCode}/messages`, 'POST', { key: trackingKey, body })
            router.refresh()
          }}
        />
        {business.whatsappLink && !business.demoNote && <p className="mt-4 text-[0.9375rem]"><a href={business.whatsappLink} target="_blank" rel="noopener" className="link font-semibold">Ask on WhatsApp instead</a></p>}
      </div>
    </section>
  )
}
