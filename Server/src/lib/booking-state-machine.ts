import { Prisma, type Booking, type BookingItem, type BookingItemStatus, type BookingStatus, type FleetItem, type PaymentMethod } from '@prisma/client'
import { config } from '../config'
import { addMonths } from './dates'
import { badRequest, conflict, notFound } from './errors'
import { calculateQuote, formatKes, liveItems, upfrontDue } from './pricing'
import { prisma } from './prisma'

/**
 * The only place a booking, or a machine in one, changes status. Routes and the expiry worker call
 * these functions, and nothing else in the codebase writes Booking.status or BookingItem.itemStatus.
 *
 * A booking's status covers the paperwork for all its machines. From delivery onwards each machine moves
 * on its own, and the booking follows: ACTIVE from the first delivery, OVERDUE while any machine on site
 * is past its end date, COMPLETED when the last one is back.
 */
const TRANSITIONS: Record<BookingStatus, readonly BookingStatus[]> = {
  PENDING_REVIEW: ['QUOTED', 'REJECTED', 'CANCELLED'],
  QUOTED: ['APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['PAID', 'CANCELLED'],
  PAID: ['ACTIVE', 'CANCELLED'],
  ACTIVE: ['OVERDUE', 'COMPLETED'],
  OVERDUE: ['ACTIVE', 'COMPLETED'], // back to ACTIVE when the late machine returns and others are still working
  COMPLETED: [],
  REJECTED: [],
  CANCELLED: [],
}
export const canTransition = (from: BookingStatus, to: BookingStatus) => TRANSITIONS[from].includes(to)

/** While a machine is in one of these, it is off the market. Keep in step with the partial unique index. */
export const LOCKING_ITEM_STATUSES: BookingItemStatus[] = ['RESERVED', 'ON_SITE']
/** Bookings a client can still pay against. */
export const PAYABLE_STATUSES: BookingStatus[] = ['APPROVED', 'PAID', 'ACTIVE', 'OVERDUE', 'COMPLETED']
const DELIVERABLE_STATUSES: BookingStatus[] = ['PAID', 'ACTIVE', 'OVERDUE']

type Tx = Prisma.TransactionClient
export type ItemWithUnit = BookingItem & { fleetItem: FleetItem }
export type BookingWithItems = Booking & { items: ItemWithUnit[] }
export const withItems = { items: { include: { fleetItem: true }, orderBy: [{ position: 'asc' }, { id: 'asc' }] } } satisfies Prisma.BookingInclude

const label = (status: BookingStatus | BookingItemStatus) => status.toLowerCase().replace('_', ' ')
export const unitLabel = (unit: Pick<FleetItem, 'name' | 'registrationOrAssetCode'>) => `${unit.name} (${unit.registrationOrAssetCode})`
const unitsOf = (items: ItemWithUnit[]) => items.map((i) => unitLabel(i.fleetItem))

/** Locks the booking row so concurrent actions on it, or on any of its machines, run one after the other. */
async function lockBooking(tx: Tx, bookingId: string): Promise<BookingWithItems> {
  await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`
  const booking = await tx.booking.findUnique({ where: { id: bookingId }, include: withItems })
  if (!booking) throw notFound('Booking')
  return booking
}

/** Locks machine rows. Always after the booking row and always in the same order, so transactions cannot deadlock. */
async function lockUnits(tx: Tx, ids: string[]): Promise<FleetItem[]> {
  await tx.$queryRaw`SELECT "id" FROM "FleetItem" WHERE "id" IN (${Prisma.join(ids)}) ORDER BY "id" FOR UPDATE`
  return tx.fleetItem.findMany({ where: { id: { in: ids } } })
}

/** Which other bookings hold these machines now, keyed by machine. */
export async function holdersOf(db: Tx, fleetItemIds: string[], exceptBookingId: string) {
  const held = await db.bookingItem.findMany({
    where: { fleetItemId: { in: fleetItemIds }, itemStatus: { in: LOCKING_ITEM_STATUSES }, bookingId: { not: exceptBookingId } },
    select: { fleetItemId: true, booking: { select: { id: true, referenceCode: true, status: true } } },
  })
  return new Map(held.map((h) => [h.fleetItemId, h.booking]))
}

/** Why a machine cannot be taken, in words staff can act on. Null if it is free. */
function whyUnavailable(unit: FleetItem, holder?: { referenceCode: string; status: BookingStatus }) {
  if (unit.isBlacklisted) return { code: 'UNIT_BLACKLISTED', text: `${unitLabel(unit)} is out of service: ${unit.blacklistReason ?? 'no reason recorded'}.` }
  if (holder) return { code: 'UNIT_LOCKED', text: `${unitLabel(unit)} is already locked by ${holder.referenceCode}, which is ${label(holder.status)}.` }
  return null
}

function itemOf(booking: BookingWithItems, itemId: string): ItemWithUnit {
  const item = liveItems(booking).find((i) => i.id === itemId)
  if (!item) throw notFound('Machine')
  return item
}

function assertCan(booking: Booking, to: BookingStatus, hint?: string) {
  if (canTransition(booking.status, to)) return
  throw conflict(`${booking.referenceCode} is ${label(booking.status)}${hint ? `. ${hint}` : `, so it cannot be moved to ${label(to)}.`}`, 'INVALID_TRANSITION')
}

/** Writes the booking and its audit entry together. `to` may be the current status, for events that do not change it. */
async function record(
  tx: Tx,
  booking: BookingWithItems,
  to: BookingStatus,
  input: { action: string; staffUserId: string | null; item?: ItemWithUnit; data?: Prisma.BookingUncheckedUpdateInput; metadata?: Prisma.InputJsonObject },
): Promise<BookingWithItems> {
  if (to !== booking.status) assertCan(booking, to)
  await tx.auditLog.create({
    data: {
      bookingId: booking.id,
      fleetItemId: input.item?.fleetItemId,
      staffUserId: input.staffUserId,
      action: input.action,
      previousStatus: booking.status,
      newStatus: to,
      metadata: { ...(input.item ? { unit: unitLabel(input.item.fleetItem) } : {}), ...input.metadata },
    },
  })
  return tx.booking.update({ where: { id: booking.id }, data: { ...input.data, status: to }, include: withItems })
}

/** Still on site after its end date. */
export const isLate = (item: Pick<BookingItem, 'itemStatus' | 'endDate'>, now: Date) => item.itemStatus === 'ON_SITE' && item.endDate !== null && item.endDate <= now

/** Where a delivered booking stands, judged from its machines. */
function statusFrom(items: Pick<BookingItem, 'itemStatus' | 'endDate'>[], now: Date): BookingStatus {
  if (!items.some((i) => LOCKING_ITEM_STATUSES.includes(i.itemStatus))) return 'COMPLETED'
  return items.some((i) => isLate(i, now)) ? 'OVERDUE' : 'ACTIVE'
}
const statusData = (status: BookingStatus, now: Date) => (status === 'COMPLETED' ? { completedAt: now } : {})

/** PENDING_REVIEW | QUOTED -> QUOTED. Needs a price for every machine on the booking. */
export function sendQuote(
  bookingId: string,
  staffUserId: string,
  input: { items: { id: string; mobilizationFee: number; monthlyRate?: number }[]; applyVat: boolean },
) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    if (booking.status !== 'QUOTED') assertCan(booking, 'QUOTED')
    const items = liveItems(booking)
    const priced = new Map(input.items.map((i) => [i.id, i]))
    if (priced.size !== items.length || items.some((i) => !priced.has(i.id))) {
      throw conflict('The machines on this booking have changed since you opened it. Reload and check the prices again.', 'MACHINES_CHANGED')
    }
    const lines = items.map((item) => {
      const price = priced.get(item.id)!
      return { ...item, mobilizationFee: price.mobilizationFee, monthlyRateSnapshot: price.monthlyRate ?? item.monthlyRateSnapshot }
    })
    for (const { id, mobilizationFee, monthlyRateSnapshot } of lines) await tx.bookingItem.update({ where: { id }, data: { mobilizationFee, monthlyRateSnapshot } })
    const quote = calculateQuote(lines, input.applyVat)
    return record(tx, booking, 'QUOTED', {
      action: booking.status === 'QUOTED' ? 'QUOTE_REVISED' : 'QUOTE_SENT',
      staffUserId,
      data: { vatEnabled: input.applyVat, vatAmount: quote.vatAmount, totalQuoteAmount: quote.total, quotedAt: new Date() },
      metadata: {
        machines: lines.map((l) => ({ unit: unitLabel(l.fleetItem), monthlyRate: l.monthlyRateSnapshot, months: l.durationMonths, mobilizationFee: l.mobilizationFee })),
        vatAmount: quote.vatAmount,
        total: quote.total,
      },
    })
  })
}

/** Puts another free machine of the same type in place of one that is not reserved yet. A price already quoted is kept. */
export function swapMachine(bookingId: string, itemId: string, staffUserId: string, input: { fleetItemId: string }) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    const item = itemOf(booking, itemId)
    if (item.itemStatus !== 'PENDING') throw conflict('Machines can be swapped only before the booking is approved.', 'INVALID_TRANSITION')
    if (liveItems(booking).some((i) => i.fleetItemId === input.fleetItemId)) throw conflict('That machine is already on this booking.', 'ALREADY_LISTED')
    const unit = await tx.fleetItem.findUnique({ where: { id: input.fleetItemId } })
    if (!unit) throw notFound('Unit')
    if (unit.category !== item.fleetItem.category) throw conflict('Choose a machine of the same type.', 'WRONG_TYPE')
    const problem = whyUnavailable(unit, (await holdersOf(tx, [unit.id], booking.id)).get(unit.id))
    if (problem) throw conflict(problem.text, problem.code)
    const quoted = item.mobilizationFee !== null
    await tx.bookingItem.update({ where: { id: item.id }, data: { fleetItemId: unit.id, ...(quoted ? {} : { monthlyRateSnapshot: unit.monthlyRateKes }) } })
    return record(tx, booking, booking.status, {
      action: 'MACHINE_SWAPPED',
      staffUserId,
      item,
      metadata: { replacement: unitLabel(unit), ...(quoted ? { keptPrice: item.monthlyRateSnapshot } : {}) },
    })
  })
}

/**
 * Takes one machine off a booking that carries on without it, and brings the totals down to match.
 * Works until that machine is delivered. `released` says whether it had been reserved for the client.
 */
export function removeMachine(bookingId: string, itemId: string, staffUserId: string, input: { reason?: string }) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    const item = itemOf(booking, itemId)
    const released = item.itemStatus === 'RESERVED'
    if (!released && item.itemStatus !== 'PENDING') {
      throw conflict(`${unitLabel(item.fleetItem)} is ${label(item.itemStatus)}, so it cannot be taken off the booking.`, 'INVALID_TRANSITION')
    }
    const rest = liveItems(booking).filter((i) => i.id !== item.id)
    if (!rest.length) throw conflict('This is the only machine on the booking. Reject or cancel the booking instead.', 'LAST_MACHINE')
    if (released && !input.reason) throw badRequest('Give a reason. The client sees it.', 'INVALID', { reason: 'Give a reason. The client sees it.' })

    const now = new Date()
    await tx.bookingItem.update({ where: { id: item.id }, data: { itemStatus: 'CANCELLED', removedAt: now } })

    const data: Prisma.BookingUncheckedUpdateInput = {}
    if (booking.totalQuoteAmount !== null) {
      const quote = calculateQuote(rest, booking.vatEnabled)
      Object.assign(data, { vatAmount: quote.vatAmount, totalQuoteAmount: quote.total })
    }
    let status = booking.status
    if (status === 'APPROVED' && booking.amountPaid && booking.amountPaid >= upfrontDue({ ...booking, items: rest })) {
      // What the client has already paid covers the machines that are left.
      const last = await tx.payment.findFirst({ where: { bookingId }, orderBy: { createdAt: 'desc' }, select: { mpesaOrBankRef: true } })
      status = 'PAID'
      Object.assign(data, { paidAt: now, paymentReference: last?.mpesaOrBankRef })
    } else if (status === 'ACTIVE' || status === 'OVERDUE') {
      status = statusFrom(rest, now)
      Object.assign(data, statusData(status, now))
    }
    const updated = await record(tx, booking, status, {
      action: 'MACHINE_REMOVED',
      staffUserId,
      item,
      data,
      metadata: { ...(input.reason ? { reason: input.reason } : {}), released, ...(data.totalQuoteAmount ? { total: data.totalQuoteAmount as number } : {}) },
    })
    return { booking: updated, item, released }
  })
}

/** QUOTED -> APPROVED, taking every machine off the market together, or none of them. */
export function approve(bookingId: string, staffUserId: string) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    assertCan(booking, 'APPROVED', 'Send an official quote before approving.')
    const items = liveItems(booking)
    const units = await lockUnits(tx, items.map((i) => i.fleetItemId))
    const holders = await holdersOf(tx, units.map((u) => u.id), booking.id)
    const problems = units.map((u) => whyUnavailable(u, holders.get(u.id))).filter((p) => p !== null)
    if (problems.length) {
      const advice = items.length > problems.length ? ' Swap or remove it to approve the rest.' : ''
      throw conflict(problems.map((p) => p.text).join(' ') + advice, problems[0].code)
    }
    const now = new Date()
    const holdExpiresAt = new Date(now.getTime() + config.holdHours * 60 * 60 * 1000)
    await tx.bookingItem.updateMany({ where: { id: { in: items.map((i) => i.id) } }, data: { itemStatus: 'RESERVED' } })
    return record(tx, booking, 'APPROVED', {
      action: 'ASSET_LOCKED',
      staffUserId,
      data: { approvedAt: now, holdExpiresAt },
      metadata: { units: unitsOf(items), holdExpiresAt: holdExpiresAt.toISOString() },
    })
  })
}

export type PaymentOutcome = 'PARTIAL' | 'PAID' | 'INSTALMENT'

/**
 * Records one verified receipt. An APPROVED booking becomes PAID once receipts cover month 1 plus
 * mobilization for every machine. Later months are recorded without changing the status.
 */
export async function verifyPayment(
  bookingId: string,
  staffUserId: string,
  input: { method: Exclude<PaymentMethod, 'OTHER'>; reference: string; amountKes: number },
): Promise<{ booking: BookingWithItems; outcome: PaymentOutcome; due: number }> {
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
      const covered = booking.status === 'APPROVED' && amountPaid >= due
      const updated = await record(tx, booking, covered ? 'PAID' : booking.status, {
        action: 'PAYMENT_VERIFIED',
        staffUserId,
        data: { amountPaid, ...(covered ? { paymentReference: input.reference, paidAt: new Date() } : {}) },
        metadata: { method: input.method, reference: input.reference, amountKes: input.amountKes, amountPaid, upfrontDue: due },
      })
      return { booking: updated, outcome: covered ? 'PAID' : booking.status === 'APPROVED' ? 'PARTIAL' : 'INSTALMENT', due }
    })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const used = await prisma.payment.findUnique({ where: { mpesaOrBankRef: input.reference }, select: { booking: { select: { referenceCode: true } } } })
      throw conflict(`Receipt ${input.reference} has already been used${used ? ` on ${used.booking.referenceCode}` : ''}.`, 'DUPLICATE_PAYMENT')
    }
    throw error
  }
}

/** What both sides saw when a machine changed hands. */
export type Condition = { fuel: string; tyresOrTracks: string; hydraulics?: string; notes?: string }

/** Delivers one machine: RESERVED -> ON_SITE. Its lease runs from now. The first delivery makes the booking ACTIVE. */
export function handOver(bookingId: string, itemId: string, staffUserId: string, input: { startMeterReading: number; condition: Condition }) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    if (!DELIVERABLE_STATUSES.includes(booking.status)) {
      throw conflict(`${booking.referenceCode} is ${label(booking.status)}. The upfront payment must be verified before handover.`, 'INVALID_TRANSITION')
    }
    const item = itemOf(booking, itemId)
    if (item.itemStatus !== 'RESERVED') throw conflict(`${unitLabel(item.fleetItem)} is already ${label(item.itemStatus)}.`, 'INVALID_TRANSITION')
    const [unit] = await lockUnits(tx, [item.fleetItemId])
    assertMeterNotBackwards('startMeterReading', input.startMeterReading, unit.currentMeterReading, 'last recorded reading')
    const activatedAt = new Date()
    const endDate = addMonths(activatedAt, item.durationMonths)
    await tx.fleetItem.update({ where: { id: unit.id }, data: { currentMeterReading: input.startMeterReading } })
    await tx.bookingItem.update({
      where: { id: item.id },
      data: { itemStatus: 'ON_SITE', startMeterReading: input.startMeterReading, dispatchCondition: input.condition, activatedAt, endDate },
    })
    return record(tx, booking, booking.status === 'PAID' ? 'ACTIVE' : booking.status, {
      action: 'MACHINE_DELIVERED',
      staffUserId,
      item,
      metadata: { startMeterReading: input.startMeterReading, condition: input.condition, checklistSigned: true, endDate: endDate.toISOString() },
    })
  })
}

/**
 * Takes one machine back: ON_SITE -> RETURNED. It goes back on the market, or into maintenance if
 * `blacklistReason` is given. The last return completes the booking.
 */
export function takeBack(bookingId: string, itemId: string, staffUserId: string, input: { endMeterReading: number; condition: Condition; blacklistReason?: string }) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    const item = itemOf(booking, itemId)
    if (item.itemStatus !== 'ON_SITE') {
      throw conflict(`${unitLabel(item.fleetItem)} is ${label(item.itemStatus)}. Only a machine on site can be returned.`, 'INVALID_TRANSITION')
    }
    await lockUnits(tx, [item.fleetItemId])
    assertMeterNotBackwards('endMeterReading', input.endMeterReading, item.startMeterReading, 'handover reading')
    const now = new Date()
    await tx.fleetItem.update({
      where: { id: item.fleetItemId },
      data: {
        currentMeterReading: input.endMeterReading,
        ...(input.blacklistReason ? { isBlacklisted: true, blacklistReason: input.blacklistReason, blacklistedAt: now } : {}),
      },
    })
    await tx.bookingItem.update({ where: { id: item.id }, data: { itemStatus: 'RETURNED', endMeterReading: input.endMeterReading, returnCondition: input.condition, returnedAt: now } })
    const status = statusFrom(liveItems(booking).filter((i) => i.id !== item.id), now)
    const updated = await record(tx, booking, status, {
      action: 'MACHINE_RETURNED',
      staffUserId,
      item,
      data: statusData(status, now),
      metadata: {
        endMeterReading: input.endMeterReading,
        condition: input.condition,
        usage: item.startMeterReading === null ? null : input.endMeterReading - item.startMeterReading,
        releasedTo: input.blacklistReason ? 'MAINTENANCE' : 'CATALOG',
      },
    })
    if (input.blacklistReason) {
      await tx.auditLog.create({
        data: { bookingId, fleetItemId: item.fleetItemId, staffUserId, action: 'UNIT_BLACKLISTED', metadata: { unit: unitLabel(item.fleetItem), reason: input.blacklistReason } },
      })
    }
    return updated
  })
}

/** Rejects or cancels the whole booking, releasing every machine it held. */
export function close(bookingId: string, staffUserId: string, to: 'REJECTED' | 'CANCELLED', reason: string) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    assertCan(booking, to)
    const items = liveItems(booking)
    const released = items.filter((i) => LOCKING_ITEM_STATUSES.includes(i.itemStatus))
    await tx.bookingItem.updateMany({ where: { id: { in: items.map((i) => i.id) } }, data: { itemStatus: 'CANCELLED' } })
    return record(tx, booking, to, {
      action: to === 'REJECTED' ? 'BOOKING_REJECTED' : 'BOOKING_CANCELLED',
      staffUserId,
      data: { closureReason: reason },
      metadata: { reason, releasedUnits: unitsOf(released), ...(booking.amountPaid ? { refundToReview: formatKes(booking.amountPaid) } : {}) },
    })
  })
}

/** ACTIVE -> OVERDUE, by the expiry worker. Returns null if staff got there first. */
export function markOverdue(bookingId: string) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    const now = new Date()
    if (booking.status !== 'ACTIVE' || statusFrom(liveItems(booking), now) !== 'OVERDUE') return null
    const late = liveItems(booking).filter((i) => isLate(i, now))
    return record(tx, booking, 'OVERDUE', { action: 'LEASE_OVERDUE', staffUserId: null, metadata: { automated: true, units: unitsOf(late) } })
  })
}

function assertMeterNotBackwards(field: string, reading: number, previous: number | null, previousLabel: string) {
  if (previous !== null && reading < previous) {
    const message = `The meter reading (${reading.toLocaleString('en-KE')}) is below the ${previousLabel} (${previous.toLocaleString('en-KE')}).`
    throw badRequest(message, 'METER_BACKWARDS', { [field]: message })
  }
}
