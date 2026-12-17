import type { BookingStatus, Prisma } from '@prisma/client'
import { config } from '../config'
import { markOverdue, withItems, type ItemWithUnit } from './booking-state-machine'
import { DAY_MS } from './dates'
import { notifyClient, notifyStaff } from './notifications'
import { prisma } from './prisma'

const REMINDER_DAYS = 7
let running = false

type SentFlag = 'expiryReminderSentAt' | 'overdueAlertSentAt'

/** Machines on site that still need this message, in groups of one booking each. */
async function unsent(flag: SentFlag, endDate: Prisma.DateTimeNullableFilter, status?: BookingStatus) {
  const bookings = await prisma.booking.findMany({
    where: { ...(status ? { status } : {}), items: { some: { itemStatus: 'ON_SITE', endDate, [flag]: null } } },
    include: withItems,
  })
  const [from, to] = [endDate.gt as Date | undefined, endDate.lte as Date]
  return bookings.map((booking) => ({
    booking,
    items: booking.items.filter((i) => i.itemStatus === 'ON_SITE' && i[flag] === null && i.endDate && i.endDate <= to && (!from || i.endDate > from)),
  }))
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

/**
 * One pass: send 7-day reminders, flag bookings with a late machine OVERDUE, alert staff. Counts are
 * messages, and machines on one booking that end together share a message.
 *
 * Safe to run as often as you like, and on several servers at once.
 */
export async function runLeaseExpirySweep(): Promise<{ reminded: number; overdue: number; alerted: number } | null> {
  if (running) return null
  running = true
  try {
    const now = new Date()
    const result = { reminded: 0, overdue: 0, alerted: 0 }

    for (const { booking, items } of await unsent('expiryReminderSentAt', { gt: now, lte: new Date(now.getTime() + REMINDER_DAYS * DAY_MS) })) {
      if (await sendOnce('expiryReminderSentAt', items, now, () => notifyClient('EXPIRY_REMINDER', booking, { items }))) result.reminded++
    }

    const expired = await prisma.booking.findMany({ where: { status: 'ACTIVE', items: { some: { itemStatus: 'ON_SITE', endDate: { lte: now } } } }, select: { id: true } })
    for (const { id } of expired) if (await markOverdue(id)) result.overdue++

    for (const { booking, items } of await unsent('overdueAlertSentAt', { lte: now }, 'OVERDUE')) {
      if (await sendOnce('overdueAlertSentAt', items, now, () => notifyStaff('LEASE_OVERDUE', booking, items))) result.alerted++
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
