import { prisma } from './prisma'
import { sendEmail } from './email'

export async function notifyEmail(bookingId: string | null, event: string, to: string, subject: string, html: string) {
  if (bookingId) {
    const sentRecord = await prisma.notificationLog.findFirst({ where: { bookingId, event, status: 'SENT' } })
    if (sentRecord) return true
  }
  const sent = await sendEmail({ to, subject, html })
  await prisma.notificationLog.create({ data: { bookingId, event, recipient: to, status: sent ? 'SENT' : 'FAILED', failureMessage: sent ? null : 'Email provider failed to accept the message.' } })
  return sent
}
