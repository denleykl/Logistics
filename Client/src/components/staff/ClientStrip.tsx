'use client'

import { useState } from 'react'
import Dash from '@/components/ui/Dash'
import { Facts } from '@/components/ui/Ledger'
import { CLIENT_TYPES, clientNames, dateTime } from '@/lib/format'
import type { BookingDetail } from '@/lib/types'
import PhoneLinks from './PhoneLinks'

/** Who to call and where the machines go, in two lines. It sits in the drawer's fixed header, so it never scrolls away. */
export default function ClientStrip({ booking: b }: { booking: BookingDetail }) {
  const [open, setOpen] = useState(false)
  const client = clientNames(b)
  return (
    <div className="text-[0.9375rem] text-ink">
      <p><span className="font-semibold">{client.main}</span>{client.contact && <span className="text-muted">, {client.contact}</span>}</p>
      <div className="mt-0.5 flex flex-wrap items-baseline gap-x-5 gap-y-0.5">
        {b.clientPhone ? <PhoneLinks phone={b.clientPhone} /> : <span className="text-muted">No phone recorded</span>}
        <span className="order-last min-w-0 basis-full [overflow-wrap:anywhere] sm:order-none sm:basis-auto">{b.siteLocation}</span>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="link font-semibold text-muted">{open ? 'Fewer details' : 'More details'}</button>
      </div>
      {open && (
        <Facts className="mt-3 border-t border-line pt-3" items={[
          ['Email', <a key="email" className="link" href={`mailto:${b.clientEmail}`}>{b.clientEmail}</a>],
          ...(b.clientType ? [['Client type', CLIENT_TYPES[b.clientType]] as [string, string]] : []),
          ['KRA PIN', b.kraPin ?? <Dash label={b.totalQuoteAmount === null || b.status === 'QUOTED' ? 'Asked when they accept' : undefined} />],
          ...(b.taxReference ? [[b.clientType === 'TAX_EXEMPT' ? 'Exemption certificate' : 'Tax or company number', b.taxReference] as [string, string]] : []),
          ['Requested', dateTime(b.createdAt)],
          ['Terms accepted', b.termsAcceptedAt ? `${dateTime(b.termsAcceptedAt)} (${b.termsVersion ?? 'version not recorded'})` : <Dash />],
        ]} />
      )}
    </div>
  )
}
