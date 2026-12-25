import type { BookingStatus, Prisma } from '@prisma/client'
import { Router, type Response } from 'express'
import { bookingDueBreakdown, netPaid, nextPayment, overdueDays, paidThrough, suggestedHoldoverFee, totalRefunded } from '../lib/billing'
import {
  acceptQuote, approve, canTransition, close, extendLease, handOver, holdersOf, isLate, PAYABLE_STATUSES, recordRefund, removeMachine, reportBreakdown, resolveBreakdown, sendQuote,
  swapMachine, takeBack, verifyPayment, withItems, type Resolution,
} from '../lib/booking-state-machine'
import { deliveryOf } from '../lib/delivery'
import { notFound } from '../lib/errors'
import { isAwaitingReply, messagesOf, postMessage } from '../lib/messages'
import { inBackground, notifyClient, notifyPosted } from '../lib/notifications'
import { isAccepted } from '../lib/quote-revisions'
import { adjustments, lineHire, liveItems, upfrontDue } from '../lib/pricing'
import { prisma } from '../lib/prisma'
import { trackingKey } from '../lib/tracking'
import {
  breakdownSchema, closeSchema, etimsSchema, recordAcceptanceSchema, extendSchema, handoverSchema, listBookingsSchema, messageSchema, notesSchema, paymentSchema, refundSchema, removeSchema, replaceSchema, resolveSchema,
  returnSchema, sendQuoteSchema, swapSchema,
} from '../lib/validation'
import { rules } from '../settings'
import { requireAuth, requireRole, staffOf } from '../middleware/requireAuth'

const router = Router()
router.use(requireAuth)

const PAGE_SIZE = 50
type Params = { params: Record<string, string | string[]> }
const idOf = (req: Params) => String(req.params.id)
const itemIdOf = (req: Params) => String(req.params.itemId)

