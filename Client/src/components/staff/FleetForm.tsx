'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useSite } from '@/components/site/SiteProvider'
import Dialog, { DialogFooter } from '@/components/ui/Dialog'
import Field from '@/components/ui/Field'
import Notice from '@/components/ui/Notice'
import { capitalise, isoDay, kes } from '@/lib/format'
import { staffSend } from '@/lib/request'
import type { FleetCategory, FleetListItem } from '@/lib/types'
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

type Rates = Record<FleetCategory, [low: number, high: number]>

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <fieldset>
    <legend className="title mb-4 text-lg">{title}</legend>
    <div className="grid gap-5 sm:grid-cols-2">{children}</div>
  </fieldset>
)

export default function FleetForm({ item, onClose, onDone }: { item: FleetListItem | null; onClose: () => void; onDone: () => Promise<void> }) {
  const { busy, run, formRef, fieldErrors, formError } = useAction()
  const { delivery, labels: { machineTypes } } = useSite()
  const [form, setForm] = useState({
    name: item?.name ?? '',
    category: item?.category ?? 'EARTHMOVING',
    registrationOrAssetCode: item?.registrationOrAssetCode ?? '',
    monthlyRateKes: item ? String(item.monthlyRateKes) : '',
    dailyRateKes: item?.dailyRateKes != null ? String(item.dailyRateKes) : '',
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
      dailyRateKes: form.dailyRateKes.trim() ? parseNumber(form.dailyRateKes) : null,
      estimatedMobilizationKes: form.estimatedMobilizationKes ? parseNumber(form.estimatedMobilizationKes) : 0,
      currentMeterReading: form.currentMeterReading ? parseNumber(form.currentMeterReading) : null,
    }
    await staffSend(item ? `fleet/${item.id}` : 'fleet', item ? 'PATCH' : 'POST', body)
    await onDone()
  })

  const [usual, setUsual] = useState<Rates | null>(null)
  useEffect(() => {
    // Only a hint, so the form works without it.
    staffSend<Rates>('fleet/usual-rates').then(setUsual, () => {})
  }, [])
  const typical = usual?.[form.category]
  const rate = parseNumber(form.monthlyRateKes)
  const unusual = typical !== undefined && rate > 0 && (rate < typical[0] * 0.7 || rate > typical[1] * 1.3)
  const rateHint = typical && `${machineTypes[form.category]} usually go for ${kes(typical[0])} to ${kes(typical[1])}`

  return (
    <Dialog variant="drawer" title={item ? `Edit ${item.name}` : 'Add a unit'} description={item?.lockedBy ? `Held by ${item.lockedBy.referenceCode}. Rate changes apply to new requests only.` : undefined} onClose={onClose}>
      <form id="fleet-unit" ref={formRef} noValidate className="space-y-8" onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}>
        <Group title="Machine">
          <Field label="Name" error={fieldErrors.name} className="sm:col-span-2"><input placeholder="JCB 3CX Backhoe Loader" {...set('name')} /></Field>
          <Field label="Type" error={fieldErrors.category}><select {...set('category')}>{Object.entries(machineTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
          <Field label="Number plate or asset code" error={fieldErrors.registrationOrAssetCode}><input autoComplete="off" className="uppercase" placeholder="KHMA 318C" {...set('registrationOrAssetCode')} /></Field>
        </Group>

        <Group title="Pricing">
          <Field label="Monthly rate (KES)" hint={unusual ? undefined : rateHint} error={fieldErrors.monthlyRateKes}><input inputMode="numeric" className="tabular" {...set('monthlyRateKes')} /></Field>
          <Field label="Daily rate (KES)" hint="Optional. Leave blank for monthly-only units." error={fieldErrors.dailyRateKes}><input inputMode="numeric" className="tabular" placeholder="Monthly only" {...set('dailyRateKes')} /></Field>
          <Field label={`${capitalise(delivery.term)} from (KES)`} hint="Lowest usual mobilization fee" error={fieldErrors.estimatedMobilizationKes} className="sm:col-span-2"><input inputMode="numeric" className="tabular" {...set('estimatedMobilizationKes')} /></Field>
          {unusual && <Notice tone="warning" className="sm:col-span-2">{rateHint}. Check the type and the rate before you save.</Notice>}
        </Group>

        <Group title="Meter and papers">
          <Field label="Meter type" error={fieldErrors.meterUnit}><select {...set('meterUnit')}><option value="HOURS">Engine hours</option><option value="KM">Odometer (km)</option></select></Field>
          <Field label="Current reading" error={fieldErrors.currentMeterReading}><input inputMode="decimal" className="tabular" {...set('currentMeterReading')} /></Field>
          <Field label="NTSA inspection expires" error={fieldErrors.inspectionExpiry}><input type="date" {...set('inspectionExpiry')} /></Field>
          <Field label="Insurance expires" error={fieldErrors.insuranceExpiry}><input type="date" {...set('insuranceExpiry')} /></Field>
        </Group>

        <Group title="What clients see">
          <Field label="Specs" hint="One per line, as “Label: value”." error={parsed.badLine ? `“${parsed.badLine}” needs a label, a colon and a value.` : fieldErrors.specs} className="sm:col-span-2">
            <textarea rows={6} placeholder={'Year: 2021\nOperating weight: 8,070 kg'} value={specs} onChange={(e) => setSpecs(e.target.value)} />
          </Field>
          <Field label="Photo address" hint="Optional. Without one, clients see a drawing of the machine type." error={fieldErrors.imageUrl} className="sm:col-span-2"><input type="url" placeholder="https://" {...set('imageUrl')} /></Field>
        </Group>

        <DialogFooter>
          {formError && <Notice tone="error" className="mb-3">{formError}</Notice>}
          <div className="flex items-center justify-end gap-3">
            <button type="button" onClick={onClose} className="btn btn-plain">Cancel</button>
            <button type="submit" form="fleet-unit" disabled={busy || Boolean(parsed.badLine)} className="btn btn-primary">{busy ? 'Saving…' : item ? 'Save changes' : 'Add unit'}</button>
          </div>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
