import type { BookingStatus, BreakdownCategory, FleetCategory, MeterUnit } from './types'

const number = new Intl.NumberFormat('en-KE', { maximumFractionDigits: 1 })
const TIME_ZONE = 'Africa/Nairobi'

/** Uses a non-breaking space, so "KES" never separates from its amount. */
export const kes = (amount: number) => `KES\u00a0${number.format(amount)}`
export const meter = (value: number | null, unit: MeterUnit) => (value === null ? 'Not recorded' : `${number.format(value)} ${unit === 'HOURS' ? 'hrs' : 'km'}`)
export const months = (n: number) => `${n} ${n === 1 ? 'month' : 'months'}`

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

/** For machines not quoted yet. A booking brings its own label. Heavy plant cannot drive to site, so it goes on a low-bed. Delivery is always one way: return collection is quoted separately. */
export const deliveryLabel = (category: FleetCategory) => (category === 'EARTHMOVING' || category === 'HEAVY_EXCAVATION' ? 'One-way low-bed delivery' : 'One-way delivery')

export const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`
/** Calendar days in Nairobi from one moment to another. Lost days are counted this way, and never as less than 1. */
export const daysBetween = (from: Date | string, to: Date | string) => Math.round((Date.parse(isoDay(to)) - Date.parse(isoDay(from))) / 86_400_000)

export const BREAKDOWNS: Record<BreakdownCategory, string> = {
  MECHANICAL_HYDRAULIC: 'Mechanical or hydraulic',
  ELECTRICAL: 'Electrical',
  OPERATOR_SITE_DAMAGE: 'Operator or site damage',
  ROUTINE_SERVICE: 'Routine service',
}

export const CATEGORIES: Record<FleetCategory, string> = {
  LIGHT_COMMERCIAL: 'Pickups',
  MEDIUM_CARGO: 'Cargo trucks',
  HEAVY_HAULAGE: 'Tippers',
  EARTHMOVING: 'Backhoe loaders',
  HEAVY_EXCAVATION: 'Excavators',
}

export const STATUS_LABELS: Record<BookingStatus, string> = {
  PENDING_REVIEW: 'Pending review',
  QUOTED: 'Quoted',
  APPROVED: 'Approved',
  PAID: 'Paid',
  ACTIVE: 'Active',
  OVERDUE: 'Overdue',
  COMPLETED: 'Completed',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
}
