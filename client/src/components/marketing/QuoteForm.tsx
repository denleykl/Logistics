'use client'

import { useEffect, useMemo, useState, type FormEvent } from 'react'

interface FleetOption {
  id: string
  type: string
  category: string
  plate: string
  monthlyRate: number
  capacitySpecs: string | null
}

interface FormState {
  name: string
  companyName: string
  email: string
  phone: string
  vehicleId: string
  leaseMonths: string
  expectedStartDate: string
  origin: string
  destination: string
  workDescription: string
}

const EMPTY_FORM: FormState = {
  name: '', companyName: '', email: '', phone: '', vehicleId: '', leaseMonths: '1',
  expectedStartDate: '', origin: '', destination: '', workDescription: '',
}
type Status = 'idle' | 'submitting' | 'success' | 'error'
const fieldClass = 'w-full px-4 py-3 text-sm outline-none border transition-colors bg-[var(--color-navy)] text-white border-white/20 focus:border-[var(--color-amber)]'

export default function QuoteForm() {
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [fleet, setFleet] = useState<FleetOption[]>([])
  const [fleetError, setFleetError] = useState('')
  const [referenceCode, setReferenceCode] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  const [isOpen, setIsOpen] = useState(false)

  useEffect(() => {
    const open = () => setIsOpen(true)
    window.addEventListener('open-quote-form', open)
    fetch('/api/quote/fleet', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error('Unable to load available equipment.')
        setFleet(await res.json() as FleetOption[])
      })
      .catch((error: unknown) => setFleetError(error instanceof Error ? error.message : 'Unable to load available equipment.'))
    return () => window.removeEventListener('open-quote-form', open)
  }, [])

  useEffect(() => {
    if (!isOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [isOpen])

  const selectedVehicle = fleet.find((vehicle) => vehicle.id === form.vehicleId)
  const estimate = useMemo(() => (selectedVehicle?.monthlyRate ?? 0) * Number(form.leaseMonths || 1), [selectedVehicle, form.leaseMonths])

  function updateField(field: keyof FormState, value: string | boolean) {
    setForm((prev) => ({ ...prev, [field]: value }))
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!form.name.trim() || !form.companyName.trim() || !form.email.trim() || !form.vehicleId || !form.origin.trim() || !form.destination.trim() || !form.workDescription.trim()) return
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) return
    setStatus('submitting')
    try {
      const res = await fetch('/api/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, leaseMonths: Number(form.leaseMonths) }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error ?? 'Request failed')
      setReferenceCode(data.referenceCode ?? '')
      setStatus('success')
      setForm(EMPTY_FORM)
    } catch (error) {
      setFleetError(error instanceof Error ? error.message : 'Something went wrong sending your request.')
      setStatus('error')
    }
  }

  const labelClass = 'font-display text-xs uppercase tracking-widest text-[var(--color-slate)]'

  return (
    <>
      {isOpen && (
      <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-3 sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) setIsOpen(false) }}>
      <section role="dialog" aria-modal="true" aria-labelledby="quote-title" className="relative max-h-[92vh] w-full max-w-3xl overflow-y-auto bg-[var(--color-navy-light)] px-5 py-7 shadow-2xl sm:px-8 sm:py-9">
        <button type="button" onClick={() => setIsOpen(false)} aria-label="Close quote form" className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center border border-white/20 text-white hover:bg-white/10">×</button>
        <p className="font-display text-xs uppercase tracking-widest mb-2 text-[var(--color-amber)]">Equipment Leasing</p>
        <h2 id="quote-title" className="font-display text-4xl font-black uppercase leading-none text-white mb-6">Request a quote</h2>
        {status === 'success' ? (
          <div className="flex flex-col items-start gap-4 py-12" role="status">
            <div className="w-12 h-12 flex items-center justify-center bg-[var(--color-amber)]"><span className="font-display text-xl font-black text-[var(--color-navy)]">✓</span></div>
            <h3 className="font-display text-2xl font-black uppercase text-white">Request received</h3>
            <p className="text-sm text-[var(--color-slate)]" style={{ lineHeight: '1.7' }}>Your reference is <strong>{referenceCode}</strong>. We will review your request and email the official quote.</p>
            <div className="flex gap-4"><button onClick={() => setStatus('idle')} className="font-display text-xs uppercase tracking-widest text-[var(--color-amber)] underline underline-offset-4">Send another request</button><button onClick={() => setIsOpen(false)} className="font-display text-xs uppercase tracking-widest text-white underline underline-offset-4">Close</button></div>
          </div>
        ) : (
          <form className="space-y-4" onSubmit={handleSubmit}>
            {fleetError && <p className="text-sm text-red-400" role="alert">{fleetError}</p>}
            <label className="flex flex-col gap-1.5"><span className={labelClass}>Equipment <span className="text-[var(--color-amber)]">*</span></span>
              <select required value={form.vehicleId} onChange={(e) => updateField('vehicleId', e.target.value)} className={fieldClass}>
                <option value="">{fleet.length ? 'Select available equipment…' : 'No equipment available'}</option>
                {fleet.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.type}{vehicle.capacitySpecs ? ` / ${vehicle.capacitySpecs}` : ''} / KES ${Number(vehicle.monthlyRate).toLocaleString('en-KE')} per month</option>)}
              </select>
            </label>
            {selectedVehicle && <div className="border border-[var(--color-amber)]/40 bg-[var(--color-navy)] p-4"><p className="text-xs uppercase tracking-widest text-[var(--color-slate)]">Estimated total rental cost</p><p className="font-display text-3xl font-bold text-[var(--color-amber)]">KES {estimate.toLocaleString('en-KE')}</p><p className="text-xs text-[var(--color-slate)]">KES {Number(selectedVehicle.monthlyRate).toLocaleString('en-KE')} per month × {form.leaseMonths} month(s). Final quote may include mobilization.</p></div>}
            <div className="grid sm:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5"><span className={labelClass}>Full name *</span><input required value={form.name} onChange={(e) => updateField('name', e.target.value)} placeholder="Jane Smith" className={fieldClass} /></label>
              <label className="flex flex-col gap-1.5"><span className={labelClass}>Company *</span><input required value={form.companyName} onChange={(e) => updateField('companyName', e.target.value)} placeholder="Acme Industries" className={fieldClass} /></label>
              <label className="flex flex-col gap-1.5"><span className={labelClass}>Email *</span><input required type="email" value={form.email} onChange={(e) => updateField('email', e.target.value)} placeholder="jane@company.com" className={fieldClass} /></label>
              <label className="flex flex-col gap-1.5"><span className={labelClass}>Phone</span><input type="tel" value={form.phone} onChange={(e) => updateField('phone', e.target.value)} placeholder="0712 345 678" className={fieldClass} /></label>
              <label className="flex flex-col gap-1.5"><span className={labelClass}>Duration (months)</span><input required type="number" min="1" max="60" value={form.leaseMonths} onChange={(e) => updateField('leaseMonths', e.target.value)} className={fieldClass} /></label>
              <label className="flex flex-col gap-1.5"><span className={labelClass}>Expected start date</span><input type="date" value={form.expectedStartDate} onChange={(e) => updateField('expectedStartDate', e.target.value)} className={fieldClass} /></label>
              <label className="flex flex-col gap-1.5"><span className={labelClass}>Origin / site *</span><input required value={form.origin} onChange={(e) => updateField('origin', e.target.value)} placeholder="County, site or address" className={fieldClass} /></label>
              <label className="flex flex-col gap-1.5"><span className={labelClass}>Destination *</span><input required value={form.destination} onChange={(e) => updateField('destination', e.target.value)} placeholder="County, site or address" className={fieldClass} /></label>
            </div>
              <label className="flex flex-col gap-1.5"><span className={labelClass}>Scope of work and site conditions *</span><textarea required rows={4} value={form.workDescription} onChange={(e) => updateField('workDescription', e.target.value)} placeholder="Describe the work, terrain, cargo/material, and access conditions..." className={`${fieldClass} resize-none`} /></label>
            {status === 'error' && !fleetError && <p className="text-sm text-red-400" role="alert">Unable to submit. Please try again or call us directly.</p>}
            <button type="submit" disabled={status === 'submitting' || !fleet.length} className="w-full py-4 font-display text-sm uppercase tracking-widest font-bold mt-2 bg-[var(--color-amber)] text-[var(--color-navy)] hover:bg-[var(--color-amber-dark)] disabled:opacity-60">{status === 'submitting' ? 'Sending…' : 'Request leasing quote'}</button>
          </form>
        )}
      </section>
      </div>
      )}
    </>
  )
}
