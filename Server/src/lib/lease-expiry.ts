import type { BookingStatus } from '@prisma/client'
import { config } from '../config'
import { rules } from '../settings'
import { paidThrough } from './billing'
import { backfillPaidThrough, isOnHold, markOverdue, unitLabel, withItems, type BookingWithItems, type ItemWithUnit } from './booking-state-machine'
import { COMPLIANCE_ALERT_DAYS, isExpiringWithinWindow, type ComplianceKind } from './compliance'
import { addDays, nairobiDay } from './dates'
import { notifyClient, notifyComplianceExpiry, notifyStaff } from './notifications'
import { prisma } from './prisma'

let running = false

type SentFlag = 'expiryReminderSentAt' | 'overdueAlertSentAt' | 'paymentReminderSentAt' | 'paymentLateAlertSentAt'
type DateField = 'endDate' | 'paidThroughDate'

/**
 * Machines on site that still need this message, in groups of one booking each. Machines stopped by a
 * fault of ours are left out until it is resolved, because their dates are about to move.
 */
async function unsent(flag: SentFlag, field: DateField, window: { gt?: Date; lte: Date }, status?: BookingStatus) {
  const bookings = await prisma.booking.findMany({
    where: { ...(status ? { status } : {}), items: { some: { itemStatus: 'ON_SITE', [field]: window, [flag]: null } } },
    include: withItems,
  })
  const wanted = (booking: BookingWithItems, item: ItemWithUnit) => {
    const date = item[field]
    if (item.itemStatus !== 'ON_SITE' || item[flag] !== null || isOnHold(item)) return false
    if (date === null || date > window.lte || (window.gt && date <= window.gt)) return false
    if (field === 'paidThroughDate') {
      // Daily hires are 100% upfront; never send monthly payment reminders or late-payment alerts.
      if (item.leaseUnit === 'DAYS') return false
      return paidThrough(booking, item).months < item.duration
    }
    // 1-day hires start and end on the same day, so skip advance expiry reminders.
    if (flag === 'expiryReminderSentAt' && item.leaseUnit === 'DAYS' && item.duration <= 1) return false
    return true
  }
  return bookings.map((booking) => ({ booking, items: booking.items.filter((i) => wanted(booking, i)) })).filter(({ items }) => items.length)
}

/**
 * Sends one message for these machines. They are claimed first by setting their timestamp from null in a
 * single UPDATE, so only one process wins. If every channel fails, the claim is released for the next pass.
 */
async function sendOnce(flag: SentFlag, items: ItemWithUnit[], now: Date, deliver: () => Promise<boolean>) {
  const ids = items.map((i) => i.id)
  const claim = await prisma.bookingItem.updateMany({ where: { id: { in: ids }, itemStatus: 'ON_SITE', [flag]: null }, data: { [flag]: now } })
  if (claim.count === 0) return false
  if (await deliver()) return true
  await prisma.bookingItem.updateMany({ where: { id: { in: ids } }, data: { [flag]: null } })
  return false
}

/** Atomically claims a compliance alert only if the stored expiry still matches the read value. */
export async function claimComplianceAlert(
  id: string,
  expiryField: 'insuranceExpiry' | 'inspectionExpiry',
  alertField: 'insuranceExpiryAlertSentAt' | 'ntsaExpiryAlertSentAt',
  expiry: Date,
  now: Date,
): Promise<boolean> {
  const claim = await prisma.fleetItem.updateMany({
    where: { id, isBlacklisted: false, [expiryField]: expiry, [alertField]: null },
    data: { [alertField]: now },
  })
  return claim.count > 0
}

/**
 * One pass: reminders for leases that end and for months that fall due, bookings with a late
 * machine flagged OVERDUE, and staff alerts for both. Counts are messages, and machines on one booking
 * that are due together share a message.
 *
 * Safe to run as often as you like, and on several servers at once.
 */
