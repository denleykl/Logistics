import {
  Prisma, type AcceptanceChannel, type Booking, type BookingItem, type BookingItemStatus, type BookingStatus, type BreakdownCategory, type BreakdownLog, type ClientType, type FleetItem,
  type PaymentMethod, type QuoteRevision, type Refund, type SwappedUnit,
} from '@prisma/client'
import { copy, rules } from '../settings'
import { netPaid, overdueDays, paidThrough, suggestedHoldoverFee } from './billing'
import { approvalComplianceWarnings, assertComplianceCurrent } from './compliance'
import { addDays, addInclusiveDays, addMonths, DAY_MS, daysBetween, formatDate, nairobiDay } from './dates'
import { deliveryLabel } from './delivery'
import { badRequest, conflict, notFound } from './errors'
import { calculateQuote, dailyCredit, formatKes, lineHire, liveItems, upfrontDue, type Line } from './pricing'
import { prisma } from './prisma'
import { currentRevision, isAccepted, snapshotOf, whatChanged, type Snapshot } from './quote-revisions'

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
  OVERDUE: ['ACTIVE', 'COMPLETED'], // back to ACTIVE when the late machine returns, or its lease is extended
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
export type ItemWithUnit = BookingItem & { fleetItem: FleetItem; breakdowns: BreakdownLog[]; swaps: (SwappedUnit & { fleetItem: FleetItem })[] }
export type BookingWithItems = Booking & { items: ItemWithUnit[]; revisions: QuoteRevision[]; refunds: Refund[] }
const itemDetails = {
  fleetItem: true,
  breakdowns: { orderBy: { reportedAt: 'asc' } },
  swaps: { orderBy: { onSiteTo: 'asc' }, include: { fleetItem: true } },
} satisfies Prisma.BookingItemInclude
export const withItems = {
  items: { include: itemDetails, orderBy: [{ position: 'asc' }, { id: 'asc' }] },
  revisions: { orderBy: { number: 'asc' } },
  refunds: { orderBy: { refundedAt: 'asc' } },
} satisfies Prisma.BookingInclude

const label = (status: BookingStatus | BookingItemStatus) => ((copy.labels.statuses as Partial<Record<string, string>>)[status] ?? status.replace('_', ' ')).toLowerCase()
export const unitLabel = (unit: Pick<FleetItem, 'name' | 'registrationOrAssetCode'>) => `${unit.name} (${unit.registrationOrAssetCode})`
const unitsOf = (items: ItemWithUnit[]) => items.map((i) => unitLabel(i.fleetItem))

/**
 * A booking with everything in `withItems`, read one query at a time. Inside a transaction there is a
 * single connection, and Prisma would otherwise load breakdowns and swaps on it at the same moment.
 */
export async function loadBooking(tx: Tx, bookingId: string): Promise<BookingWithItems | null> {
  const booking = await tx.booking.findUnique({ where: { id: bookingId }, include: { items: { include: { fleetItem: true }, orderBy: withItems.items.orderBy } } })
  if (!booking) return null
  const ofItems = { bookingItemId: { in: booking.items.map((i) => i.id) } }
  const breakdowns = await tx.breakdownLog.findMany({ where: ofItems, ...itemDetails.breakdowns })
  const swaps = await tx.swappedUnit.findMany({ where: ofItems, ...itemDetails.swaps })
  const revisions = await tx.quoteRevision.findMany({ where: { bookingId }, ...withItems.revisions })
  const refunds = await tx.refund.findMany({ where: { bookingId }, ...withItems.refunds })
  const of = <T extends { bookingItemId: string }>(list: T[], id: string) => list.filter((entry) => entry.bookingItemId === id)
  return { ...booking, revisions, refunds, items: booking.items.map((i) => ({ ...i, breakdowns: of(breakdowns, i.id), swaps: of(swaps, i.id) })) }
}

