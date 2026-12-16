import { prisma } from './prisma'
import { escapeHtml } from './html'
import { notifyEmail } from './notifications'

export async function alertUpcomingLeaseExpiries() {
  const now = new Date()
  const fiveDays = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000)
  const reminderKey = `LEASE_EXPIRY_${now.toISOString().slice(0, 10)}`
  const bookings = await prisma.booking.findMany({
    where: { status: 'ACTIVE', endDate: { gte: now, lte: fiveDays } },
    include: { vehicle: true },
  })
  const staffInbox = process.env.STAFF_NOTIFICATION_EMAIL ?? 'dispatch@yourdomain.com'
  for (const booking of bookings) {
    const existing = await prisma.notificationLog.findFirst({ where: { bookingId: booking.id, event: reminderKey } })
    if (existing) continue
    await notifyEmail(
      booking.id,
      reminderKey,
      staffInbox,
      `Lease ending soon — ${booking.referenceCode}`,
      `<p>Lease ${escapeHtml(booking.referenceCode)} ends on ${booking.endDate?.toLocaleDateString('en-KE')}.</p><p>Equipment: ${escapeHtml(booking.vehicle?.type ?? 'equipment')}. Contact ${escapeHtml(booking.customerName)} to discuss extension or prepare to release the vehicle.</p>`,
    )
  }
}

export function scheduleLeaseExpiryAlerts() {
  const run = async () => {
    try {
      await alertUpcomingLeaseExpiries()
    } catch (error) {
      console.error('Lease expiry alert job failed:', error)
    }
    const next = new Date()
    next.setUTCHours(24, 5, 0, 0)
    setTimeout(run, Math.max(1000, next.getTime() - Date.now()))
  }
  void run()
}
