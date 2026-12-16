import type { BookingStatus, FleetCategory, MeterUnit } from './types'

const number = new Intl.NumberFormat('en-KE', { maximumFractionDigits: 1 })
const TIME_ZONE = 'Africa/Nairobi'

/** Uses a non-breaking space, so "KES" never separates from its amount. */
export const kes = (amount: number) => `KES\u00a0${number.format(amount)}`
export const meter = (value: number | null, unit: MeterUnit) => (value === null ? 'Not recorded' : `${number.format(value)} ${unit === 'HOURS' ? 'hrs' : 'km'}`)
export const months = (n: number) => `${n} ${n === 1 ? 'month' : 'months'}`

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
