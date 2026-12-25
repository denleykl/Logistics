'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { useSite } from '@/components/site/SiteProvider'
import Dash from '@/components/ui/Dash'
import Dialog, { DialogFooter } from '@/components/ui/Dialog'
import Field from '@/components/ui/Field'
import Notice from '@/components/ui/Notice'
import { Pill } from '@/components/ui/StatusPill'
import { date, kes, meter } from '@/lib/format'
import { staffSend } from '@/lib/request'
import type { FleetListItem } from '@/lib/types'
import FleetForm from './FleetForm'
import { useAction } from './useAction'

const WARN_DAYS = 30

const daysUntil = (iso: string, now: number) => Math.ceil((new Date(iso).getTime() - now) / 86_400_000)
const needsRenewal = (iso: string | null, now: number) => iso !== null && daysUntil(iso, now) <= WARN_DAYS

/** A dash when nothing is entered, a plain date when all is well, colour only when someone has to act. */
function Expiry({ value, now }: { value: string | null; now: number }) {
  if (!value) return <Dash />
  const days = daysUntil(value, now)
  if (days > WARN_DAYS) return <>{date(value)}</>
  return (
    <>
      {date(value)}<br />
      <Pill className={days < 0 ? 'border-red bg-red text-white' : 'border-amber-wash bg-amber-wash text-amber-text'}>{days < 0 ? 'Expired' : days === 0 ? 'Expires today' : `${days} ${days === 1 ? 'day' : 'days'} left`}</Pill>
    </>
  )
}

function BlacklistDialog({ item, onClose, onDone }: { item: FleetListItem; onClose: () => void; onDone: () => Promise<void> }) {
  const { busy, run, formRef, fieldErrors, formError } = useAction()
  const [reason, setReason] = useState('')
  return (
    <Dialog variant="narrow" title={`Take ${item.name} off the catalog`} description={<span className="plate text-xs">{item.registrationOrAssetCode}</span>} onClose={onClose}>
      <form id="blacklist-unit" ref={formRef} noValidate className="space-y-5" onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          await staffSend(`fleet/${item.id}/blacklist`, 'POST', { reason })
          await onDone()
        })
      }}>
        <p className="text-muted">Clients will not see it until you clear it. Bookings already quoted on it cannot be approved.</p>
        <Field label="Reason" error={fieldErrors.reason}><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Due for a service" /></Field>
        {formError && <Notice tone="error">{formError}</Notice>}
        <DialogFooter>
          <div className="flex items-center justify-end gap-3">
            <button type="button" onClick={onClose} className="btn btn-plain">Keep it listed</button>
            <button type="submit" form="blacklist-unit" disabled={busy} className="btn btn-danger">{busy ? 'Saving…' : 'Blacklist unit'}</button>
          </div>
        </DialogFooter>
      </form>
    </Dialog>
  )
}

export default function Fleet() {
  const { delivery, labels: { machineTypes } } = useSite()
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
  const expiring = items?.filter((i) => needsRenewal(i.inspectionExpiry, now) || needsRenewal(i.insuranceExpiry, now)).length ?? 0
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
          {summary && <p className="tabular mt-1 text-muted">{summary.map(([n, label]) => `${n} ${label}`).join(', ')}{expiring > 0 && <>. <span className="font-semibold text-amber-text">{expiring} {expiring === 1 ? 'needs its' : 'need their'} papers renewed</span></>}</p>}
        </div>
        <button type="button" onClick={() => setEditing('new')} className="btn btn-primary">Add a unit</button>
      </div>

      {(loadError || formError) && <Notice tone="error" className="mb-5">{loadError || formError}</Notice>}
      {!items && !loadError && <p role="status" className="py-10 text-muted">Loading the fleet…</p>}
      {items?.length === 0 && (
        <div className="bg-white px-6 py-14 text-center"><p className="title text-lg">No units yet</p><p className="mt-1 text-muted">Add one here, or run <code>npm run db:seed</code> in Server/ for a starter fleet.</p></div>
      )}
      {items && items.length > 0 && (
        <div className="relative overflow-x-auto bg-white">
          <table className="data-table stack-table tabular">
            <thead><tr><th>Unit</th><th>Rates</th><th>Meter</th><th>NTSA inspection</th><th>Insurance</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td><span className="font-semibold">{item.name}</span><br /><span className="plate mt-1 text-xs">{item.registrationOrAssetCode}</span> <span className="text-sm text-muted">{machineTypes[item.category]}</span></td>
                  <td className="whitespace-nowrap">
                    <span className="font-semibold">{kes(item.monthlyRateKes)}/mo</span>
                    {item.dailyRateKes !== null && <span className="ml-1.5 text-sm font-medium text-muted">· {kes(item.dailyRateKes)}/day</span>}
                    <br />
                    <span className="text-sm text-muted">+ {delivery.term} from {kes(item.estimatedMobilizationKes)}</span>
                  </td>
                  <td data-label="Meter" className="whitespace-nowrap">{item.currentMeterReading === null ? <Dash /> : meter(item.currentMeterReading, item.meterUnit)}</td>
                  <td data-label="NTSA inspection" className="whitespace-nowrap"><Expiry value={item.inspectionExpiry} now={now} /></td>
                  <td data-label="Insurance" className="whitespace-nowrap"><Expiry value={item.insuranceExpiry} now={now} /></td>
                  <td className="lg:min-w-36">
                    {item.isBlacklisted ? (
                      <><Pill className="border-red bg-red-wash text-red">Off the catalog</Pill><p className="mt-1 max-w-60 text-sm text-muted">{item.blacklistReason}</p></>
                    ) : item.lockedBy ? (
                      <><Pill className="border-ink bg-ink text-white">{item.lockedBy.itemStatus === 'ON_SITE' ? 'On lease' : 'Reserved'}</Pill><p className="mt-1 text-sm"><Link href={`/staff?booking=${item.lockedBy.id}`} className="link">{item.lockedBy.referenceCode}</Link></p></>
                    ) : (
                      <><Pill className="border-emerald-wash bg-emerald-wash text-emerald">Available</Pill>{item.openRequests > 0 && <p className="mt-1 text-sm whitespace-nowrap"><Link href={`/staff?q=${encodeURIComponent(item.registrationOrAssetCode)}`} className="text-muted hover:underline">{item.openRequests} open {item.openRequests === 1 ? 'request' : 'requests'}</Link></p>}</>
                    )}
                  </td>
                  <td className="full">
                    <div className="flex gap-2 lg:flex-col lg:items-stretch xl:flex-row xl:justify-end">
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
