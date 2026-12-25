'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { useSite } from '@/components/site/SiteProvider'
import Dash from '@/components/ui/Dash'
import Dialog, { DialogFooter } from '@/components/ui/Dialog'
import Field from '@/components/ui/Field'
import Notice from '@/components/ui/Notice'
import { Pill } from '@/components/ui/StatusPill'
import { date, days, daysBetween, kes, meter } from '@/lib/format'
import { staffSend } from '@/lib/request'
import type { FleetListItem, FleetOutageSource } from '@/lib/types'
import FleetForm from './FleetForm'
import { useAction } from './useAction'

const WARN_DAYS = 14
type FleetFilter = 'all' | 'compliance' | 'out_of_service'

const OUTAGE_SOURCE_LABELS: Record<FleetOutageSource, string> = {
  MANUAL_BLACKLIST: 'Manual blacklist',
  RETURN_MAINTENANCE: 'Return maintenance',
  BREAKDOWN_SWAP: 'Breakdown swap',
}

const daysUntil = (iso: string, now: number) => Math.ceil((new Date(iso).getTime() - now) / 86_400_000)
const isComplianceDue = (item: FleetListItem, now: number) =>
  item.complianceStatus
    ? item.complianceStatus === 'EXPIRED' || item.complianceStatus === 'EXPIRING_SOON'
    : (item.inspectionExpiry !== null && daysUntil(item.inspectionExpiry, now) <= WARN_DAYS) ||
      (item.insuranceExpiry !== null && daysUntil(item.insuranceExpiry, now) <= WARN_DAYS)
const isOutOfService = (item: FleetListItem) => item.isBlacklisted || item.openOutage !== null

/** A dash when nothing is entered, a plain date when all is well, colour only when someone has to act. */
function Expiry({ value, now }: { value: string | null; now: number }) {
  if (!value) return <Dash />
  const left = daysUntil(value, now)
  if (left > WARN_DAYS) return <>{date(value)}</>
  return (
    <>
      {date(value)}<br />
      <Pill className={left < 0 ? 'border-red bg-red text-white' : 'border-amber-wash bg-amber-wash text-amber-text'}>
        {left < 0 ? 'Expired' : left === 0 ? 'Expires today' : `${days(left)} left`}
      </Pill>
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
  const [filter, setFilter] = useState<FleetFilter>('all')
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
  const complianceCount = items?.filter((i) => isComplianceDue(i, now)).length ?? 0
  const outOfServiceCount = items?.filter(isOutOfService).length ?? 0
  const visibleItems = items
    ? filter === 'compliance'
      ? items.filter((i) => isComplianceDue(i, now))
      : filter === 'out_of_service'
        ? items.filter(isOutOfService)
        : items
    : null
  const summary = items && [
    [items.filter((i) => !i.isBlacklisted && !i.lockedBy).length, 'available'],
    [items.filter((i) => i.lockedBy).length, 'leased or reserved'],
    [items.filter((i) => i.isBlacklisted).length, 'off the catalog'],
  ]

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="display text-3xl">Fleet</h1>
          {summary && <p className="tabular mt-1 text-muted">{summary.map(([n, label]) => `${n} ${label}`).join(', ')}{complianceCount > 0 && <>. <span className="font-semibold text-amber-text">{complianceCount} {complianceCount === 1 ? 'needs its' : 'need their'} papers renewed</span></>}</p>}
        </div>
        <button type="button" onClick={() => setEditing('new')} className="btn btn-primary">Add a unit</button>
      </div>

      {items && items.length > 0 && (
        <div role="group" aria-label="Fleet attention filters" className="mb-5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={filter === 'compliance'}
            onClick={() => setFilter((f) => (f === 'compliance' ? 'all' : 'compliance'))}
            className="chip flex items-center gap-2 text-sm"
          >
            <span>Compliance due / lapsed</span>
            <span className={`tabular rounded-control px-1.5 text-xs font-bold ${filter === 'compliance' ? 'bg-amber text-ink' : complianceCount > 0 ? 'bg-red text-white' : 'bg-fog text-muted'}`}>
              {complianceCount}
            </span>
          </button>
          <button
            type="button"
            aria-pressed={filter === 'out_of_service'}
            onClick={() => setFilter((f) => (f === 'out_of_service' ? 'all' : 'out_of_service'))}
            className="chip flex items-center gap-2 text-sm"
          >
            <span>Out of service / Blacklisted</span>
            <span className={`tabular rounded-control px-1.5 text-xs font-bold ${filter === 'out_of_service' ? 'bg-amber text-ink' : outOfServiceCount > 0 ? 'bg-red text-white' : 'bg-fog text-muted'}`}>
              {outOfServiceCount}
            </span>
          </button>
          {filter !== 'all' && (
            <button type="button" onClick={() => setFilter('all')} className="link ml-1 text-sm font-semibold">
              Show all {items.length}
            </button>
          )}
        </div>
      )}

      {(loadError || formError) && <Notice tone="error" className="mb-5">{loadError || formError}</Notice>}
      {!items && !loadError && <p role="status" className="py-10 text-muted">Loading the fleet…</p>}
      {items?.length === 0 && (
        <div className="bg-white px-6 py-14 text-center"><p className="title text-lg">No units yet</p><p className="mt-1 text-muted">Add one here, or run <code>npm run db:seed</code> in Server/ for a starter fleet.</p></div>
      )}
      {visibleItems && items && items.length > 0 && visibleItems.length === 0 && (
        <div className="bg-white px-6 py-14 text-center">
          <p className="title text-lg">No units match this filter</p>
          <p className="mt-1 text-muted">All fleet units are clear for this check.</p>
        </div>
      )}
      {visibleItems && visibleItems.length > 0 && (
        <div className="relative overflow-x-auto bg-white">
          <table className="data-table stack-table tabular">
            <thead><tr><th>Unit</th><th>Rates</th><th>Meter</th><th>NTSA inspection</th><th>Insurance</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {visibleItems.map((item) => {
                const outage = item.openOutage
                const outageAge = outage ? Math.max(0, daysBetween(outage.startedAt, new Date(now))) : null
                return (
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
                  <td className="lg:min-w-44">
                    {item.isBlacklisted || outage ? (
                      <>
                        <Pill className="border-red bg-red-wash text-red">Off the catalog</Pill>
                        {outage && (
                          <p className="mt-1 text-xs font-semibold text-red">
                            {OUTAGE_SOURCE_LABELS[outage.source]} · {outageAge === 0 ? 'Since today' : `${days(outageAge!)} out`}
                          </p>
                        )}
                        <p className="mt-0.5 max-w-60 text-sm text-muted">{outage?.reason ?? item.blacklistReason}</p>
                      </>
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
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {editing && <FleetForm item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onDone={finish} />}
      {blacklisting && <BlacklistDialog item={blacklisting} onClose={() => setBlacklisting(null)} onDone={finish} />}
    </>
  )
}
