import type { FleetItem } from '@prisma/client'
import { addDays, addInclusiveDays, addMonths, formatDate, nairobiDay } from './dates'
import type { LeaseUnit } from './pricing'
import { HttpError } from './errors'

export const COMPLIANCE_ALERT_DAYS = 14

export type ComplianceKind = 'INSURANCE' | 'NTSA'
export interface ExpiredDocument {
  kind: ComplianceKind
  label: string
  expiry: Date
}

type ComplianceUnit = Pick<FleetItem, 'name' | 'registrationOrAssetCode' | 'insuranceExpiry' | 'inspectionExpiry'>

const formatUnit = (unit: Pick<FleetItem, 'name' | 'registrationOrAssetCode'>) => `${unit.name} (${unit.registrationOrAssetCode})`

const docsOf = (unit: Pick<FleetItem, 'insuranceExpiry' | 'inspectionExpiry'>): { kind: ComplianceKind; label: string; expiry: Date | null }[] => [
  { kind: 'INSURANCE', label: 'insurance', expiry: unit.insuranceExpiry },
  { kind: 'NTSA', label: 'NTSA inspection', expiry: unit.inspectionExpiry },
]

/** Insurance or NTSA inspection documents whose expiry date is strictly before today (Nairobi). */
export function expiredDocuments(unit: Pick<FleetItem, 'insuranceExpiry' | 'inspectionExpiry'>, now = new Date()): ExpiredDocument[] {
  const today = nairobiDay(now)
  return docsOf(unit).filter((d): d is ExpiredDocument => d.expiry !== null && nairobiDay(d.expiry) < today)
}

/** Hard block for dispatching a unit (handover or breakdown replacement swap) with expired papers. */
export function assertComplianceCurrent(unit: ComplianceUnit, now: Date, verb: string): void {
  const expired = expiredDocuments(unit, now)
  if (!expired.length) return
  const parts = expired.map((d) => `${d.label} (expired ${formatDate(d.expiry)})`)
  throw new HttpError(400, `${formatUnit(unit)} cannot be ${verb}: ${parts.join(' and ')}. Update the papers in Fleet first.`, 'COMPLIANCE_EXPIRED')
}

/** Soft warnings returned when approving a booking whose machines have lapsed or soon-expiring papers. */
export function approvalComplianceWarnings(
  items: { fleetItem: ComplianceUnit; startDate: Date | null; leaseUnit?: LeaseUnit; duration?: number; durationMonths: number }[],
  now = new Date(),
): string[] {
  const today = nairobiDay(now)
  const warnings: string[] = []
  for (const item of items) {
    const base = item.startDate && nairobiDay(item.startDate) > today ? item.startDate : now
    const count = item.duration ?? item.durationMonths
    const expectedEnd = item.leaseUnit === 'DAYS' ? addInclusiveDays(base, count) : addMonths(base, count)
    const endDay = nairobiDay(expectedEnd)
    for (const { label, expiry } of docsOf(item.fleetItem)) {
      if (!expiry) continue
      const expiryDay = nairobiDay(expiry)
      const name = label.charAt(0).toUpperCase() + label.slice(1)
      if (expiryDay < today) {
        warnings.push(`${formatUnit(item.fleetItem)}: ${name} expired on ${formatDate(expiry)}. Renew before handover.`)
      } else if (expiryDay <= endDay) {
        warnings.push(`${formatUnit(item.fleetItem)}: ${name} expires on ${formatDate(expiry)}, before this lease ends (${formatDate(expectedEnd)}).`)
      }
    }
  }
  return warnings
}

/** True when a non-null expiry date has already passed or falls within `windowDays` calendar days (Nairobi). */
export function isExpiringWithinWindow(expiry: Date | null, now = new Date(), windowDays = COMPLIANCE_ALERT_DAYS): boolean {
  return expiry !== null && nairobiDay(expiry) <= nairobiDay(addDays(now, windowDays))
}

export type ComplianceStatus = 'EXPIRED' | 'EXPIRING_SOON' | 'OK'

/** Overall document status for a unit as of today (Nairobi): expired, expiring within 14 days, or OK. */
export function complianceStatus(
  unit: Pick<FleetItem, 'insuranceExpiry' | 'inspectionExpiry'>,
  now = new Date(),
  windowDays = COMPLIANCE_ALERT_DAYS,
): ComplianceStatus {
  if (expiredDocuments(unit, now).length > 0) return 'EXPIRED'
  if (isExpiringWithinWindow(unit.insuranceExpiry, now, windowDays) || isExpiringWithinWindow(unit.inspectionExpiry, now, windowDays)) {
    return 'EXPIRING_SOON'
  }
  return 'OK'
}
