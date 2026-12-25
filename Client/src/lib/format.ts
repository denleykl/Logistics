import type { BreakdownCategory, ClientType, LeaseUnit, MeterUnit } from './types'

const number = new Intl.NumberFormat('en-KE', { maximumFractionDigits: 1 })
const TIME_ZONE = 'Africa/Nairobi'

/** Uses a non-breaking space, so "KES" never separates from its amount. */
export const kes = (amount: number) => `KES\u00a0${number.format(amount)}`
export const meter = (value: number | null, unit: MeterUnit) => (value === null ? 'Not recorded' : `${number.format(value)} ${unit === 'HOURS' ? 'hrs' : 'km'}`)
export const months = (n: number) => `${n} ${n === 1 ? 'month' : 'months'}`

/** "3 days" or "3 months" depending on lease unit. */
export const hireLength = (item: { leaseUnit?: LeaseUnit; duration?: number; durationMonths: number }) =>
  item.leaseUnit === 'DAYS' ? days(item.duration ?? item.durationMonths) : months(item.duration ?? item.durationMonths)

/** "3 months", "3 days", or a combined range when machines on a booking differ. */
export function durationRange(items: { leaseUnit?: LeaseUnit; duration?: number; durationMonths: number }[]) {
  const dayItems = items.filter((i) => i.leaseUnit === 'DAYS')
  const monthItems = items.filter((i) => i.leaseUnit !== 'DAYS')
  const parts: string[] = []
  if (dayItems.length) {
    const vals = dayItems.map((i) => i.duration ?? i.durationMonths)
    const [least, most] = [Math.min(...vals), Math.max(...vals)]
    parts.push(least === most ? days(most) : `${least} to ${days(most)}`)
  }
  if (monthItems.length) {
    const vals = monthItems.map((i) => i.duration ?? i.durationMonths)
    const [least, most] = [Math.min(...vals), Math.max(...vals)]
    parts.push(least === most ? months(most) : `${least} to ${months(most)}`)
  }
  return parts.join(', ')
}

/** "3 months", or "1 to 6 months" when the machines on a booking differ. */
export function monthsRange(items: { durationMonths: number }[]) {
  const all = items.map((i) => i.durationMonths)
  const [least, most] = [Math.min(...all), Math.max(...all)]
  return least === most ? months(most) : `${least} to ${months(most)}`
}

export const date = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { timeZone: TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric' }) : 'Not set'
export const dateTime = (iso: string) =>
  `${date(iso)}, ${new Date(iso).toLocaleTimeString('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit' })}`
/** YYYY-MM-DD in Nairobi, for date inputs. */
export const isoDay = (value: Date | string) => new Date(value).toLocaleDateString('en-CA', { timeZone: TIME_ZONE })

/** A sole trader often gives the same name as person and company. Show it once. */
export function clientNames({ clientName, companyName }: { clientName: string; companyName: string }): { main: string; contact: string | null } {
  const normal = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()
  return { main: companyName, contact: normal(clientName) === normal(companyName) ? null : clientName }
}

/** 0.16 -> "16%" */
export const percent = (rate: number) => `${Number((rate * 100).toFixed(2))}%`

export const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`
/** Calendar days in local EAT from one moment to another. Lost days are counted this way, and never as less than 1. */
export const daysBetween = (from: Date | string, to: Date | string) => Math.round((Date.parse(isoDay(to)) - Date.parse(isoDay(from))) / 86_400_000)
/** Inclusive calendar days between two YYYY-MM-DD dates: Mon to Mon is 1, Mon to Wed is 3. */
export const inclusiveDays = (startIso: string, endIso: string) =>
  Math.round((Date.parse(`${endIso}T00:00:00Z`) - Date.parse(`${startIso}T00:00:00Z`)) / 86_400_000) + 1
/** Shifts a YYYY-MM-DD date string by whole days. */
export function addDaysIso(startIso: string, offset: number) {
  const ms = Date.parse(`${startIso}T00:00:00Z`)
  if (Number.isNaN(ms)) return ''
  return new Date(ms + offset * 86_400_000).toISOString().slice(0, 10)
}

export const CLIENT_TYPES: Record<ClientType, string> = {
  KENYAN: 'Kenyan business or person',
  FOREIGN: 'Foreign company or person',
  TAX_EXEMPT: 'Tax-exempt in Kenya',
}
export const BREAKDOWNS: Record<BreakdownCategory, string> = {
  MECHANICAL_HYDRAULIC: 'Mechanical or hydraulic',
  ELECTRICAL: 'Electrical',
  OPERATOR_SITE_DAMAGE: 'Operator or site damage',
  ROUTINE_SERVICE: 'Routine service',
}