/** Locks the booking row so concurrent actions on it, or on any of its machines, run one after the other. */
async function lockBooking(tx: Tx, bookingId: string): Promise<BookingWithItems> {
  await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${bookingId} FOR UPDATE`
  const booking = await loadBooking(tx, bookingId)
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

/**
 * Writes the booking and its audit entry together. `to` may be the current status, for events that do
 * not change it. Every action ends here, so this is also where paid-through dates are brought up to date.
 *
 * `metadata` is for staff. `tell` goes into the conversation that the client reads, so it must hold nothing internal.
 */
async function record(
  tx: Tx,
  booking: BookingWithItems,
  to: BookingStatus,
  input: { action: string; staffUserId: string | null; item?: ItemWithUnit; data?: Prisma.BookingUncheckedUpdateInput; metadata?: Prisma.InputJsonObject; tell?: string; revisionId?: string },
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
  await tx.booking.update({ where: { id: booking.id }, data: { ...input.data, status: to } })
  if (input.tell) await tx.bookingMessage.create({ data: { bookingId: booking.id, author: 'SYSTEM', body: input.tell, revisionId: input.revisionId } })
  const updated = (await loadBooking(tx, booking.id))!
  await updatePaidThrough(tx, updated)
  return updated
}

/** Stores each delivered machine's paid-through date. When it moves, its payment messages may go out again. */
async function updatePaidThrough(tx: Tx, booking: BookingWithItems) {
  for (const item of liveItems(booking)) {
    const { date } = paidThrough(booking, item)
    if (!date || date.getTime() === item.paidThroughDate?.getTime()) continue
    const data = { paidThroughDate: date, paymentReminderSentAt: null, paymentLateAlertSentAt: null }
    await tx.bookingItem.update({ where: { id: item.id }, data })
    Object.assign(item, data)
  }
}

/** Works out paid-through dates for a booking that was already on site before they were tracked. */
export function backfillPaidThrough(bookingId: string) {
  return prisma.$transaction(async (tx) => updatePaidThrough(tx, await lockBooking(tx, bookingId)))
}

type Breakdowns = { breakdowns: Pick<BreakdownLog, 'resolvedAt' | 'lessorFault'>[] }
export const openBreakdown = <T extends { resolvedAt: Date | null }>(item: { breakdowns: T[] }) => item.breakdowns.find((b) => b.resolvedAt === null)
/** Stopped by a fault of ours. Its dates are about to move, so nobody is chased about them meanwhile. */
export const isOnHold = (item: Breakdowns) => openBreakdown(item)?.lessorFault === true

type Dated = Pick<BookingItem, 'itemStatus' | 'endDate'> & Breakdowns
/** Still on site after its end date. */
export const isLate = (item: Dated, now: Date) => item.itemStatus === 'ON_SITE' && item.endDate !== null && item.endDate <= now && !isOnHold(item)

/** Where a delivered booking stands, judged from its machines. */
function statusFrom(items: Dated[], now: Date): BookingStatus {
  if (!items.some((i) => LOCKING_ITEM_STATUSES.includes(i.itemStatus))) return 'COMPLETED'
  return items.some((i) => isLate(i, now)) ? 'OVERDUE' : 'ACTIVE'
}
const statusData = (status: BookingStatus, now: Date) => (status === 'COMPLETED' ? { completedAt: now } : {})

const totals = (booking: Booking, lines: Line[]) => {
  const { vatAmount, total } = calculateQuote(lines, booking.vatRate)
  return { vatAmount, totalQuoteAmount: total }
}

/**
 * A lease end moved by months and days. Counted from handover where possible, so a lease that started on
 * the 31st is not cut short for good by one February. `resend` lets messages about the old date go out again.
 */
function moveEnd(item: ItemWithUnit, by: { months?: number; days?: number }, now: Date) {
  const { months = 0, days = 0 } = by
  if (item.leaseUnit === 'DAYS') {
    const current = item.endDate ?? addInclusiveDays(item.activatedAt ?? now, item.duration)
    const endDate = addDays(current, days)
    const resend = {
      ...(endDate.getTime() > now.getTime() + rules.reminderDays * DAY_MS ? { expiryReminderSentAt: null } : {}),
      ...(endDate > now ? { overdueAlertSentAt: null } : {}),
    }
    return { endDate, ...resend }
  }
  const from = (n: number, extra: number) => item.activatedAt && addDays(addMonths(item.activatedAt, n), extra + item.breakdowns.reduce((sum, b) => sum + b.daysAdded, 0))
  const current = item.endDate ?? now
  const asPlanned = from(item.duration, 0)?.getTime() === current.getTime()
  const endDate = (asPlanned && from(item.duration + months, days)) || addDays(addMonths(current, months), days)
  const resend = {
    ...(endDate.getTime() > now.getTime() + rules.reminderDays * DAY_MS ? { expiryReminderSentAt: null } : {}),
    ...(endDate > now ? { overdueAlertSentAt: null } : {}),
  }
  return { endDate, ...resend }
}

/**
 * PENDING_REVIEW | QUOTED -> QUOTED. Needs a price for every machine on the booking. This is the moment the
 * booking takes its own copy of the rules. Only sending the quote again replaces it.
 *
 * Each quote sent is kept as a version, with what changed since the one before. A new version ends any
 * acceptance of the old one, so the client has to say yes again.
 */
export function sendQuote(
  bookingId: string,
  staffUserId: string,
  input: { items: { id: string; mobilizationFee: number; monthlyRate?: number; dailyRate?: number; startDate?: Date; durationMonths?: number; duration?: number }[]; applyVat: boolean; note?: string },
) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    if (booking.status !== 'QUOTED') assertCan(booking, 'QUOTED')
    const items = liveItems(booking)
    const priced = new Map(input.items.map((i, idx) => [i.id, { ...i, idx }]))
    if (priced.size !== items.length || items.some((i) => !priced.has(i.id))) {
      throw conflict('The machines on this booking have changed since you opened it. Reload and check the prices again.', 'MACHINES_CHANGED')
    }
    const lines = items.map((item) => {
      const price = priced.get(item.id)!
      if (item.leaseUnit === 'DAYS') {
        const dailyRateSnapshot = price.dailyRate ?? item.dailyRateSnapshot ?? item.fleetItem.dailyRateKes
        if (dailyRateSnapshot === null || dailyRateSnapshot < 1) {
          throw badRequest('Enter a daily rate for daily-hire machines.', 'DAILY_RATE_REQUIRED', { [`items.${price.idx}.dailyRate`]: 'Enter a daily rate.' })
        }
        const duration = price.duration ?? item.duration
        if (duration < rules.minHireDays || duration > rules.maxHireDays) {
          throw badRequest(`Short-term hires run for ${rules.minHireDays} to ${rules.maxHireDays} days.`, 'INVALID', {
            [`items.${price.idx}.duration`]: `Choose between ${rules.minHireDays} and ${rules.maxHireDays} days.`,
          })
        }
        return {
          ...item,
          mobilizationFee: price.mobilizationFee,
          monthlyRateSnapshot: price.monthlyRate ?? item.monthlyRateSnapshot,
          dailyRateSnapshot,
          startDate: price.startDate ?? item.startDate,
          duration,
          durationMonths: 0,
          deliveryLabel: deliveryLabel(rules.deliveryBasis, item.fleetItem.category),
        }
      }
      const duration = price.durationMonths ?? price.duration ?? item.duration
      if (duration < rules.minHireMonths || duration > rules.maxHireMonths) {
        throw badRequest(`Monthly leases run for ${rules.minHireMonths} to ${rules.maxHireMonths} months.`, 'INVALID', {
          [`items.${price.idx}.durationMonths`]: `Choose between ${rules.minHireMonths} and ${rules.maxHireMonths} months.`,
        })
      }
      return {
        ...item,
        mobilizationFee: price.mobilizationFee,
        monthlyRateSnapshot: price.monthlyRate ?? item.monthlyRateSnapshot,
        dailyRateSnapshot: null,
        startDate: price.startDate ?? item.startDate,
        duration,
        durationMonths: duration,
        deliveryLabel: deliveryLabel(rules.deliveryBasis, item.fleetItem.category),
      }
    })
    for (const { id, mobilizationFee, monthlyRateSnapshot, dailyRateSnapshot, startDate, duration, durationMonths, deliveryLabel } of lines) {
      await tx.bookingItem.update({ where: { id }, data: { mobilizationFee, monthlyRateSnapshot, dailyRateSnapshot, startDate, duration, durationMonths, deliveryLabel } })
    }
    const { deliveryBasis, breakdownCreditDivisor } = rules
    const vatRate = input.applyVat ? rules.vatRate : null
    const quote = calculateQuote(lines, vatRate)
    const now = new Date()
    const previous = currentRevision(booking)
    const snapshot = snapshotOf(lines, { vatRate, deliveryBasis, breakdownCreditDivisor })
    const changes = previous ? whatChanged(previous.snapshot as unknown as Snapshot, snapshot) : []
    const acceptanceEnded = await endAcceptance(tx, booking, now)
    const revision = (previous?.number ?? 0) + 1
    const { id: revisionId } = await tx.quoteRevision.create({ data: { bookingId, number: revision, snapshot: snapshot as unknown as Prisma.InputJsonObject, changes, note: input.note, sentAt: now, sentById: staffUserId } })
    return record(tx, booking, 'QUOTED', {
      action: booking.status === 'QUOTED' ? 'QUOTE_REVISED' : 'QUOTE_SENT',
      staffUserId,
      revisionId,
      tell: [
        `Version ${revision} of the quote was sent${previous ? `. It replaces version ${previous.number}` : ''}. Total: ${formatKes(quote.total)}${vatRate === null ? '' : ', with VAT'}.`,
        ...(input.note ? [`From our team: ${input.note}`] : []),
        ...(changes.length ? [`What changed:\n${changes.map((c) => `• ${c}`).join('\n')}`] : []),
      ].join('\n\n'),
      data: { vatEnabled: input.applyVat, vatRate, deliveryBasis, breakdownCreditDivisor, vatAmount: quote.vatAmount, totalQuoteAmount: quote.total, quotedAt: now, quoteOutdatedAt: null },
      metadata: {
        revision, changes, ...(input.note ? { note: input.note } : {}), ...(acceptanceEnded ? { acceptanceEnded } : {}),
        machines: lines.map((l) => ({
          unit: unitLabel(l.fleetItem),
          leaseUnit: l.leaseUnit,
          duration: l.duration,
          monthlyRate: l.monthlyRateSnapshot,
          ...(l.leaseUnit === 'DAYS' ? { dailyRate: l.dailyRateSnapshot, monthlyCapApplied: lineHire(l).monthlyCapApplied } : { months: l.durationMonths }),
          mobilizationFee: l.mobilizationFee,
          deliveryLabel: l.deliveryLabel,
        })),
        vatAmount: quote.vatAmount,
        total: quote.total,
        monthlyCapApplied: quote.monthlyCapApplied,
        vatRate, deliveryBasis, breakdownCreditDivisor,
      },
    })
  })
}

/** The quote is changing, so a yes to it no longer counts. The record of it stays on the version it was given to. */
async function endAcceptance(tx: Tx, booking: BookingWithItems, now: Date): Promise<boolean> {
  if (!isAccepted(booking)) return false
  await tx.quoteRevision.update({ where: { id: currentRevision(booking)!.id }, data: { acceptanceEndedAt: now } })
  return true
}

/** For a change to the machines of a quote that is already out: the client needs a new one before anything else happens. */
async function outdate(tx: Tx, booking: BookingWithItems): Promise<{ data: Prisma.BookingUncheckedUpdateInput; metadata: Prisma.InputJsonObject }> {
  if (booking.status !== 'QUOTED') return { data: {}, metadata: {} }
  const now = new Date()
  return { data: { quoteOutdatedAt: now }, metadata: (await endAcceptance(tx, booking, now)) ? { acceptanceEnded: true } : {} }
}

const newQuoteFollows = ({ status }: Booking) => (status === 'QUOTED' ? ' A new version of the quote will follow.' : '')

export interface TaxDetails {
  clientType: ClientType
  kraPin?: string
  taxReference?: string
}

/**
 * Records that the client said yes to one version of the quote: themselves online, or to staff by phone or
 * with an LPO. `revision` is the version they were looking at, so nobody accepts figures they have not seen.
 * The booking stays QUOTED: staff still approve it, which is what reserves the machines and starts the hold.
 */
export function acceptQuote(bookingId: string, input: TaxDetails & { revision: number; via: AcceptanceChannel; staffUserId: string | null; note?: string }) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    const current = openQuote(booking)
    if (current.number !== input.revision || booking.quoteOutdatedAt) throw conflict('This quote has changed since you opened it. Reload the page to see the latest version.', 'QUOTE_CHANGED')
    if (isAccepted(booking)) throw conflict('This quote is already accepted.', 'ALREADY_ACCEPTED')
    if (input.clientType === 'KENYAN' && !input.kraPin && !booking.kraPin) {
      const message = 'Enter the KRA PIN for the invoice, like P051234567X.'
      throw badRequest(message, 'INVALID', { kraPin: message })
    }
    if (input.clientType === 'TAX_EXEMPT' && booking.vatRate !== null) {
      throw conflict(
        input.staffUserId ? 'This quote includes VAT. Check the exemption, then send a quote without VAT for the client to accept.' : 'This quote includes VAT. Please call us, so we can check your exemption and send you a quote without it.',
        'TAX_EXEMPT_VAT',
      )
    }
    await tx.quoteRevision.update({ where: { id: current.id }, data: { acceptedAt: new Date(), acceptedVia: input.via, acceptedById: input.staffUserId, acceptanceNote: input.note } })
    return record(tx, booking, 'QUOTED', {
      action: 'QUOTE_ACCEPTED',
      staffUserId: input.staffUserId,
      revisionId: current.id,
      tell: `Version ${current.number} of the quote was accepted ${{ ONLINE: 'online', PHONE: 'by phone', LPO: 'with an LPO' }[input.via]}.`,
      data: { clientType: input.clientType, ...(input.kraPin ? { kraPin: input.kraPin } : {}), taxReference: input.taxReference ?? null },
      metadata: { revision: current.number, via: input.via, clientType: input.clientType, total: booking.totalQuoteAmount, ...(input.note ? { note: input.note } : {}) },
    })
  })
}

/** The client turns the quote down. QUOTED -> CANCELLED, marked as their decision. */
export function declineQuote(bookingId: string, reason: string) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    const { id: revisionId, number } = openQuote(booking)
    await tx.bookingItem.updateMany({ where: { id: { in: liveItems(booking).map((i) => i.id) } }, data: { itemStatus: 'CANCELLED' } })
    return record(tx, booking, 'CANCELLED', { action: 'QUOTE_DECLINED', staffUserId: null, data: { closureReason: reason, declinedByClientAt: new Date() }, metadata: { revision: number, reason }, revisionId, tell: `Version ${number} of the quote was declined by the client. Their reason: ${reason}` })
  })
}

/** The newest version, if the booking is still waiting for an answer to it. */
function openQuote(booking: BookingWithItems): QuoteRevision {
  const current = currentRevision(booking)
  if (booking.status === 'QUOTED' && current) return current
  throw conflict(`This booking is ${label(booking.status)}, so there is no open quote to answer.`, 'INVALID_TRANSITION')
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
    if (!quoted && item.leaseUnit === 'DAYS' && unit.dailyRateKes === null) {
      throw conflict(`${unitLabel(unit)} is available for monthly hire only.`, 'DAILY_RATE_UNAVAILABLE')
    }
    await tx.bookingItem.update({
      where: { id: item.id },
      data: {
        fleetItemId: unit.id,
        ...(quoted ? {} : { monthlyRateSnapshot: unit.monthlyRateKes, ...(item.leaseUnit === 'DAYS' ? { dailyRateSnapshot: unit.dailyRateKes } : {}) }),
      },
    })
    const { data, metadata } = await outdate(tx, booking)
    return record(tx, booking, booking.status, {
      action: 'MACHINE_SWAPPED',
      staffUserId,
      item,
      tell: `${unitLabel(unit)} takes the place of ${unitLabel(item.fleetItem)}.${newQuoteFollows(booking)}`,
      data,
      metadata: { ...metadata, replacement: unitLabel(unit), ...(quoted ? { keptPrice: item.monthlyRateSnapshot } : {}) },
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

    const { data, metadata } = await outdate(tx, booking)
    if (booking.totalQuoteAmount !== null) Object.assign(data, totals(booking, rest))
    let status = booking.status
    if (status === 'APPROVED' && netPaid(booking) > 0 && netPaid(booking) >= upfrontDue({ ...booking, items: rest })) {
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
      // Before it was reserved, a reason is optional and the form does not say that the client reads it.
      tell: `${unitLabel(item.fleetItem)} was taken off this booking.${released ? ` Reason: ${input.reason}` : ''}${newQuoteFollows(booking)}`,
      data,
      metadata: { ...metadata, ...(input.reason ? { reason: input.reason } : {}), released, ...(data.totalQuoteAmount ? { total: data.totalQuoteAmount as number } : {}) },
    })
    return { booking: updated, item, released }
  })
}

/**
 * QUOTED -> APPROVED, taking every machine off the market together, or none of them. Only once the client has
 * accepted the newest quote. The payment hold starts here, so a quote that is still changing never runs one down.
 */
export function approve(bookingId: string, staffUserId: string) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    assertCan(booking, 'APPROVED', 'Send an official quote before approving.')
    if (booking.quoteOutdatedAt) throw conflict('The machines have changed since the quote went out. Send the new quote, and approve once the client accepts it.', 'QUOTE_OUTDATED')
    if (!isAccepted(booking)) throw conflict('The client has not accepted this quote yet. If they told you by phone or sent an LPO, record that first.', 'NOT_ACCEPTED')
    const items = liveItems(booking)
    const units = await lockUnits(tx, items.map((i) => i.fleetItemId))
    const holders = await holdersOf(tx, units.map((u) => u.id), booking.id)
    const problems = units.map((u) => whyUnavailable(u, holders.get(u.id))).filter((p) => p !== null)
    if (problems.length) {
      const advice = items.length > problems.length ? ' Swap or remove it to approve the rest.' : ''
      throw conflict(problems.map((p) => p.text).join(' ') + advice, problems[0].code)
    }
    const locked = new Map(units.map((u) => [u.id, u]))
    const now = new Date()
    const holdExpiresAt = new Date(now.getTime() + rules.holdHours * 60 * 60 * 1000)
    const warnings = approvalComplianceWarnings(
      items.map((i) => ({ fleetItem: locked.get(i.fleetItemId) ?? i.fleetItem, startDate: i.startDate, leaseUnit: i.leaseUnit, duration: i.duration, durationMonths: i.durationMonths })),
      now,
    )
    await tx.bookingItem.updateMany({ where: { id: { in: items.map((i) => i.id) } }, data: { itemStatus: 'RESERVED' } })
    const updated = await record(tx, booking, 'APPROVED', {
      action: 'ASSET_LOCKED',
      staffUserId,
      data: { approvedAt: now, holdExpiresAt, holdExpiryAlertSentAt: null },
      metadata: { units: unitsOf(items), holdExpiresAt: holdExpiresAt.toISOString(), ...(warnings.length ? { complianceWarnings: warnings } : {}) },
    })
    return { booking: updated, warnings }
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
  input: { method: Exclude<PaymentMethod, 'OTHER'>; reference: string; amountKes: number; paidAt?: Date },
): Promise<{ booking: BookingWithItems; outcome: PaymentOutcome; due: number }> {
  try {
    return await prisma.$transaction(async (tx) => {
      const booking = await lockBooking(tx, bookingId)
      if (!PAYABLE_STATUSES.includes(booking.status)) {
        throw conflict(`${booking.referenceCode} is ${label(booking.status)}. Payments are recorded after approval.`, 'INVALID_TRANSITION')
      }
      const paidAt = input.paidAt ?? new Date()
      await tx.payment.create({
        data: { bookingId, method: input.method, mpesaOrBankRef: input.reference, amountKes: input.amountKes, paidAt, verifiedById: staffUserId },
      })
      const amountPaid = (booking.amountPaid ?? 0) + input.amountKes
      const net = netPaid({ amountPaid, refunds: booking.refunds })
      const due = upfrontDue(booking)
      const covered = booking.status === 'APPROVED' && net >= due
      const updated = await record(tx, booking, covered ? 'PAID' : booking.status, {
        action: 'PAYMENT_VERIFIED',
        staffUserId,
        tell: `We received ${formatKes(input.amountKes)}, receipt ${input.reference}.${covered ? ' The first payment is complete.' : ''}`,
        data: { amountPaid, ...(covered ? { paymentReference: input.reference, paidAt } : {}) },
        metadata: { method: input.method, reference: input.reference, amountKes: input.amountKes, paidAt: paidAt.toISOString(), amountPaid, netPaid: net, upfrontDue: due },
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

/**
 * Records a cash refund / reversal separate from verified payments.
 * Refuses any amount above the net cash currently held on the booking.
 */
export async function recordRefund(
  bookingId: string,
  staffUserId: string,
  input: { method: Exclude<PaymentMethod, 'OTHER'>; reference: string; amountKes: number; refundedAt?: Date; reason: string; etimsCreditNoteRef?: string },
): Promise<BookingWithItems> {
  try {
    return await prisma.$transaction(async (tx) => {
      const booking = await lockBooking(tx, bookingId)
      const [paidAgg, refundAgg] = [
        await tx.payment.aggregate({ where: { bookingId }, _sum: { amountKes: true } }),
        await tx.refund.aggregate({ where: { bookingId }, _sum: { amountKes: true } }),
      ]
      const netHeld = Math.max(0, (paidAgg._sum.amountKes ?? 0) - (refundAgg._sum.amountKes ?? 0))
      if (input.amountKes > netHeld) {
        throw badRequest(
          `Refund cannot exceed net cash held (${formatKes(netHeld)}).`,
          'REFUND_EXCEEDS_PAID',
          { amountKes: `Cannot exceed ${formatKes(netHeld)} held on this booking.` },
        )
      }
      const refundedAt = input.refundedAt ?? new Date()
      await tx.refund.create({
        data: {
          bookingId,
          method: input.method,
          mpesaOrBankRef: input.reference,
          amountKes: input.amountKes,
          refundedAt,
          reason: input.reason,
          etimsCreditNoteRef: input.etimsCreditNoteRef ?? null,
          recordedById: staffUserId,
        },
      })
      return record(tx, booking, booking.status, {
        action: 'REFUND_RECORDED',
        staffUserId,
        tell: `A refund of ${formatKes(input.amountKes)}, reference ${input.reference}, was recorded.`,
        metadata: {
          method: input.method,
          reference: input.reference,
          amountKes: input.amountKes,
          refundedAt: refundedAt.toISOString(),
          reason: input.reason,
          ...(input.etimsCreditNoteRef ? { etimsCreditNoteRef: input.etimsCreditNoteRef } : {}),
          netPaidAfter: netHeld - input.amountKes,
        },
      })
    })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const used = await prisma.refund.findUnique({ where: { mpesaOrBankRef: input.reference }, select: { booking: { select: { referenceCode: true } } } })
      throw conflict(`Refund reference ${input.reference} has already been used${used ? ` on ${used.booking.referenceCode}` : ''}.`, 'DUPLICATE_REFUND', { reference: 'This refund reference has already been used.' })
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
    const activatedAt = new Date()
    assertComplianceCurrent(unit, activatedAt, 'handed over')
    assertMeterNotBackwards('startMeterReading', input.startMeterReading, unit.currentMeterReading, 'last recorded reading')
    const endDate = item.leaseUnit === 'DAYS' ? addInclusiveDays(activatedAt, item.duration) : addMonths(activatedAt, item.duration)
    await tx.fleetItem.update({ where: { id: unit.id }, data: { currentMeterReading: input.startMeterReading } })
    await tx.bookingItem.update({
      where: { id: item.id },
      data: { itemStatus: 'ON_SITE', startMeterReading: input.startMeterReading, dispatchCondition: input.condition, activatedAt, endDate },
    })
    return record(tx, booking, booking.status === 'PAID' ? 'ACTIVE' : booking.status, {
      action: 'MACHINE_DELIVERED',
      staffUserId,
      item,
      tell: `${unitLabel(item.fleetItem)} was handed over. Its lease runs until ${formatDate(endDate)}.`,
      metadata: { startMeterReading: input.startMeterReading, condition: input.condition, checklistSigned: true, endDate: endDate.toISOString() },
    })
  })
}

/**
 * Takes one machine back: ON_SITE -> RETURNED. It goes back on the market, or into maintenance if
 * `blacklistReason` is given. The last return completes the booking.
 */
export function takeBack(
  bookingId: string,
  itemId: string,
  staffUserId: string,
  input: {
    endMeterReading: number
    condition: Condition
    blacklistReason?: string
    holdoverAction?: 'CHARGE' | 'WAIVE'
    holdoverFeeKes?: number
    holdoverWaiveReason?: string
  },
) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    const item = itemOf(booking, itemId)
    if (item.itemStatus !== 'ON_SITE') {
      throw conflict(`${unitLabel(item.fleetItem)} is ${label(item.itemStatus)}. Only a machine on site can be returned.`, 'INVALID_TRANSITION')
    }
    if (openBreakdown(item)) throw conflict('Close the open breakdown first, so the client gets the days or credit they are owed.', 'BREAKDOWN_OPEN')
    await lockUnits(tx, [item.fleetItemId])
    assertMeterNotBackwards('endMeterReading', input.endMeterReading, item.startMeterReading, 'handover reading')
    const now = new Date()
    const lateDays = overdueDays(item, now)
    let holdoverDays = 0
    let holdoverFeeKes = 0
    let holdoverWaiveReason: string | null = null
    let suggestedFeeKes = 0

    if (lateDays > 0) {
      if (!input.holdoverAction) {
        throw badRequest('This machine is overdue. Choose whether to charge or waive the holdover fee.', 'HOLDOVER_REQUIRED', {
          holdoverAction: 'Choose whether to charge or waive the holdover fee.',
        })
      }
      holdoverDays = lateDays
      if (input.holdoverAction === 'WAIVE') {
        const waiveReason = input.holdoverWaiveReason?.trim()
        if (!waiveReason) {
          throw badRequest('Give a reason for waiving the holdover fee.', 'INVALID', {
            holdoverWaiveReason: 'Give a reason for waiving the holdover fee.',
          })
        }
        holdoverWaiveReason = waiveReason
      } else {
        const divisor = booking.breakdownCreditDivisor ?? rules.breakdownCreditDivisor
        suggestedFeeKes = suggestedHoldoverFee(item.monthlyRateSnapshot, lateDays, divisor, { leaseUnit: item.leaseUnit, dailyRateSnapshot: item.dailyRateSnapshot })
        const fee = input.holdoverFeeKes ?? suggestedFeeKes
        if (!Number.isInteger(fee) || fee < 1) {
          throw badRequest('Holdover fee must be at least KES 1.', 'INVALID', {
            holdoverFeeKes: 'Holdover fee must be at least KES 1.',
          })
        }
        holdoverFeeKes = fee
      }
    }

    await tx.fleetItem.update({
      where: { id: item.fleetItemId },
      data: {
        currentMeterReading: input.endMeterReading,
        ...(input.blacklistReason ? { isBlacklisted: true, blacklistReason: input.blacklistReason, blacklistedAt: now } : {}),
      },
    })
    await tx.bookingItem.update({
      where: { id: item.id },
      data: {
        itemStatus: 'RETURNED',
        endMeterReading: input.endMeterReading,
        returnCondition: input.condition,
        returnedAt: now,
        holdoverDays,
        holdoverFeeKes,
        holdoverWaiveReason,
      },
    })
    const status = statusFrom(liveItems(booking).filter((i) => i.id !== item.id), now)
    const charged = lateDays > 0 && input.holdoverAction === 'CHARGE'
    const waived = lateDays > 0 && input.holdoverAction === 'WAIVE'
    const totalChange = charged
      ? totals(booking, liveItems(booking).map((i) => (i.id === item.id ? { ...i, holdoverFeeKes } : i)))
      : null
    const tell = charged
      ? `${unitLabel(item.fleetItem)} was returned ${holdoverDays} ${holdoverDays === 1 ? 'day' : 'days'} overdue. A holdover fee of ${formatKes(holdoverFeeKes)}${booking.vatEnabled ? ' (before VAT)' : ''} was added. New total: ${formatKes(totalChange!.totalQuoteAmount!)}.`
      : waived
        ? `${unitLabel(item.fleetItem)} was returned ${holdoverDays} ${holdoverDays === 1 ? 'day' : 'days'} overdue. The holdover fee was waived.`
        : undefined
    const updated = await record(tx, booking, status, {
      action: 'MACHINE_RETURNED',
      staffUserId,
      item,
      tell,
      data: { ...statusData(status, now), ...(totalChange ?? {}) },
      metadata: {
        endMeterReading: input.endMeterReading,
        condition: input.condition,
        usage: item.startMeterReading === null ? null : input.endMeterReading - item.startMeterReading,
        releasedTo: input.blacklistReason ? 'MAINTENANCE' : 'CATALOG',
      },
    })
    if (charged) {
      await tx.auditLog.create({
        data: {
          bookingId,
          fleetItemId: item.fleetItemId,
          staffUserId,
          action: 'HOLDOVER_CHARGED',
          previousStatus: booking.status,
          newStatus: status,
          metadata: {
            unit: unitLabel(item.fleetItem),
            holdoverDays,
            holdoverFeeKes,
            suggestedFeeKes,
            previousTotal: booking.totalQuoteAmount,
            total: totalChange!.totalQuoteAmount,
          },
        },
      })
    } else if (waived) {
      await tx.auditLog.create({
        data: {
          bookingId,
          fleetItemId: item.fleetItemId,
          staffUserId,
          action: 'HOLDOVER_WAIVED',
          previousStatus: booking.status,
          newStatus: status,
          metadata: {
            unit: unitLabel(item.fleetItem),
            holdoverDays,
            reason: holdoverWaiveReason,
          },
        },
      })
    }
    if (input.blacklistReason) {
      await tx.fleetOutage.create({
        data: { fleetItemId: item.fleetItemId, reason: input.blacklistReason, source: 'RETURN_MAINTENANCE', startedAt: now, createdById: staffUserId, bookingId },
      })
      await tx.auditLog.create({
        data: { bookingId, fleetItemId: item.fleetItemId, staffUserId, action: 'UNIT_BLACKLISTED', metadata: { unit: unitLabel(item.fleetItem), reason: input.blacklistReason } },
      })
    }
    return updated
  })
}

/** Adds whole months (for MONTHS items) or whole days (for DAYS items) to one machine's lease at the same rate, with no new transport. Works after the end date too. */
export function extendLease(bookingId: string, itemId: string, staffUserId: string, input: { months?: number; days?: number; endDate: Date }) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    const item = onSiteItem(booking, itemId, 'extended')
    // Two clicks, or two people, must not extend the same lease twice.
    if (item.endDate?.getTime() !== input.endDate.getTime()) throw conflict('This lease has changed since you opened it. Check the new end date before extending it.', 'LEASE_CHANGED')
    const now = new Date()
    if (item.leaseUnit === 'DAYS') {
      if (input.months !== undefined) {
        throw badRequest('Daily leases can only be extended in days.', 'INVALID', { months: 'Daily leases can only be extended in days.' })
      }
      if (input.days === undefined) {
        throw badRequest('Choose how many days to add.', 'INVALID', { days: 'Choose how many days to add.' })
      }
      if (item.duration + input.days > rules.maxHireDays) {
        const msg = `Short-term hires run for ${rules.maxHireDays} days at most.`
        throw badRequest(msg, 'MAX_DAYS_EXCEEDED', { days: msg })
      }
      const change = { duration: item.duration + input.days, ...moveEnd(item, { days: input.days }, now) }
      await tx.bookingItem.update({ where: { id: item.id }, data: change })
      const items = liveItems(booking).map((i) => (i.id === item.id ? { ...i, ...change } : i))
      const total = totals(booking, items)
      return record(tx, booking, statusFrom(items, now), {
        action: 'LEASE_EXTENDED',
        staffUserId,
        item,
        tell: `The lease on ${unitLabel(item.fleetItem)} was extended by ${input.days} ${input.days === 1 ? 'day' : 'days'}, to ${formatDate(change.endDate)}. New total: ${formatKes(total.totalQuoteAmount)}.`,
        data: total,
        metadata: { days: input.days, leaseUnit: 'DAYS', previousEndDate: input.endDate.toISOString(), endDate: change.endDate.toISOString(), previousTotal: booking.totalQuoteAmount, total: total.totalQuoteAmount },
      })
    }
    if (input.days !== undefined) {
      throw badRequest('Monthly leases can only be extended in months.', 'INVALID', { days: 'Monthly leases can only be extended in months.' })
    }
    if (input.months === undefined) {
      throw badRequest('Choose how many months to add.', 'INVALID', { months: 'Choose how many months to add.' })
    }
    const change = { duration: item.duration + input.months, durationMonths: item.durationMonths + input.months, ...moveEnd(item, { months: input.months }, now) }
    await tx.bookingItem.update({ where: { id: item.id }, data: change })
    const items = liveItems(booking).map((i) => (i.id === item.id ? { ...i, ...change } : i))
    const total = totals(booking, items)
    return record(tx, booking, statusFrom(items, now), {
      action: 'LEASE_EXTENDED',
      staffUserId,
      item,
      tell: `The lease on ${unitLabel(item.fleetItem)} was extended by ${input.months} ${input.months === 1 ? 'month' : 'months'}, to ${formatDate(change.endDate)}. New total: ${formatKes(total.totalQuoteAmount)}.`,
      data: total,
      metadata: { months: input.months, previousEndDate: input.endDate.toISOString(), endDate: change.endDate.toISOString(), previousTotal: booking.totalQuoteAmount, total: total.totalQuoteAmount },
    })
  })
}

function onSiteItem(booking: BookingWithItems, itemId: string, verb: string) {
  const item = itemOf(booking, itemId)
  if (item.itemStatus === 'ON_SITE') return item
  throw conflict(`${unitLabel(item.fleetItem)} is ${label(item.itemStatus)}. Only a machine on site can be ${verb}.`, 'INVALID_TRANSITION')
}

/** A day typed by staff, as a moment: now if it is today, otherwise the start of that day, but never before `earliest`. */
function momentOn(field: string, day: Date, earliest: Date, message: string) {
  const now = new Date()
  if (nairobiDay(day) < nairobiDay(earliest)) throw badRequest(message, 'INVALID', { [field]: message })
  const moment = nairobiDay(day) === nairobiDay(now) ? now : day
  return moment < earliest ? earliest : moment
}

/** Opens a breakdown on a machine that is on site. While it is our fault, its due dates are on hold. */
export function reportBreakdown(bookingId: string, itemId: string, staffUserId: string, input: { reportedOn: Date; category: BreakdownCategory; lessorFault: boolean; notes: string; tellClient: boolean }) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    const item = onSiteItem(booking, itemId, 'reported as broken down')
    if (openBreakdown(item)) throw conflict('This machine already has an open breakdown.', 'BREAKDOWN_OPEN')
    // A day already counted in an earlier breakdown must not be counted twice.
    const earliest = item.breakdowns.at(-1)?.resolvedAt ?? item.activatedAt ?? new Date(0)
    const reportedAt = momentOn('reportedOn', input.reportedOn, earliest, `Choose ${formatDate(earliest)} or later.`)
    const { category, lessorFault, notes } = input
    const log = await tx.breakdownLog.create({ data: { bookingItemId: item.id, fleetItemId: item.fleetItemId, category, lessorFault, notes, reportedAt } })
    const items = liveItems(booking).map((i) => (i.id === item.id ? { ...i, breakdowns: [...i.breakdowns, log] } : i))
    return record(tx, booking, statusFrom(items, new Date()), {
      action: 'BREAKDOWN_REPORTED',
      staffUserId,
      item,
      // The notes are for staff.
      tell: !input.tellClient ? undefined : category === 'ROUTINE_SERVICE' ? `${unitLabel(item.fleetItem)} was stopped for its service.` : `A breakdown was logged on ${unitLabel(item.fleetItem)}. Please keep it switched off until we say it is safe.`,
      metadata: { breakdownId: log.id, category, lessorFault, notes, reportedAt: reportedAt.toISOString() },
    })
  })
}

export interface Resolution {
  resolvedOn: Date
  lessorFault: boolean
  /** How we make up for lost days. Ignored when the fault was not ours. */
  compensation: 'EXTEND_END_DATE' | 'INVOICE_CREDIT'
  etimsCreditNoteRef?: string
  /** Set when another unit takes over instead of the broken one being repaired on site. */
  replacement?: { fleetItemId: string; endMeterReading: number; startMeterReading: number; condition: Condition; transportKes: number }
}

/**
 * Closes the open breakdown. If it was our fault, each lost day (at least one) is added to the lease or
 * credited at the daily rate fixed in the booking's quote. A replacement keeps the same item, rate and dates: the old unit's
 * time on the lease is kept in SwappedUnit, and it goes to maintenance.
 */
export function resolveBreakdown(bookingId: string, itemId: string, staffUserId: string, input: Resolution) {
  return prisma.$transaction(async (tx) => {
    const booking = await lockBooking(tx, bookingId)
    const item = onSiteItem(booking, itemId, 'repaired or replaced')
    const open = openBreakdown(item)
    if (!open) throw conflict('This machine has no open breakdown.', 'NO_BREAKDOWN')
    const { lessorFault, replacement } = input
    const resolvedAt = momentOn('resolvedOn', input.resolvedOn, open.reportedAt, `Choose ${formatDate(open.reportedAt)} or later.`)
    const downtimeDays = Math.max(1, daysBetween(open.reportedAt, resolvedAt))
    const credited = item.breakdowns.reduce((sum, b) => sum + b.creditKes, 0)
    const daysAdded = lessorFault && input.compensation === 'EXTEND_END_DATE' ? downtimeDays : 0
    // Never more than the rent itself.
    const rawCredit = item.leaseUnit === 'DAYS' && item.dailyRateSnapshot
      ? item.dailyRateSnapshot * downtimeDays
      : dailyCredit(item.monthlyRateSnapshot, downtimeDays, booking.breakdownCreditDivisor!)
    const creditKes = lessorFault && input.compensation === 'INVOICE_CREDIT' ? Math.min(rawCredit, Math.max(0, lineHire(item).hireSubtotal - credited)) : 0
    const now = new Date()
    const change: Prisma.BookingItemUncheckedUpdateInput & { endDate?: Date } = daysAdded ? moveEnd(item, { days: daysAdded }, now) : {}
    const log = await tx.breakdownLog.update({
      where: { id: open.id },
      data: {
        resolvedAt, lessorFault, downtimeDays, daysAdded, creditKes,
        etimsCreditNoteRef: creditKes > 0 ? (input.etimsCreditNoteRef ?? null) : null,
        transportKes: lessorFault ? 0 : (replacement?.transportKes ?? 0),
        resolutionAction: replacement ? 'UNIT_SWAPPED' : lessorFault ? input.compensation : 'NO_CREDIT',
      },
    })
    const unit = replacement ? await replaceUnit(tx, booking, item, log, replacement, staffUserId) : null
    if (unit) Object.assign(change, { fleetItemId: unit.id, startMeterReading: replacement!.startMeterReading, dispatchCondition: replacement!.condition })
    if (Object.keys(change).length) await tx.bookingItem.update({ where: { id: item.id }, data: change })

    const items = liveItems(booking).map((i) => (i.id === item.id ? { ...i, endDate: change.endDate ?? i.endDate, breakdowns: i.breakdowns.map((b) => (b.id === log.id ? log : b)) } : i))
    const total = log.creditKes || log.transportKes ? totals(booking, items) : null
    const updated = await record(tx, booking, statusFrom(items, now), {
      action: unit ? 'UNIT_REPLACED' : 'BREAKDOWN_RESOLVED',
      staffUserId,
      item,
      tell: [
        unit ? `${unitLabel(unit)} has replaced ${unitLabel(item.fleetItem)} on site.` : `${unitLabel(item.fleetItem)} is ready to work again.`,
        ...(daysAdded && change.endDate ? [`${daysAdded} ${daysAdded === 1 ? 'day was' : 'days were'} added free, so its lease now runs until ${formatDate(change.endDate)}.`] : []),
        ...(creditKes ? [`${formatKes(creditKes)} was credited for ${downtimeDays} lost ${downtimeDays === 1 ? 'day' : 'days'}.`] : []),
        ...(log.transportKes ? [`Transport for the replacement: ${formatKes(log.transportKes)}.`] : []),
      ].join(' '),
      data: total ?? {},
      metadata: {
        breakdownId: log.id, lessorFault, downtimeDays, resolutionAction: log.resolutionAction, daysAdded, creditKes, transportKes: log.transportKes,
        ...(log.etimsCreditNoteRef ? { etimsCreditNoteRef: log.etimsCreditNoteRef } : {}),
        ...(unit ? { replacement: unitLabel(unit), endMeterReading: replacement!.endMeterReading, startMeterReading: replacement!.startMeterReading } : {}),
        ...(change.endDate ? { previousEndDate: item.endDate?.toISOString() ?? null, endDate: change.endDate.toISOString() } : {}),
        ...(total ? { previousTotal: booking.totalQuoteAmount, total: total.totalQuoteAmount } : {}),
      },
    })
    return { booking: updated, breakdownId: log.id }
  })
}

/** Moves both units: the broken one into maintenance, the replacement onto this lease. Returns the replacement. */
async function replaceUnit(tx: Tx, booking: BookingWithItems, item: ItemWithUnit, log: BreakdownLog, input: NonNullable<Resolution['replacement']>, staffUserId: string) {
  const units = await lockUnits(tx, [item.fleetItemId, input.fleetItemId])
  const unit = units.find((u) => u.id === input.fleetItemId)
  if (!unit) throw notFound('Unit')
  if (unit.category !== item.fleetItem.category) throw conflict('Choose a machine of the same type.', 'WRONG_TYPE')
  if (liveItems(booking).some((i) => i.fleetItemId === unit.id && LOCKING_ITEM_STATUSES.includes(i.itemStatus))) throw conflict('That machine is already on this booking.', 'ALREADY_LISTED')
  const problem = whyUnavailable(unit, (await holdersOf(tx, [unit.id], booking.id)).get(unit.id))
  if (problem) throw conflict(problem.text, problem.code)
  assertComplianceCurrent(unit, new Date(), 'dispatched as a replacement')
  assertMeterNotBackwards('endMeterReading', input.endMeterReading, item.startMeterReading, 'handover reading')
  assertMeterNotBackwards('startMeterReading', input.startMeterReading, unit.currentMeterReading, 'last recorded reading')

  const onSiteTo = log.resolvedAt!
  const now = new Date()
  await tx.swappedUnit.create({
    data: {
      bookingItemId: item.id, fleetItemId: item.fleetItemId, breakdownId: log.id, onSiteTo,
      onSiteFrom: item.swaps.at(-1)?.onSiteTo ?? item.activatedAt ?? onSiteTo,
      startMeterReading: item.startMeterReading, endMeterReading: input.endMeterReading,
      dispatchCondition: item.dispatchCondition ?? undefined,
    },
  })
  await tx.fleetItem.update({ where: { id: item.fleetItemId }, data: { currentMeterReading: input.endMeterReading, isBlacklisted: true, blacklistReason: log.notes, blacklistedAt: now } })
  await tx.fleetItem.update({ where: { id: unit.id }, data: { currentMeterReading: input.startMeterReading } })
  await tx.fleetOutage.create({
    data: { fleetItemId: item.fleetItemId, reason: log.notes, source: 'BREAKDOWN_SWAP', startedAt: now, createdById: staffUserId, bookingId: booking.id, breakdownLogId: log.id },
  })
  await tx.auditLog.create({ data: { bookingId: booking.id, fleetItemId: item.fleetItemId, staffUserId, action: 'UNIT_BLACKLISTED', metadata: { unit: unitLabel(item.fleetItem), reason: log.notes } } })
  return unit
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
      metadata: { reason, releasedUnits: unitsOf(released), ...(netPaid(booking) > 0 ? { refundToReview: formatKes(netPaid(booking)) } : {}) },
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