export async function runLeaseExpirySweep(): Promise<{ reminded: number; overdue: number; alerted: number } | null> {
  if (running) return null
  running = true
  try {
    const now = new Date()
    const soon = { gt: now, lte: addDays(now, rules.reminderDays) }
    const result = { reminded: 0, overdue: 0, alerted: 0 }

    // Machines that were already on site when paid-through dates were introduced.
    const untracked = await prisma.booking.findMany({ where: { items: { some: { itemStatus: 'ON_SITE', activatedAt: { not: null }, paidThroughDate: null } } }, select: { id: true } })
    for (const { id } of untracked) await backfillPaidThrough(id)

    for (const { booking, items } of await unsent('expiryReminderSentAt', 'endDate', soon)) {
      if (await sendOnce('expiryReminderSentAt', items, now, () => notifyClient('EXPIRY_REMINDER', booking, { items }))) result.reminded++
    }
    for (const { booking, items } of await unsent('paymentReminderSentAt', 'paidThroughDate', soon)) {
      if (await sendOnce('paymentReminderSentAt', items, now, () => notifyClient('PAYMENT_REMINDER', booking, { items }))) result.reminded++
    }

    const expired = await prisma.booking.findMany({ where: { status: 'ACTIVE', items: { some: { itemStatus: 'ON_SITE', endDate: { lte: now } } } }, select: { id: true } })
    for (const { id } of expired) if (await markOverdue(id)) result.overdue++

    for (const { booking, items } of await unsent('overdueAlertSentAt', 'endDate', { lte: now }, 'OVERDUE')) {
      if (await sendOnce('overdueAlertSentAt', items, now, () => notifyStaff('LEASE_OVERDUE', booking, items))) result.alerted++
    }
    for (const { booking, items } of await unsent('paymentLateAlertSentAt', 'paidThroughDate', { lte: now })) {
      if (await sendOnce('paymentLateAlertSentAt', items, now, () => notifyStaff('PAYMENT_LATE', booking, items))) result.alerted++
    }

    // Expired payment holds: alert only (never auto-cancel; finance may not have logged the receipt yet).
    const expiredHolds = await prisma.booking.findMany({
      where: { status: 'APPROVED', holdExpiresAt: { lt: now }, holdExpiryAlertSentAt: null },
      include: withItems,
    })
    for (const booking of expiredHolds) {
      const claim = await prisma.booking.updateMany({
        where: { id: booking.id, status: 'APPROVED', holdExpiresAt: { lt: now }, holdExpiryAlertSentAt: null },
        data: { holdExpiryAlertSentAt: now },
      })
      if (claim.count === 0) continue
      if (await notifyStaff('HOLD_EXPIRED', booking)) {
        await prisma.auditLog.create({
          data: {
            bookingId: booking.id,
            action: 'HOLD_EXPIRED_ALERTED',
            previousStatus: 'APPROVED',
            newStatus: 'APPROVED',
            metadata: { automated: true, holdExpiresAt: booking.holdExpiresAt?.toISOString() ?? null },
          },
        })
        result.alerted++
      } else {
        await prisma.booking.updateMany({ where: { id: booking.id, holdExpiryAlertSentAt: now }, data: { holdExpiryAlertSentAt: null } })
      }
    }

    // 14-day insurance & NTSA expiry alerts for active fleet units.
    const cutoff = addDays(now, COMPLIANCE_ALERT_DAYS + 1)
    const checks: { kind: ComplianceKind; expiryField: 'insuranceExpiry' | 'inspectionExpiry'; alertField: 'insuranceExpiryAlertSentAt' | 'ntsaExpiryAlertSentAt'; action: string }[] = [
      { kind: 'INSURANCE', expiryField: 'insuranceExpiry', alertField: 'insuranceExpiryAlertSentAt', action: 'INSURANCE_EXPIRY_ALERTED' },
      { kind: 'NTSA', expiryField: 'inspectionExpiry', alertField: 'ntsaExpiryAlertSentAt', action: 'NTSA_EXPIRY_ALERTED' },
    ]
    for (const { kind, expiryField, alertField, action } of checks) {
      const units = await prisma.fleetItem.findMany({
        where: { isBlacklisted: false, [expiryField]: { not: null, lte: cutoff }, [alertField]: null },
        select: { id: true, name: true, registrationOrAssetCode: true, insuranceExpiry: true, inspectionExpiry: true },
      })
      for (const unit of units) {
        const expiry = unit[expiryField]
        if (!isExpiringWithinWindow(expiry, now) || !expiry) continue
        if (!(await claimComplianceAlert(unit.id, expiryField, alertField, expiry, now))) continue
        if (await notifyComplianceExpiry(unit, kind, expiry, now)) {
          await prisma.auditLog.create({
            data: {
              fleetItemId: unit.id,
              action,
              metadata: { automated: true, unit: unitLabel(unit), expiryDate: expiry.toISOString(), expired: nairobiDay(expiry) < nairobiDay(now) },
            },
          })
          result.alerted++
        } else {
          await prisma.fleetItem.updateMany({ where: { id: unit.id, [alertField]: now }, data: { [alertField]: null } })
        }
      }
    }
    return result
  } finally {
    running = false
  }
}

/** Runs a sweep now and then on an interval. Returns a function that stops it. */
export function startLeaseExpiryWorker(): () => void {
  const sweep = async () => {
    try {
      const result = await runLeaseExpirySweep()
      if (result && (result.reminded || result.overdue || result.alerted)) console.log('[lease-expiry]', result)
    } catch (error) {
      console.error('[lease-expiry] sweep failed, will retry:', error instanceof Error ? error.message : error)
    }
  }
  void sweep()
  const timer = setInterval(sweep, config.expirySweepMinutes * 60_000)
  return () => clearInterval(timer)
}
