'use client'

import { useCallback, useEffect, useState, FormEvent } from 'react'
import { staffFetch } from '@/lib/staff-api'
import type { Vehicle, VehicleStatus } from '@/lib/staff-types'
import ExpiryBadge from './ExpiryBadge'

const input =
  'w-full px-2.5 py-2 text-sm bg-white border border-[var(--color-dash-border)] rounded-md outline-none focus:border-[var(--color-dash-accent)]'
const EMPTY = { plate: '', type: '', category: 'TRUCK', monthlyRate: '', capacitySpecs: '', requiredLicenseClass: '', inspectionExpiry: '', insuranceExpiry: '' }
const STATUS_OPTIONS: { value: VehicleStatus; label: string }[] = [
  { value: 'AVAILABLE', label: 'Available' },
  { value: 'MAINTENANCE', label: 'In maintenance' },
  { value: 'INACTIVE', label: 'Inactive' },
]

export default function FleetManager() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [form, setForm] = useState(EMPTY)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      setVehicles(await staffFetch<Vehicle[]>('fleet'))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load fleet')
    }
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => { void load() }, 0)
    return () => clearTimeout(timer)
  }, [load])

  async function add(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await staffFetch('fleet', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          monthlyRate: Number(form.monthlyRate),
          capacitySpecs: form.capacitySpecs || undefined,
          requiredLicenseClass: form.requiredLicenseClass || undefined,
          inspectionExpiry: form.inspectionExpiry || undefined,
          insuranceExpiry: form.insuranceExpiry || undefined,
        }),
      })
      setForm(EMPTY)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add vehicle')
    } finally {
      setBusy(false)
    }
  }

  async function setStatus(id: string, status: VehicleStatus) {
    try {
      await staffFetch(`fleet/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) })
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update vehicle')
    }
  }

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value })

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold">Fleet</h1>

      <form onSubmit={add} className="bg-white border border-[var(--color-dash-border)] rounded-lg p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
        <label className="text-xs font-medium space-y-1 block">Registration plate
          <input required value={form.plate} onChange={set('plate')} placeholder="KDG 123X" className={input} />
        </label>
        <label className="text-xs font-medium space-y-1 block">Type
          <input required value={form.type} onChange={set('type')} placeholder="3-ton canter" className={input} />
        </label>
        <label className="text-xs font-medium space-y-1 block">Category
          <select value={form.category} onChange={set('category')} className={input}><option value="TRUCK">Truck</option><option value="HEAVY_MACHINERY">Heavy machinery</option><option value="PICKUP">Pickup</option><option value="TRAILER">Trailer</option></select>
        </label>
        <label className="text-xs font-medium space-y-1 block">Monthly rate (KES)
          <input required type="number" min="1" step="0.01" value={form.monthlyRate} onChange={set('monthlyRate')} className={input} />
        </label>
        <label className="text-xs font-medium space-y-1 block">Capacity / specs
          <input value={form.capacitySpecs} onChange={set('capacitySpecs')} placeholder="10 Tonnes / 18 CBM" className={input} />
        </label>
        <label className="text-xs font-medium space-y-1 block">Required licence class
          <input value={form.requiredLicenseClass} onChange={set('requiredLicenseClass')} placeholder="BCE" className={input} />
        </label>
        <label className="text-xs font-medium space-y-1 block">NTSA inspection expiry
          <input type="date" value={form.inspectionExpiry} onChange={set('inspectionExpiry')} className={input} />
        </label>
        <label className="text-xs font-medium space-y-1 block">Insurance expiry
          <input type="date" value={form.insuranceExpiry} onChange={set('insuranceExpiry')} className={input} />
        </label>
        <div className="sm:col-span-2 lg:col-span-4 flex items-center gap-3">
          <button disabled={busy} className="px-4 py-2 text-sm font-semibold rounded-md bg-[var(--color-dash-accent)] text-white disabled:opacity-60">
            {busy ? 'Adding…' : 'Add vehicle'}
          </button>
          {error && <p role="alert" className="text-sm text-[var(--color-status-danger)]">{error}</p>}
        </div>
      </form>

      <div className="bg-white border border-[var(--color-dash-border)] rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-[var(--color-dash-muted)] border-b border-[var(--color-dash-border)]">
            <tr>
              <th className="px-4 py-3">Plate</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Monthly rate</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">NTSA inspection</th>
              <th className="px-4 py-3">Insurance</th>
            </tr>
          </thead>
          <tbody>
            {vehicles.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-6 text-center text-[var(--color-dash-muted)]">No vehicles yet.</td></tr>
            )}
            {vehicles.map((v) => (
              <tr key={v.id} className="border-b last:border-0 border-[var(--color-dash-border)]">
                <td className="px-4 py-3 font-medium">{v.plate}</td>
                <td className="px-4 py-3">{v.type}{v.capacitySpecs ? ` · ${v.capacitySpecs}` : ''}</td>
                <td className="px-4 py-3">KES {Number(v.monthlyRate).toLocaleString('en-KE')}</td>
                <td className="px-4 py-3">
                  {v.status === 'BOOKED' ? <span className="text-xs font-semibold">Booked / locked</span> : <select value={v.status} onChange={(e) => setStatus(v.id, e.target.value as VehicleStatus)} className="px-2 py-1 text-sm bg-white border border-[var(--color-dash-border)] rounded-md" aria-label={`Status for ${v.plate}`}>
                    {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>}
                </td>
                <td className="px-4 py-3"><ExpiryBadge date={v.inspectionExpiry} /></td>
                <td className="px-4 py-3"><ExpiryBadge date={v.insuranceExpiry} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
