'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import Dialog from '@/components/ui/Dialog'
import Field from '@/components/ui/Field'
import Notice from '@/components/ui/Notice'
import { Pill } from '@/components/ui/StatusPill'
import { CATEGORIES, date, kes, meter } from '@/lib/format'
import { staffSend } from '@/lib/request'
import type { FleetListItem } from '@/lib/types'
import FleetForm from './FleetForm'
import { useAction } from './useAction'

const WARN_DAYS = 30

/** Red once expired, amber within 30 days. */
function Expiry({ value, now }: { value: string | null; now: number }) {
  if (!value) return <span className="text-muted">Not recorded</span>
  const days = Math.ceil((new Date(value).getTime() - now) / 86_400_000)
  return <span className={days < 0 ? 'font-semibold text-red' : days <= WARN_DAYS ? 'font-semibold text-amber-text' : ''}>{date(value)}{days < 0 ? ', expired' : days <= WARN_DAYS ? `, ${days} days left` : ''}</span>
}

function BlacklistDialog({ item, onClose, onDone }: { item: FleetListItem; onClose: () => void; onDone: () => Promise<void> }) {
  const { busy, run, fieldErrors, formError } = useAction()
  const [reason, setReason] = useState('')
  return (
    <Dialog variant="narrow" title={`Take ${item.name} off the catalog`} description={<span className="plate text-xs">{item.registrationOrAssetCode}</span>} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          await staffSend(`fleet/${item.id}/blacklist`, 'POST', { reason })
          await onDone()
        })
      }}>
        <p className="text-muted">Clients will not see it until you clear it. Bookings already quoted on it cannot be approved.</p>
        <Field label="Reason" error={fieldErrors.reason}><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="500-hour service due" /></Field>
        {formError && <Notice tone="error">{formError}</Notice>}
        <button type="submit" disabled={busy} className="btn btn-danger">{busy ? 'Saving…' : 'Blacklist unit'}</button>
      </form>
    </Dialog>
  )
}

export default function Fleet() {
  const [items, setItems] = useState<FleetListItem[] | null>(null)
  const [now, setNow] = useState(0)
  const [loadError, setLoadError] = useState('')
  const [editing, setEditing] = useState<FleetListItem | 'new' | null>(null)
  const [blacklisting, setBlacklisting] = useState<FleetListItem | null>(null)
  const { busy, run, formError } = useAction()

  const load = useCallback(async () => {
    try {
      setItems(await staffSend<FleetListItem[]>('fleet'))
      setNow(Date.now())
      setLoadError('')
    } catch (e) {
      setLoadError((e as Error).message)
    }
  }, [])
  useEffect(() => {
    const first = setTimeout(load, 0)
    return () => clearTimeout(first)
  }, [load])

  const finish = async () => {
    setEditing(null)
    setBlacklisting(null)
    await load()
  }
  const summary = items && [
    [items.filter((i) => !i.isBlacklisted && !i.lockedBy).length, 'available'],
    [items.filter((i) => i.lockedBy).length, 'leased or reserved'],
    [items.filter((i) => i.isBlacklisted).length, 'off the catalog'],
  ]

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="display text-3xl">Fleet</h1>
          {summary && <p className="tabular mt-1 text-muted">{summary.map(([n, label]) => `${n} ${label}`).join(', ')}</p>}
        </div>
        <button type="button" onClick={() => setEditing('new')} className="btn btn-primary">Add a unit</button>
      </div>

      {(loadError || formError) && <Notice tone="error" className="mb-5">{loadError || formError}</Notice>}
      {!items && !loadError && <p role="status" className="py-10 text-muted">Loading the fleet…</p>}
      {items?.length === 0 && (
        <div className="bg-white px-6 py-14 text-center"><p className="title text-lg">No units yet</p><p className="mt-1 text-muted">Add one here, or run <code>npm run db:seed</code> in Server/ for a starter fleet.</p></div>
      )}
      {items && items.length > 0 && (
        <div className="overflow-x-auto bg-white">
          <table className="data-table tabular">
            <thead><tr><th>Unit</th><th className="!text-right">Monthly rate</th><th>Meter</th><th>NTSA inspection</th><th>Insurance</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="min-w-56"><span className="font-semibold">{item.name}</span><br /><span className="plate mt-1 text-xs">{item.registrationOrAssetCode}</span> <span className="text-sm text-muted">{CATEGORIES[item.category]}</span></td>
                  <td className="text-right whitespace-nowrap"><span className="font-semibold">{kes(item.monthlyRateKes)}</span><br /><span className="text-sm text-muted">transport from {kes(item.estimatedMobilizationKes)}</span></td>
                  <td className="whitespace-nowrap">{meter(item.currentMeterReading, item.meterUnit)}</td>
                  <td className="whitespace-nowrap"><Expiry value={item.inspectionExpiry} now={now} /></td>
                  <td className="whitespace-nowrap"><Expiry value={item.insuranceExpiry} now={now} /></td>
                  <td className="min-w-44">
                    {item.isBlacklisted ? (
                      <><Pill className="border-red bg-red-wash text-red">Off the catalog</Pill><p className="mt-1 max-w-60 text-sm text-muted">{item.blacklistReason}</p></>
                    ) : item.lockedBy ? (
                      <><Pill className="border-ink bg-ink text-white">{item.lockedBy.status === 'ACTIVE' || item.lockedBy.status === 'OVERDUE' ? 'On lease' : 'Reserved'}</Pill><p className="mt-1 text-sm"><Link href={`/staff?booking=${item.lockedBy.id}`} className="link">{item.lockedBy.referenceCode}</Link></p></>
                    ) : (
                      <Pill className="border-emerald-wash bg-emerald-wash text-emerald">Available</Pill>
                    )}
                  </td>
                  <td>
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setEditing(item)} className="btn btn-plain btn-sm">Edit<span className="sr-only"> {item.registrationOrAssetCode}</span></button>
                      {item.isBlacklisted ? (
                        <button type="button" disabled={busy} onClick={() => run(async () => {
                          await staffSend(`fleet/${item.id}/clear`, 'POST', {})
                          await load()
                        })} className="btn btn-plain btn-sm whitespace-nowrap">Clear to lease<span className="sr-only"> {item.registrationOrAssetCode}</span></button>
                      ) : !item.lockedBy && (
                        <button type="button" onClick={() => setBlacklisting(item)} className="btn btn-plain btn-sm">Blacklist<span className="sr-only"> {item.registrationOrAssetCode}</span></button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && <FleetForm item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onDone={finish} />}
      {blacklisting && <BlacklistDialog item={blacklisting} onClose={() => setBlacklisting(null)} onDone={finish} />}
    </>
  )
}
