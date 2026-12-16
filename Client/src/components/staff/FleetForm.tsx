'use client'

import { useState } from 'react'
import Dialog from '@/components/ui/Dialog'
import Field from '@/components/ui/Field'
import Notice from '@/components/ui/Notice'
import { CATEGORIES, isoDay } from '@/lib/format'
import { staffSend } from '@/lib/request'
import type { FleetListItem } from '@/lib/types'
import { parseNumber, useAction } from './useAction'

const specsToText = (specs: Record<string, string>) => Object.entries(specs).map(([k, v]) => `${k}: ${v}`).join('\n')
/** One "Label: value" per line. Lines without a colon are reported rather than dropped. */
function textToSpecs(text: string): { specs: Record<string, string>; badLine: string | null } {
  const specs: Record<string, string> = {}
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const at = line.indexOf(':')
    if (at < 1 || !line.slice(at + 1).trim()) return { specs, badLine: line }
    specs[line.slice(0, at).trim()] = line.slice(at + 1).trim()
  }
  return { specs, badLine: null }
}

export default function FleetForm({ item, onClose, onDone }: { item: FleetListItem | null; onClose: () => void; onDone: () => Promise<void> }) {
  const { busy, run, fieldErrors, formError } = useAction()
  const [form, setForm] = useState({
    name: item?.name ?? '',
    category: item?.category ?? 'EARTHMOVING',
    registrationOrAssetCode: item?.registrationOrAssetCode ?? '',
    monthlyRateKes: item ? String(item.monthlyRateKes) : '',
    estimatedMobilizationKes: item ? String(item.estimatedMobilizationKes) : '',
    meterUnit: item?.meterUnit ?? 'HOURS',
    currentMeterReading: item?.currentMeterReading == null ? '' : String(item.currentMeterReading),
    inspectionExpiry: item?.inspectionExpiry ? isoDay(item.inspectionExpiry) : '',
    insuranceExpiry: item?.insuranceExpiry ? isoDay(item.insuranceExpiry) : '',
    imageUrl: item?.imageUrl ?? '',
  })
  const [specs, setSpecs] = useState(specsToText(item?.specs ?? {}))
  const parsed = textToSpecs(specs)
  const set = (key: keyof typeof form) => ({ value: form[key], onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })) })

  const save = () => run(async () => {
    const body = {
      ...form,
      specs: parsed.specs,
      monthlyRateKes: parseNumber(form.monthlyRateKes),
      estimatedMobilizationKes: form.estimatedMobilizationKes ? parseNumber(form.estimatedMobilizationKes) : 0,
      currentMeterReading: form.currentMeterReading ? parseNumber(form.currentMeterReading) : null,
    }
    await staffSend(item ? `fleet/${item.id}` : 'fleet', item ? 'PATCH' : 'POST', body)
    await onDone()
  })

  return (
    <Dialog variant="drawer" title={item ? `Edit ${item.name}` : 'Add a unit'} description={item?.lockedBy ? `Held by ${item.lockedBy.referenceCode}. Rate changes apply to new requests only.` : undefined} onClose={onClose}>
      <form noValidate className="space-y-5" onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}>
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
          <Field label="Name" error={fieldErrors.name} className="sm:col-span-2"><input placeholder="JCB 3CX Backhoe Loader" {...set('name')} /></Field>
          <Field label="Type" error={fieldErrors.category}><select {...set('category')}>{Object.entries(CATEGORIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
          <Field label="Number plate or asset code" error={fieldErrors.registrationOrAssetCode}><input autoComplete="off" className="uppercase" placeholder="KHMA 318C" {...set('registrationOrAssetCode')} /></Field>
          <Field label="Monthly rate (KES)" error={fieldErrors.monthlyRateKes}><input inputMode="numeric" className="tabular" {...set('monthlyRateKes')} /></Field>
          <Field label="Transport from (KES)" hint="Lowest usual mobilization fee" error={fieldErrors.estimatedMobilizationKes}><input inputMode="numeric" className="tabular" {...set('estimatedMobilizationKes')} /></Field>
          <Field label="Meter type" error={fieldErrors.meterUnit}><select {...set('meterUnit')}><option value="HOURS">Engine hours</option><option value="KM">Odometer (km)</option></select></Field>
          <Field label="Current reading" error={fieldErrors.currentMeterReading}><input inputMode="decimal" className="tabular" {...set('currentMeterReading')} /></Field>
          <Field label="NTSA inspection expires" error={fieldErrors.inspectionExpiry}><input type="date" {...set('inspectionExpiry')} /></Field>
          <Field label="Insurance expires" error={fieldErrors.insuranceExpiry}><input type="date" {...set('insuranceExpiry')} /></Field>
        </div>
        <Field label="Specs" hint="One per line, as “Label: value”. Clients see these on the catalog." error={parsed.badLine ? `“${parsed.badLine}” needs a label, a colon and a value.` : fieldErrors.specs}>
          <textarea rows={6} placeholder={'Year: 2021\nOperating weight: 8,070 kg'} value={specs} onChange={(e) => setSpecs(e.target.value)} />
        </Field>
        <Field label="Photo address" hint="Optional. Without one, clients see a drawing of the machine type." error={fieldErrors.imageUrl}><input type="url" placeholder="https://" {...set('imageUrl')} /></Field>
        {formError && <Notice tone="error">{formError}</Notice>}
        <button type="submit" disabled={busy || Boolean(parsed.badLine)} className="btn btn-primary">{busy ? 'Saving…' : item ? 'Save changes' : 'Add unit'}</button>
      </form>
    </Dialog>
  )
}
