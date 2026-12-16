import type { BookingStatus, Prisma } from '@prisma/client'
import { Router } from 'express'
import { activate, approve, canTransition, close, complete, LOCKING_STATUSES, sendQuote, verifyPayment } from '../lib/booking-state-machine'
import { notFound } from '../lib/errors'
import { inBackground, notifyClient } from '../lib/notifications'
import { upfrontDue } from '../lib/pricing'
import { prisma } from '../lib/prisma'
import { activateSchema, closeSchema, completeSchema, listBookingsSchema, notesSchema, paymentSchema, sendQuoteSchema } from '../lib/validation'
import { requireAuth, requireRole, staffOf } from '../middleware/requireAuth'

const router = Router()
router.use(requireAuth)

const PAGE_SIZE = 50
const idOf = (req: { params: Record<string, string | string[]> }) => String(req.params.id)

/** GET /api/bookings?status=&q=&page= */
router.get('/', async (req, res) => {
  const { status, q, page } = listBookingsSchema.parse(req.query)
  const contains = q ? { contains: q, mode: 'insensitive' as const } : undefined
  const search: Prisma.BookingWhereInput = contains
    ? {
        OR: [
          { referenceCode: contains }, { clientName: contains }, { companyName: contains }, { kraPin: contains },
          { siteLocation: contains }, { clientPhone: contains }, { fleetItem: { name: contains } },
          { fleetItem: { registrationOrAssetCode: contains } }, { payments: { some: { mpesaOrBankRef: contains } } },
        ],
      }
    : {}
  const where = { ...search, ...(status ? { status } : {}) }
  const [items, total, groups] = await Promise.all([
    prisma.booking.findMany({
      where,
      include: { fleetItem: { select: { id: true, name: true, registrationOrAssetCode: true, category: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.booking.count({ where }),
    prisma.booking.groupBy({ by: ['status'], where: search, _count: true }),
  ])
  const counts = Object.fromEntries(groups.map((g) => [g.status, g._count])) as Partial<Record<BookingStatus, number>>
  res.json({ items, total, page, pageSize: PAGE_SIZE, counts })
})

router.get('/:id', async (req, res) => {
  const booking = await prisma.booking.findUnique({
    where: { id: idOf(req) },
    include: {
      fleetItem: true,
      payments: { orderBy: { createdAt: 'asc' }, include: { verifiedBy: { select: { name: true } } } },
      auditLogs: { orderBy: { createdAt: 'desc' }, include: { staffUser: { select: { name: true } } } },
    },
  })
  if (!booking) throw notFound('Booking')
  const lockedBy = await prisma.booking.findFirst({
    where: { fleetItemId: booking.fleetItemId, status: { in: LOCKING_STATUSES }, id: { not: booking.id } },
    select: { id: true, referenceCode: true, status: true },
  })
  const targets: BookingStatus[] = ['QUOTED', 'APPROVED', 'PAID', 'ACTIVE', 'COMPLETED', 'REJECTED', 'CANCELLED']
  res.json({ ...booking, upfrontDue: upfrontDue(booking), lockedBy, nextStatuses: targets.filter((t) => canTransition(booking.status, t)) })
})

router.post('/:id/quote', async (req, res) => {
  const booking = await sendQuote(idOf(req), staffOf(res).id, sendQuoteSchema.parse(req.body ?? {}))
  inBackground(notifyClient('QUOTED', booking))
  res.json(booking)
})

router.post('/:id/approve', async (req, res) => {
  const booking = await approve(idOf(req), staffOf(res).id)
  inBackground(notifyClient('APPROVED', booking))
  res.json(booking)
})

router.post('/:id/payments', requireRole('ADMIN', 'FINANCE'), async (req, res) => {
  const input = paymentSchema.parse(req.body ?? {})
  const { booking, outcome, due } = await verifyPayment(idOf(req), staffOf(res).id, input)
  inBackground(notifyClient(outcome === 'PAID' ? 'PAID' : 'PAYMENT_RECEIVED', booking, { ...input, outcome }))
  res.json({ booking, outcome, upfrontDue: due })
})

router.post('/:id/activate', async (req, res) => {
  const booking = await activate(idOf(req), staffOf(res).id, activateSchema.parse(req.body ?? {}))
  inBackground(notifyClient('ACTIVE', booking))
  res.json(booking)
})

router.post('/:id/complete', async (req, res) => {
  const input = completeSchema.parse(req.body ?? {})
  const booking = await complete(idOf(req), staffOf(res).id, { ...input, blacklistReason: input.condition === 'MAINTENANCE' ? input.blacklistReason : undefined })
  inBackground(notifyClient('COMPLETED', booking))
  res.json(booking)
})

for (const [path, status] of [['reject', 'REJECTED'], ['cancel', 'CANCELLED']] as const) {
  router.post(`/:id/${path}`, async (req, res) => {
    const booking = await close(idOf(req), staffOf(res).id, status, closeSchema.parse(req.body ?? {}).reason)
    inBackground(notifyClient(status, booking))
    res.json(booking)
  })
}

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
