import { config } from '../config'
import { markOverdue } from './booking-state-machine'
import { DAY_MS } from './dates'
import { notifyClient, notifyStaff } from './notifications'
import { prisma } from './prisma'

const REMINDER_DAYS = 7
let running = false

/**
 * One pass: send 7-day reminders, flag expired leases OVERDUE, alert staff.
 *
 * Safe to run as often as you like, and on several servers at once. Each message is claimed by setting
 * its timestamp from null in a single UPDATE, so only one process wins it. If every channel fails, the
 * claim is released and the next pass tries again.
 */
export async function runLeaseExpirySweep(): Promise<{ reminded: number; overdue: number; alerted: number } | null> {
  if (running) return null
  running = true
  try {
    const now = new Date()
    const result = { reminded: 0, overdue: 0, alerted: 0 }

    const expiring = await prisma.booking.findMany({
      where: { status: 'ACTIVE', expiryReminderSentAt: null, endDate: { gt: now, lte: new Date(now.getTime() + REMINDER_DAYS * DAY_MS) } },
      include: { fleetItem: true },
    })
    for (const booking of expiring) {
      const claim = await prisma.booking.updateMany({
        where: { id: booking.id, status: 'ACTIVE', expiryReminderSentAt: null },
        data: { expiryReminderSentAt: now },
      })
      if (claim.count === 0) continue
      if (await notifyClient('EXPIRY_REMINDER', booking)) result.reminded++
      else await prisma.booking.update({ where: { id: booking.id }, data: { expiryReminderSentAt: null } })
    }

    const expired = await prisma.booking.findMany({ where: { status: 'ACTIVE', endDate: { lte: now } }, select: { id: true } })
    for (const { id } of expired) if (await markOverdue(id)) result.overdue++

    const unalerted = await prisma.booking.findMany({ where: { status: 'OVERDUE', overdueAlertSentAt: null }, include: { fleetItem: true } })
    for (const booking of unalerted) {
      const claim = await prisma.booking.updateMany({
        where: { id: booking.id, status: 'OVERDUE', overdueAlertSentAt: null },
        data: { overdueAlertSentAt: now },
      })
      if (claim.count === 0) continue
      if (await notifyStaff('LEASE_OVERDUE', booking)) result.alerted++
      else await prisma.booking.update({ where: { id: booking.id }, data: { overdueAlertSentAt: null } })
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
