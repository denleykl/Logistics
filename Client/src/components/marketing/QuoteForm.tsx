'use client'

import { useState, FormEvent } from 'react'
import { CONTACT_INFO } from '@/lib/constants'

interface FormState {
  name: string
  company: string
  email: string
  phone: string
  message: string
}

const EMPTY_FORM: FormState = { name: '', company: '', email: '', phone: '', message: '' }

type Status = 'idle' | 'submitting' | 'success' | 'error'

export default function QuoteForm() {
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({})
  const [status, setStatus] = useState<Status>('idle')

  function updateField(field: keyof FormState, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }))
  }

  function validate(): boolean {
    const next: Partial<Record<keyof FormState, string>> = {}
    if (!form.name.trim()) next.name = 'Name is required'
    if (!form.email.trim()) {
      next.email = 'Email is required'
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
      next.email = 'Enter a valid email'
    }
    if (!form.message.trim()) next.message = 'Tell us what you need to move'
    setErrors(next)
    return Object.keys(next).length === 0
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!validate()) return

    setStatus('submitting')
    try {
      // Points at the separate Server project's endpoint.
      // Swap NEXT_PUBLIC_API_URL for your deployed backend URL.
      const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? ''}/api/quote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      if (!res.ok) throw new Error('Request failed')
      setStatus('success')
      setForm(EMPTY_FORM)
    } catch {
      setStatus('error')
    }
  }

  const fieldClass =
    'w-full px-4 py-3 text-sm outline-none border transition-colors bg-[var(--color-navy)] text-white border-white/20 focus:border-[var(--color-amber)]'

  return (
    <section id="contact" className="grid md:grid-cols-2 bg-[var(--color-navy)]">
      <div className="px-8 md:px-16 py-20 flex flex-col justify-center">
        <p className="font-display text-xs uppercase tracking-widest mb-3 text-[var(--color-amber)]">
          Get in Touch
        </p>
        <h2 className="font-display text-5xl md:text-6xl font-black uppercase leading-none text-white mb-6">
          Ready to
          <br />
          Move?
        </h2>
        <p className="text-base mb-10 text-[var(--color-slate)]" style={{ lineHeight: '1.8' }}>
          Tell us what you need to move, when, and where. We'll come back with a straight-up quote —
          no hidden fees, no call-centre runaround. We typically respond within one business day.
        </p>

        <div className="space-y-3">
          {CONTACT_INFO.map((c) => (
            <div key={c.label} className="flex items-center gap-4">
              <span className="text-[var(--color-amber)] text-sm">{c.icon}</span>
              <span className="text-sm text-[var(--color-slate)]">{c.value}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="px-8 md:px-12 py-20 bg-[var(--color-navy-light)]">
        {status === 'success' ? (
          <div className="flex flex-col items-start gap-4 py-12" role="status">
            <div className="w-12 h-12 flex items-center justify-center bg-[var(--color-amber)]">
              <span className="font-display text-xl font-black text-[var(--color-navy)]">✓</span>
            </div>
            <h3 className="font-display text-2xl font-black uppercase text-white">Request sent</h3>
            <p className="text-sm text-[var(--color-slate)]" style={{ lineHeight: '1.7' }}>
              Thanks — we'll respond within one business day, no obligation.
            </p>
            <button
              onClick={() => setStatus('idle')}
              className="font-display text-xs uppercase tracking-widest text-[var(--color-amber)] hover:text-[var(--color-amber-dark)] underline underline-offset-4"
            >
              Send another request
            </button>
          </div>
        ) : (
          <form className="space-y-4" onSubmit={handleSubmit} noValidate>
            {(
              [
                { id: 'name', label: 'Full Name', type: 'text', placeholder: 'Jane Smith', required: true },
                { id: 'company', label: 'Company', type: 'text', placeholder: 'Acme Industries', required: false },
                { id: 'email', label: 'Email', type: 'email', placeholder: 'jane@company.com', required: true },
                { id: 'phone', label: 'Phone', type: 'tel', placeholder: '+1 (555) 000-0000', required: false },
              ] as const
            ).map((f) => (
              <div key={f.id} className="flex flex-col gap-1.5">
                <label htmlFor={f.id} className="font-display text-xs uppercase tracking-widest text-[var(--color-slate)]">
                  {f.label}
                  {f.required && <span className="text-[var(--color-amber)]"> *</span>}
                </label>
                <input
                  id={f.id}
                  type={f.type}
                  placeholder={f.placeholder}
                  required={f.required}
                  value={form[f.id]}
                  onChange={(e) => updateField(f.id, e.target.value)}
                  className={fieldClass}
                  aria-invalid={Boolean(errors[f.id])}
                  aria-describedby={errors[f.id] ? `${f.id}-error` : undefined}
                />
                {errors[f.id] && (
                  <p id={`${f.id}-error`} className="text-xs text-red-400">
                    {errors[f.id]}
                  </p>
                )}
              </div>
            ))}

            <div className="flex flex-col gap-1.5">
              <label htmlFor="message" className="font-display text-xs uppercase tracking-widest text-[var(--color-slate)]">
                What do you need to move? <span className="text-[var(--color-amber)]">*</span>
              </label>
              <textarea
                id="message"
                rows={4}
                placeholder="Describe your freight, volume, origin and destination..."
                required
                value={form.message}
                onChange={(e) => updateField('message', e.target.value)}
                className={`${fieldClass} resize-none`}
                aria-invalid={Boolean(errors.message)}
                aria-describedby={errors.message ? 'message-error' : undefined}
              />
              {errors.message && (
                <p id="message-error" className="text-xs text-red-400">
                  {errors.message}
                </p>
              )}
            </div>

            {status === 'error' && (
              <p className="text-sm text-red-400" role="alert">
                Something went wrong sending your request. Please try again, or call us directly.
              </p>
            )}

            <button
              type="submit"
              disabled={status === 'submitting'}
              className="w-full py-4 font-display text-sm uppercase tracking-widest font-bold mt-2 bg-[var(--color-amber)] text-[var(--color-navy)] hover:bg-[var(--color-amber-dark)] focus-visible:bg-[var(--color-amber-dark)] focus-visible:outline-none transition-colors disabled:opacity-60"
            >
              {status === 'submitting' ? 'Sending…' : 'Send Quote Request'}
            </button>
          </form>
        )}
      </div>
    </section>
  )
}
