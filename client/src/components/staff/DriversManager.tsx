'use client'

import { useCallback, useEffect, useState, FormEvent } from 'react'
import { staffFetch } from '@/lib/staff-api'
import type { Driver } from '@/lib/staff-types'
import ExpiryBadge from './ExpiryBadge'

const input =
  'w-full px-2.5 py-2 text-sm bg-white border border-[var(--color-dash-border)] rounded-md outline-none focus:border-[var(--color-dash-accent)]'
const EMPTY = { name: '', phone: '', licenseClass: '', licenseExpiry: '', medicalExpiry: '' }

export default function DriversManager() {
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [form, setForm] = useState(EMPTY)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      setDrivers(await staffFetch<Driver[]>('drivers'))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load drivers')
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
      await staffFetch('drivers', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          licenseExpiry: form.licenseExpiry || undefined,
          medicalExpiry: form.medicalExpiry || undefined,
        }),
      })
      setForm(EMPTY)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add driver')
    } finally {
      setBusy(false)
    }
  }

  async function setStatus(id: string, status: 'AVAILABLE' | 'OFF_DUTY') {
    try {
      await staffFetch(`drivers/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) })
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update driver status')
    }
  }

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value })

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold">Drivers</h1>

      <form onSubmit={add} className="bg-white border border-[var(--color-dash-border)] rounded-lg p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end">
        <label className="text-xs font-medium space-y-1 block">Full name
          <input required value={form.name} onChange={set('name')} className={input} />
        </label>
        <label className="text-xs font-medium space-y-1 block">Phone (SMS alerts)
          <input required value={form.phone} onChange={set('phone')} placeholder="0712 345 678" className={input} />
        </label>
        <label className="text-xs font-medium space-y-1 block">Licence class
          <input value={form.licenseClass} onChange={set('licenseClass')} placeholder="C, CE" className={input} />
        </label>
        <label className="text-xs font-medium space-y-1 block">Licence expiry
          <input type="date" value={form.licenseExpiry} onChange={set('licenseExpiry')} className={input} />
        </label>
        <label className="text-xs font-medium space-y-1 block">Medical cert expiry
          <input type="date" value={form.medicalExpiry} onChange={set('medicalExpiry')} className={input} />
        </label>
        <div className="sm:col-span-2 lg:col-span-5 flex items-center gap-3">
          <button disabled={busy} className="px-4 py-2 text-sm font-semibold rounded-md bg-[var(--color-dash-accent)] text-white disabled:opacity-60">
            {busy ? 'Adding…' : 'Add driver'}
          </button>
          {error && <p role="alert" className="text-sm text-[var(--color-status-danger)]">{error}</p>}
        </div>
      </form>

      <div className="bg-white border border-[var(--color-dash-border)] rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-[var(--color-dash-muted)] border-b border-[var(--color-dash-border)]">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Phone</th>
              <th className="px-4 py-3">Class</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Licence expiry</th>
              <th className="px-4 py-3">Medical expiry</th>
            </tr>
          </thead>
          <tbody>
            {drivers.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-6 text-center text-[var(--color-dash-muted)]">No drivers yet.</td></tr>
            )}
            {drivers.map((d) => (
              <tr key={d.id} className="border-b last:border-0 border-[var(--color-dash-border)]">
                <td className="px-4 py-3 font-medium">{d.name}</td>
                <td className="px-4 py-3">{d.phone}</td>
                <td className="px-4 py-3">{d.licenseClass ?? '—'}</td>
                <td className="px-4 py-3">
                  <select value={d.status} onChange={(e) => setStatus(d.id, e.target.value as 'AVAILABLE' | 'OFF_DUTY')} disabled={d.status === 'ON_DUTY'} className="px-2 py-1 text-sm bg-white border border-[var(--color-dash-border)] rounded-md" aria-label={`Status for ${d.name}`}>
                    <option value="AVAILABLE">Available</option><option value="ON_DUTY" disabled>On duty</option><option value="OFF_DUTY">Off duty</option>
                  </select>
                </td>
                <td className="px-4 py-3"><ExpiryBadge date={d.licenseExpiry} /></td>
                <td className="px-4 py-3"><ExpiryBadge date={d.medicalExpiry} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