/** GET /api/bookings?status=&attention=&q=&page= */
router.get('/', async (req, res) => {
  const { status, attention, q, page } = listBookingsSchema.parse(req.query)
  const now = new Date()
  const contains = q ? { contains: q, mode: 'insensitive' as const } : undefined
  const search: Prisma.BookingWhereInput = contains
    ? {
        OR: [
          { referenceCode: contains }, { clientName: contains }, { companyName: contains }, { kraPin: contains },
          { siteLocation: contains }, { clientPhone: contains },
          { items: { some: { removedAt: null, fleetItem: { OR: [{ name: contains }, { registrationOrAssetCode: contains }] } } } },
          { payments: { some: { mpesaOrBankRef: contains } } },
          { refunds: { some: { mpesaOrBankRef: contains } } },
        ],
      }
    : {}

  const dueStatusWhere: Prisma.BookingWhereInput = {
    OR: [
      { status: { in: PAYABLE_STATUSES } },
      {
        status: 'CANCELLED',
        declinedByClientAt: null,
        items: {
          some: {
            removedAt: null,
            OR: [
              { activatedAt: { not: null } },
              { holdoverFeeKes: { gt: 0 } },
              { breakdowns: { some: { transportKes: { gt: 0 }, resolvedAt: { not: null } } } },
            ],
          },
        },
      },
    ],
  }
  const dueCandidateWhere: Prisma.BookingWhereInput = contains ? { AND: [search, dueStatusWhere] } : dueStatusWhere

  const [groups, expiredHolds, dueCandidates] = await Promise.all([
    prisma.booking.groupBy({ by: ['status'], where: search, _count: true }),
    prisma.booking.count({ where: { ...search, status: 'APPROVED', holdExpiresAt: { lt: now } } }),
    prisma.booking.findMany({
      where: dueCandidateWhere,
      select: {
        id: true,
        status: true,
        vatRate: true,
        totalQuoteAmount: true,
        amountPaid: true,
        holdExpiresAt: true,
        declinedByClientAt: true,
        refunds: { select: { amountKes: true } },
        items: {
          where: { removedAt: null },
          select: {
            id: true,
            leaseUnit: true,
            duration: true,
            durationMonths: true,
            monthlyRateSnapshot: true,
            dailyRateSnapshot: true,
            mobilizationFee: true,
            holdoverFeeKes: true,
            removedAt: true,
            activatedAt: true,
            endDate: true,
            returnedAt: true,
            breakdowns: { select: { creditKes: true, transportKes: true, daysAdded: true, resolvedAt: true } },
          },
        },
      },
    }),
  ])

  const dueNowById = new Map<string, number>()
  for (const b of dueCandidates) {
    const { dueNowKes } = bookingDueBreakdown(b, now)
    if (dueNowKes > 0) dueNowById.set(b.id, dueNowKes)
  }
  const dueNowIds = [...dueNowById.keys()]

  const attentionWhere: Prisma.BookingWhereInput =
    attention === 'overdue'
      ? { status: 'OVERDUE' }
      : attention === 'expired_holds'
        ? { status: 'APPROVED', holdExpiresAt: { lt: now } }
        : attention === 'due_now'
          ? { id: { in: dueNowIds } }
          : {}
  const where: Prisma.BookingWhereInput = { ...search, ...(status && !attention ? { status } : {}), ...attentionWhere }

  const [items, total] = await Promise.all([
    prisma.booking.findMany({
      where,
      include: {
        items: {
          where: { removedAt: null },
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
          include: {
            fleetItem: { select: { id: true, name: true, registrationOrAssetCode: true, category: true } },
            breakdowns: { select: { reportedAt: true, lessorFault: true, creditKes: true, transportKes: true, daysAdded: true, resolvedAt: true } },
          },
        },
        revisions: { orderBy: { number: 'desc' }, take: 1, select: { number: true, acceptedAt: true, acceptanceEndedAt: true } },
        messages: { where: { author: { not: 'SYSTEM' } }, orderBy: { createdAt: 'desc' }, take: 1, select: { author: true } },
        refunds: { select: { amountKes: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.booking.count({ where }),
  ])
  const counts = Object.fromEntries(groups.map((g) => [g.status, g._count])) as Partial<Record<BookingStatus, number>>
  res.json({
    items: items.map(({ revisions, messages, refunds, ...b }) => ({
      ...b,
      items: b.items.map(({ breakdowns, ...item }) => ({
        ...item,
        breakdowns: breakdowns
          .filter((bd) => bd.resolvedAt === null)
          .map(({ reportedAt, lessorFault }) => ({ reportedAt, lessorFault })),
      })),
      totalRefunded: totalRefunded({ refunds }),
      netPaid: netPaid({ amountPaid: b.amountPaid, refunds }),
      dueNowKes: bookingDueBreakdown({ ...b, refunds }, now).dueNowKes,
      quoteAccepted: b.status === 'QUOTED' && isAccepted({ revisions }),
      awaitingReply: isAwaitingReply(messages),
    })),
    total,
    page,
    pageSize: PAGE_SIZE,
    counts,
    attention: {
      overdueBookings: counts.OVERDUE ?? 0,
      expiredHolds,
      dueNowBalances: dueNowIds.length,
    },
  })
})

router.get('/:id', async (req, res) => {
  const booking = await prisma.booking.findUnique({
    where: { id: idOf(req) },
    include: {
      items: { where: { removedAt: null }, ...withItems.items },
      revisions: { orderBy: { number: 'asc' }, include: { sentBy: { select: { name: true } }, acceptedBy: { select: { name: true } } } },
      payments: { orderBy: { createdAt: 'asc' }, include: { verifiedBy: { select: { name: true } } } },
      refunds: { orderBy: { refundedAt: 'asc' }, include: { recordedBy: { select: { name: true } } } },
      auditLogs: { orderBy: { createdAt: 'desc' }, include: { staffUser: { select: { name: true } } } },
    },
  })
  if (!booking) throw notFound('Booking')
  const open = booking.items.filter((i) => i.itemStatus === 'PENDING').map((i) => i.fleetItemId)
  const holders = await holdersOf(prisma, open, booking.id)
  const now = new Date()
  const targets: BookingStatus[] = ['QUOTED', 'APPROVED', 'PAID', 'ACTIVE', 'COMPLETED', 'REJECTED', 'CANCELLED']
  const divisor = booking.breakdownCreditDivisor ?? rules.breakdownCreditDivisor
  res.json({
    ...booking,
    items: booking.items.map((i) => {
      const lateDays = i.itemStatus === 'ON_SITE' ? overdueDays(i, now) : i.holdoverDays
      const hire = lineHire(i)
      return {
        ...i,
        overdue: isLate(i, now),
        overdueDays: lateDays,
        suggestedHoldoverFeeKes: i.itemStatus === 'ON_SITE' ? suggestedHoldoverFee(i.monthlyRateSnapshot, lateDays, divisor, { leaseUnit: i.leaseUnit, dailyRateSnapshot: i.dailyRateSnapshot }) : 0,
        hireSubtotal: hire.hireSubtotal,
        monthlyCapApplied: hire.monthlyCapApplied,
        paidMonths: paidThrough(booking, i).months,
        lockedBy: (i.itemStatus === 'PENDING' && holders.get(i.fleetItemId)) || null,
      }
    }),
    upfrontDue: upfrontDue(booking),
    totalRefunded: totalRefunded(booking),
    netPaid: netPaid(booking),
    adjustments: adjustments(booking.items),
    nextPayment: ['PAID', 'ACTIVE', 'OVERDUE', 'COMPLETED'].includes(booking.status) ? nextPayment(booking, now) : null,
    quoteAccepted: isAccepted(booking),
    messages: (await messagesOf(booking.id)).map(({ revision, staffUser, ...m }) => ({ ...m, staffUser, revision: revision?.number ?? null })),
    // The client is still looking at the old list, until a revised quote goes out.
    changedSinceQuote: booking.quoteOutdatedAt !== null,
    trackingKey: trackingKey(booking.referenceCode),
    /** Today's rules: what sending the quote now would fix on this booking, and the limits the staff forms work within. */
    currentRules: {
      vatRate: rules.vatRate, deliveryBasis: rules.deliveryBasis, deliveryTerm: deliveryOf(rules).term, breakdownCreditDivisor: rules.breakdownCreditDivisor,
      minHireMonths: rules.minHireMonths, maxHireMonths: rules.maxHireMonths, minHireDays: rules.minHireDays, maxHireDays: rules.maxHireDays, reminderDays: rules.reminderDays,
    },
    nextStatuses: targets.filter((t) => canTransition(booking.status, t)),
  })
})

router.post('/:id/quote', async (req, res) => {
  const booking = await sendQuote(idOf(req), staffOf(res).id, sendQuoteSchema.parse(req.body ?? {}))
  inBackground(notifyClient('QUOTED', booking))
  res.json(booking)
})

/** No message goes out: the client hears about it in the next quote or reservation notice. */
router.post('/:id/items/:itemId/swap', async (req, res) => {
  res.json(await swapMachine(idOf(req), itemIdOf(req), staffOf(res).id, swapSchema.parse(req.body ?? {})))
})

router.post('/:id/items/:itemId/remove', async (req, res) => {
  const { reason } = removeSchema.parse(req.body ?? {})
  const { booking, item, released } = await removeMachine(idOf(req), itemIdOf(req), staffOf(res).id, { reason })
  // Once a machine was reserved for the client, they are told it no longer is.
  if (released) inBackground(notifyClient('MACHINE_REMOVED', booking, { items: [item], reason }))
  res.json(booking)
})

/** The client said yes by phone or sent an LPO. */
router.post('/:id/acceptance', async (req, res) => {
  const booking = await acceptQuote(idOf(req), { ...recordAcceptanceSchema.parse(req.body ?? {}), staffUserId: staffOf(res).id })
  inBackground(notifyClient('QUOTE_ACCEPTED', booking))
  res.json(booking)
})

router.post('/:id/approve', async (req, res) => {
  const { booking, warnings } = await approve(idOf(req), staffOf(res).id)
  inBackground(notifyClient('APPROVED', booking))
  res.json({ ...booking, warnings })
})

router.post('/:id/payments', requireRole('ADMIN', 'FINANCE'), async (req, res) => {
  const input = paymentSchema.parse(req.body ?? {})
  const { booking, outcome, due } = await verifyPayment(idOf(req), staffOf(res).id, input)
  inBackground(notifyClient(outcome === 'PAID' ? 'PAID' : 'PAYMENT_RECEIVED', booking, { receipt: { ...input, outcome } }))
  res.json({ booking, outcome, upfrontDue: due })
})

router.post('/:id/refunds', requireRole('ADMIN', 'FINANCE'), async (req, res) => {
  const input = refundSchema.parse(req.body ?? {})
  const booking = await recordRefund(idOf(req), staffOf(res).id, input)
  res.status(201).json(booking)
})

router.patch('/:id/etims', requireRole('ADMIN', 'FINANCE'), async (req, res) => {
  const { etimsInvoiceRef } = etimsSchema.parse(req.body ?? {})
  const id = idOf(req)
  const booking = await prisma.$transaction(async (tx) => {
    const before = await tx.booking.findUnique({ where: { id }, select: { id: true, status: true, etimsInvoiceRef: true } })
    if (!before) throw notFound('Booking')
    const updated = await tx.booking.update({ where: { id }, data: { etimsInvoiceRef } })
    await tx.auditLog.create({
      data: {
        bookingId: id,
        staffUserId: staffOf(res).id,
        action: 'ETIMS_REF_UPDATED',
        previousStatus: before.status,
        newStatus: before.status,
        metadata: { from: before.etimsInvoiceRef, to: etimsInvoiceRef },
      },
    })
    return updated
  })
  res.json(booking)
})

router.post('/:id/items/:itemId/handover', async (req, res) => {
  const { startMeterReading, checklistSigned: _signed, ...condition } = handoverSchema.parse(req.body ?? {})
  const itemId = itemIdOf(req)
  const booking = await handOver(idOf(req), itemId, staffOf(res).id, { startMeterReading, condition })
  inBackground(notifyClient('ACTIVE', booking, { items: booking.items.filter((i) => i.id === itemId) }))
  res.json(booking)
})

router.post('/:id/items/:itemId/return', async (req, res) => {
  const { endMeterReading, outcome, blacklistReason, holdoverAction, holdoverFeeKes, holdoverWaiveReason, ...condition } = returnSchema.parse(req.body ?? {})
  const itemId = itemIdOf(req)
  const booking = await takeBack(idOf(req), itemId, staffOf(res).id, {
    endMeterReading,
    condition,
    blacklistReason: outcome === 'MAINTENANCE' ? blacklistReason : undefined,
    holdoverAction,
    holdoverFeeKes,
    holdoverWaiveReason,
  })
  if (booking.status === 'COMPLETED') inBackground(notifyClient('COMPLETED', booking))
  else inBackground(notifyClient('MACHINE_RETURNED', booking, { items: liveItems(booking).filter((i) => i.id === itemId) }))
  res.json(booking)
})

router.post('/:id/items/:itemId/extend', async (req, res) => {
  const itemId = itemIdOf(req)
  const input = extendSchema.parse(req.body ?? {})
  const booking = await extendLease(idOf(req), itemId, staffOf(res).id, input)
  inBackground(notifyClient('LEASE_EXTENDED', booking, { items: booking.items.filter((i) => i.id === itemId), months: input.months, days: input.days }))
  res.json(booking)
})

router.post('/:id/items/:itemId/breakdown', async (req, res) => {
  const { notifyClient: tellClient, ...input } = breakdownSchema.parse(req.body ?? {})
  const itemId = itemIdOf(req)
  const booking = await reportBreakdown(idOf(req), itemId, staffOf(res).id, { ...input, tellClient })
  if (tellClient) inBackground(notifyClient('BREAKDOWN_REPORTED', booking, { items: booking.items.filter((i) => i.id === itemId) }))
  res.json(booking)
})

/** Both ways of closing a breakdown: repaired on site, or another unit took over. The client always hears what it means for them. */
async function closeBreakdown(req: Params, res: Response, input: Resolution) {
  const itemId = itemIdOf(req)
  const { booking, breakdownId } = await resolveBreakdown(idOf(req), itemId, staffOf(res).id, input)
  const items = booking.items.filter((i) => i.id === itemId)
  inBackground(notifyClient(input.replacement ? 'UNIT_REPLACED' : 'BREAKDOWN_RESOLVED', booking, { items, breakdown: items[0].breakdowns.find((b) => b.id === breakdownId) }))
  res.json(booking)
}
router.post('/:id/items/:itemId/breakdown/resolve', (req, res) => closeBreakdown(req, res, resolveSchema.parse(req.body ?? {})))
router.post('/:id/items/:itemId/breakdown/replace', (req, res) => {
  const { fuel, tyresOrTracks, hydraulics, notes, resolvedOn, lessorFault, compensation, etimsCreditNoteRef, checklistSigned: _signed, ...units } = replaceSchema.parse(req.body ?? {})
  return closeBreakdown(req, res, { resolvedOn, lessorFault, compensation, etimsCreditNoteRef, replacement: { ...units, condition: { fuel, tyresOrTracks, hydraulics, notes } } })
})

for (const [path, status] of [['reject', 'REJECTED'], ['cancel', 'CANCELLED']] as const) {
  router.post(`/:id/${path}`, async (req, res) => {
    const booking = await close(idOf(req), staffOf(res).id, status, closeSchema.parse(req.body ?? {}).reason)
    inBackground(notifyClient(status, booking))
    res.json(booking)
  })
}

/** The client reads this. Notes between staff go through /notes. */
router.post('/:id/messages', async (req, res) => {
  const id = idOf(req)
  const { body } = messageSchema.parse(req.body ?? {})
  await postMessage(id, body, staffOf(res).id)
  inBackground(prisma.booking.findUniqueOrThrow({ where: { id }, include: withItems }).then((b) => notifyPosted('CLIENT', b, body)))
  res.status(201).json({ ok: true })
})

router.patch('/:id/notes', async (req, res) => {
  const { staffNotes } = notesSchema.parse(req.body ?? {})
  const id = idOf(req)
  const [booking] = await prisma.$transaction([
    prisma.booking.update({ where: { id }, data: { staffNotes: staffNotes || null } }),
    prisma.auditLog.create({ data: { bookingId: id, staffUserId: staffOf(res).id, action: 'NOTES_UPDATED' } }),
  ])
  res.json(booking)
})

export default router
