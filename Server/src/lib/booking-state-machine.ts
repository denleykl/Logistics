import { Prisma, type Booking, type BookingStatus, type FleetItem, type PaymentMethod } from '@prisma/client'
import { config } from '../config'
import { addMonths } from './dates'
import { badRequest, conflict, notFound } from './errors'
import { calculateQuote, formatKes, upfrontDue } from './pricing'
import { prisma } from './prisma'

/**
 * The only place a booking changes status. Routes and the expiry worker call these functions, and
 * nothing else in the codebase writes Booking.status.
 */
const TRANSITIONS: Record<BookingStatus, readonly BookingStatus[]> = {
  PENDING_REVIEW: ['QUOTED', 'REJECTED', 'CANCELLED'],
  QUOTED: ['QUOTED', 'APPROVED', 'REJECTED', 'CANCELLED'], // QUOTED -> QUOTED is a revised quote
  APPROVED: ['PAID', 'CANCELLED'],
  PAID: ['ACTIVE', 'CANCELLED'],
  ACTIVE: ['OVERDUE', 'COMPLETED'],
  OVERDUE: ['COMPLETED'],
  COMPLETED: [],
  REJECTED: [],
  CANCELLED: [],
}

/** While a booking is in one of these, its machine is off the market. Keep in step with the partial unique index. */
export const LOCKING_STATUSES: BookingStatus[] = ['APPROVED', 'PAID', 'ACTIVE', 'OVERDUE']
const PAYABLE_STATUSES: BookingStatus[] = ['APPROVED', 'PAID', 'ACTIVE', 'OVERDUE', 'COMPLETED']

export const canTransition = (from: BookingStatus, to: BookingStatus) => TRANSITIONS[from].includes(to)

type Tx = Prisma.TransactionClient
export type BookingWithItem = Booking & { fleetItem: FleetItem }

const label = (status: BookingStatus) => status.toLowerCase().replace('_', ' ')

