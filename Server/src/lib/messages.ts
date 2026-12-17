import type { BookingMessage, MessageAuthor, Prisma } from '@prisma/client'
import { HttpError, notFound } from './errors'
import { prisma } from './prisma'

/**
 * The conversation on a booking, which the client reads on their private page and staff in the drawer.
 * CLIENT and STAFF entries are typed. SYSTEM entries are written by the booking steps themselves (`tell` in
 * booking-state-machine.ts). Internal notes live elsewhere and are never read here.
 */
const PER_HOUR = 20
/** The newest ones shown. Older ones stay in the database. */
const SHOWN = 200

/** Adds what a client or a member of staff wrote. A client can send a few an hour, counted per booking so that changing address does not help. */
export function postMessage(bookingId: string, body: string, staffUserId: string | null) {
  return prisma.$transaction(async (tx) => {
    const [booking] = await tx.$queryRaw<{ status: string }[]>`SELECT "status"::text FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`
    if (!booking) throw notFound('Booking')
    if (!staffUserId) {
      const recent = await tx.bookingMessage.count({ where: { bookingId, author: 'CLIENT', createdAt: { gt: new Date(Date.now() - 60 * 60_000) } } })
      if (recent >= PER_HOUR) throw new HttpError(429, 'You have sent many messages in the last hour. We have them all. If it is urgent, please call us.', 'RATE_LIMITED')
    }
    // While a quote is open, remember which version they were talking about.
    const revision = booking.status === 'QUOTED' ? await tx.quoteRevision.findFirst({ where: { bookingId }, orderBy: { number: 'desc' }, select: { id: true } }) : null
    return tx.bookingMessage.create({ data: { bookingId, author: staffUserId ? 'STAFF' : 'CLIENT', body, staffUserId, revisionId: revision?.id } })
  })
}

const details = { staffUser: { select: { name: true } }, revision: { select: { number: true } } } satisfies Prisma.BookingMessageInclude
type Entry = BookingMessage & { staffUser: { name: string } | null; revision: { number: number } | null }

/** Oldest first. */
export const messagesOf = async (bookingId: string): Promise<Entry[]> =>
  (await prisma.bookingMessage.findMany({ where: { bookingId }, include: details, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: SHOWN })).reverse()

/** What the client gets: who it is from, never which member of staff. */
export const publicMessages = (messages: Entry[]) => messages.map(({ id, author, body, createdAt, revision }) => ({ id, author, body, createdAt, revision: revision?.number ?? null }))

/** The client wrote last, so someone owes them an answer. Entries made by the system do not count. */
export const isAwaitingReply = (latest: { author: MessageAuthor }[]) => latest[0]?.author === 'CLIENT'