/** Locks the booking row so concurrent actions on it run one after the other. */
async function lockBooking(tx: Tx, bookingId: string): Promise<BookingWithItem> {
  await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`
  const booking = await tx.booking.findUnique({ where: { id: bookingId }, include: { fleetItem: true } })
  if (!booking) throw notFound('Booking')
  return booking
}

/** Locks the machine row. Always taken after the booking row, so two transactions cannot deadlock. */
async function lockFleetItem(tx: Tx, fleetItemId: string): Promise<FleetItem> {
  await tx.$queryRaw`SELECT "id" FROM "FleetItem" WHERE "id" = ${fleetItemId} FOR UPDATE`
  return tx.fleetItem.findUniqueOrThrow({ where: { id: fleetItemId } })
}

async function move(
  tx: Tx,
  booking: BookingWithItem,
  to: BookingStatus,
  input: {
    action: string
    staffUserId: string | null
    data?: Prisma.BookingUncheckedUpdateInput
    metadata?: Prisma.InputJsonObject
  },
): Promise<BookingWithItem> {
  if (!canTransition(booking.status, to)) {
    throw conflict(`${booking.referenceCode} is ${label(booking.status)}, so it cannot be moved to ${label(to)}.`, 'INVALID_TRANSITION')
  }
  const updated = await tx.booking.update({
    where: { id: booking.id },
    data: { ...input.data, status: to },
    include: { fleetItem: true },
  })
  await tx.auditLog.create({
    data: {
      bookingId: booking.id,
      fleetItemId: booking.fleetItemId,
      staffUserId: input.staffUserId,
      action: input.action,
      previousStatus: booking.status,
      newStatus: to,
      metadata: input.metadata,
    },
  })
  return updated
}

/** PENDING_REVIEW | QUOTED -> QUOTED */
export function sendQuote(
  bookingId: string,
  staffUserId: string,
  input: { mobilizationFee: number; applyVat: boolean; monthlyRate?: number; staffNotes?: string },
) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    const monthlyRate = input.monthlyRate ?? booking.monthlyRateSnapshot
    const quote = calculateQuote({ monthlyRate, months: booking.durationMonths, mobilizationFee: input.mobilizationFee, applyVat: input.applyVat })
    return move(tx, booking, 'QUOTED', {
      action: booking.status === 'QUOTED' ? 'QUOTE_REVISED' : 'QUOTE_SENT',
      staffUserId,
      data: {
        monthlyRateSnapshot: monthlyRate,
        mobilizationFee: input.mobilizationFee,
        vatAmount: quote.vatAmount,
        totalQuoteAmount: quote.total,
        staffNotes: input.staffNotes ?? booking.staffNotes,
        quotedAt: new Date(),
      },
      metadata: { monthlyRate, months: booking.durationMonths, mobilizationFee: input.mobilizationFee, vatAmount: quote.vatAmount, total: quote.total },
    })
  })
}

/** QUOTED -> APPROVED, taking the machine off the market. */
export function approve(bookingId: string, staffUserId: string) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    if (!canTransition(booking.status, 'APPROVED')) {
      throw conflict(`${booking.referenceCode} is ${label(booking.status)}. Send an official quote before approving.`, 'INVALID_TRANSITION')
    }
    const item = await lockFleetItem(tx, booking.fleetItemId)
    if (item.isBlacklisted) {
      throw conflict(`${item.name} (${item.registrationOrAssetCode}) is out of service: ${item.blacklistReason ?? 'no reason recorded'}.`, 'UNIT_BLACKLISTED')
    }
    const holder = await tx.booking.findFirst({
      where: { fleetItemId: item.id, status: { in: LOCKING_STATUSES }, id: { not: booking.id } },
      select: { referenceCode: true, status: true },
    })
    if (holder) {
      throw conflict(`${item.name} (${item.registrationOrAssetCode}) is already locked by ${holder.referenceCode}, which is ${label(holder.status)}.`, 'UNIT_LOCKED')
    }
    const now = new Date()
    const holdExpiresAt = new Date(now.getTime() + config.holdHours * 60 * 60 * 1000)
    return move(tx, booking, 'APPROVED', {
      action: 'ASSET_LOCKED',
      staffUserId,
      data: { approvedAt: now, holdExpiresAt },
      metadata: { holdExpiresAt: holdExpiresAt.toISOString() },
    })
  })
}

export type PaymentOutcome = 'PARTIAL' | 'PAID' | 'INSTALMENT'

/**
 * Records one verified receipt. An APPROVED booking becomes PAID once receipts cover month 1 plus
 * mobilization. Later months are recorded against the same booking without changing its status.
 */
export async function verifyPayment(
  bookingId: string,
  staffUserId: string,
  input: { method: Exclude<PaymentMethod, 'OTHER'>; reference: string; amountKes: number },
): Promise<{ booking: BookingWithItem; outcome: PaymentOutcome; due: number }> {
  try {
    return await prisma.$transaction(async (tx) => {
      const booking = await lockBooking(tx, bookingId)
      if (!PAYABLE_STATUSES.includes(booking.status)) {
        throw conflict(`${booking.referenceCode} is ${label(booking.status)}. Payments are recorded after approval.`, 'INVALID_TRANSITION')
      }
      await tx.payment.create({
        data: { bookingId, method: input.method, mpesaOrBankRef: input.reference, amountKes: input.amountKes, verifiedById: staffUserId },
      })
      const amountPaid = (booking.amountPaid ?? 0) + input.amountKes
      const due = upfrontDue(booking)
      const metadata = { method: input.method, reference: input.reference, amountKes: input.amountKes, amountPaid, upfrontDue: due }

      if (booking.status === 'APPROVED' && amountPaid >= due) {
        const paid = await move(tx, booking, 'PAID', {
          action: 'PAYMENT_VERIFIED',
          staffUserId,
          data: { amountPaid, paymentReference: input.reference, paidAt: new Date() },
          metadata,
        })
        return { booking: paid, outcome: 'PAID' as const, due }
      }
      const updated = await tx.booking.update({ where: { id: bookingId }, data: { amountPaid }, include: { fleetItem: true } })
      await tx.auditLog.create({
        data: { bookingId, fleetItemId: booking.fleetItemId, staffUserId, action: 'PAYMENT_VERIFIED', previousStatus: booking.status, newStatus: booking.status, metadata },
      })
      return { booking: updated, outcome: booking.status === 'APPROVED' ? ('PARTIAL' as const) : ('INSTALMENT' as const), due }
    })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const used = await prisma.payment.findUnique({ where: { mpesaOrBankRef: input.reference }, select: { booking: { select: { referenceCode: true } } } })
      throw conflict(`Receipt ${input.reference} has already been used${used ? ` on ${used.booking.referenceCode}` : ''}.`, 'DUPLICATE_PAYMENT')
    }
    throw error
  }
}

/** PAID -> ACTIVE. Needs the meter reading and the signed handover checklist. */
export function activate(
  bookingId: string,
  staffUserId: string,
  input: { startMeterReading: number; fuelLevel: string; conditionNotes?: string },
) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    if (!canTransition(booking.status, 'ACTIVE')) {
      throw conflict(`${booking.referenceCode} is ${label(booking.status)}. The upfront payment must be verified before handover.`, 'INVALID_TRANSITION')
    }
    const item = await lockFleetItem(tx, booking.fleetItemId)
    assertMeterNotBackwards(input.startMeterReading, item.currentMeterReading, 'last recorded reading')
    const activatedAt = new Date()
    const endDate = addMonths(activatedAt, booking.durationMonths)
    await tx.fleetItem.update({ where: { id: item.id }, data: { currentMeterReading: input.startMeterReading } })
    return move(tx, booking, 'ACTIVE', {
      action: 'LEASE_ACTIVATED',
      staffUserId,
      data: {
        startMeterReading: input.startMeterReading,
        handoverNotes: [`Fuel: ${input.fuelLevel}`, input.conditionNotes].filter(Boolean).join('\n'),
        activatedAt,
        endDate,
      },
      metadata: { startMeterReading: input.startMeterReading, fuelLevel: input.fuelLevel, checklistSigned: true, endDate: endDate.toISOString() },
    })
  })
}

/** ACTIVE | OVERDUE -> COMPLETED. The unit goes back on the market, or into maintenance if `blacklistReason` is given. */
export function complete(
  bookingId: string,
  staffUserId: string,
  input: { endMeterReading: number; returnNotes?: string; blacklistReason?: string },
) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    if (!canTransition(booking.status, 'COMPLETED')) {
      throw conflict(`${booking.referenceCode} is ${label(booking.status)}. Only a running lease can be completed.`, 'INVALID_TRANSITION')
    }
    await lockFleetItem(tx, booking.fleetItemId)
    assertMeterNotBackwards(input.endMeterReading, booking.startMeterReading, 'handover reading')
    const now = new Date()
    await tx.fleetItem.update({
      where: { id: booking.fleetItemId },
      data: {
        currentMeterReading: input.endMeterReading,
        ...(input.blacklistReason ? { isBlacklisted: true, blacklistReason: input.blacklistReason, blacklistedAt: now } : {}),
      },
    })
    const completed = await move(tx, booking, 'COMPLETED', {
      action: 'LEASE_COMPLETED',
      staffUserId,
      data: {
        endMeterReading: input.endMeterReading,
        completedAt: now,
        ...(input.returnNotes ? { handoverNotes: [booking.handoverNotes, `Return: ${input.returnNotes}`].filter(Boolean).join('\n') } : {}),
      },
      metadata: {
        endMeterReading: input.endMeterReading,
        usage: booking.startMeterReading === null ? null : input.endMeterReading - booking.startMeterReading,
        releasedTo: input.blacklistReason ? 'MAINTENANCE' : 'CATALOG',
      },
    })
    if (input.blacklistReason) {
      await tx.auditLog.create({
        data: { bookingId, fleetItemId: booking.fleetItemId, staffUserId, action: 'UNIT_BLACKLISTED', metadata: { reason: input.blacklistReason } },
      })
    }
    return completed
  })
}

/** Rejects or cancels. If the booking held a machine, leaving a locking status releases it. */
export function close(bookingId: string, staffUserId: string, to: 'REJECTED' | 'CANCELLED', reason: string) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    const releasedUnit = LOCKING_STATUSES.includes(booking.status)
    if (releasedUnit) await lockFleetItem(tx, booking.fleetItemId)
    return move(tx, booking, to, {
      action: to === 'REJECTED' ? 'BOOKING_REJECTED' : 'BOOKING_CANCELLED',
      staffUserId,
      data: { closureReason: reason },
      metadata: { reason, releasedUnit, ...(booking.amountPaid ? { refundToReview: formatKes(booking.amountPaid) } : {}) },
    })
  })
}

/** ACTIVE -> OVERDUE, by the expiry worker. Returns null if staff got there first. */
export function markOverdue(bookingId: string) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    if (booking.status !== 'ACTIVE' || !booking.endDate || booking.endDate > new Date()) return null
    return move(tx, booking, 'OVERDUE', {
      action: 'LEASE_OVERDUE',
      staffUserId: null,
      metadata: { automated: true, endDate: booking.endDate.toISOString() },
    })
  })
}

function assertMeterNotBackwards(reading: number, previous: number | null, previousLabel: string) {
  if (previous !== null && reading < previous) {
    throw badRequest(`The meter reading (${reading.toLocaleString('en-KE')}) is below the ${previousLabel} (${previous.toLocaleString('en-KE')}).`, 'METER_BACKWARDS')
  }
}
