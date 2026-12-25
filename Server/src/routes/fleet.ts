import type { Prisma } from '@prisma/client'
import { Router } from 'express'
import { LOCKING_ITEM_STATUSES } from '../lib/booking-state-machine'
import { complianceStatus } from '../lib/compliance'
import { conflict, notFound } from '../lib/errors'
import { prisma } from '../lib/prisma'
import { blacklistSchema, createFleetSchema, updateFleetSchema } from '../lib/validation'
import { requireAuth, staffOf } from '../middleware/requireAuth'
import { rules } from '../settings'

const router = Router()
router.use(requireAuth)

/** All units, including hidden ones, with the booking that holds each, compliance status, open outage, and waiting requests. */
router.get('/', async (_req, res) => {
  const now = new Date()
  const items = await prisma.fleetItem.findMany({
    include: {
      bookingItems: {
        where: { itemStatus: { in: LOCKING_ITEM_STATUSES } },
        select: { itemStatus: true, endDate: true, booking: { select: { id: true, referenceCode: true, companyName: true } } },
        take: 1,
      },
      outages: {
        where: { endedAt: null },
        orderBy: { startedAt: 'desc' },
        take: 1,
        select: { startedAt: true, source: true, reason: true },
      },
      _count: { select: { bookingItems: { where: { itemStatus: 'PENDING' } } } },
    },
    orderBy: [{ category: 'asc' }, { name: 'asc' }, { registrationOrAssetCode: 'asc' }],
  })
  res.json(
    items.map(({ bookingItems: [held], outages: [openOutage], _count, ...item }) => ({
      ...item,
      lockedBy: held ? { ...held.booking, itemStatus: held.itemStatus, endDate: held.endDate } : null,
      openRequests: _count.bookingItems,
      complianceStatus: complianceStatus(item, now),
      openOutage: openOutage ? { startedAt: openOutage.startedAt, source: openOutage.source, reason: openOutage.reason } : null,
    })),
  )
})

const duplicateCode = (error: unknown, code?: string): never => {
  if ((error as { code?: string }).code === 'P2002') throw conflict(`${code ?? 'That code'} is already in the fleet.`, 'DUPLICATE')
  throw error
}

/** For the form that adds a machine: usual rates, to catch a wrong type or a missing zero. */
router.get('/usual-rates', (_req, res) => {
  res.json(rules.usualMonthlyRates)
})

router.post('/', async (req, res) => {
  const data = createFleetSchema.parse(req.body ?? {})
  const item = await prisma
    .$transaction(async (tx) => {
      const created = await tx.fleetItem.create({ data })
      await tx.auditLog.create({
        data: {
          fleetItemId: created.id,
          staffUserId: staffOf(res).id,
          action: 'UNIT_ADDED',
          metadata: { monthlyRateKes: created.monthlyRateKes, ...(created.dailyRateKes !== null ? { dailyRateKes: created.dailyRateKes } : {}) },
        },
      })
      return created
    })
    .catch((error) => duplicateCode(error, data.registrationOrAssetCode))
  res.status(201).json(item)
})

router.patch('/:id', async (req, res) => {
  const id = String(req.params.id)
  const data = updateFleetSchema.parse(req.body ?? {})
  const item = await prisma
    .$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "FleetItem" WHERE "id" = ${id} FOR UPDATE`
      const before = await tx.fleetItem.findUnique({ where: { id } })
      if (!before) throw notFound('Unit')
      const resetAlerts: Prisma.FleetItemUpdateInput = {
        ...(data.insuranceExpiry !== undefined && (data.insuranceExpiry?.getTime() ?? null) !== (before.insuranceExpiry?.getTime() ?? null) ? { insuranceExpiryAlertSentAt: null } : {}),
        ...(data.inspectionExpiry !== undefined && (data.inspectionExpiry?.getTime() ?? null) !== (before.inspectionExpiry?.getTime() ?? null) ? { ntsaExpiryAlertSentAt: null } : {}),
      }
      const after = await tx.fleetItem.update({ where: { id }, data: { ...data, ...resetAlerts } })
      const changes: Record<string, Prisma.InputJsonValue> = {}
      for (const key of Object.keys(data) as (keyof typeof data)[]) {
        const [from, to] = [JSON.stringify(before[key] ?? null), JSON.stringify(after[key] ?? null)]
        if (from !== to) changes[key] = { from: JSON.parse(from), to: JSON.parse(to) }
      }
      if (Object.keys(changes).length) {
        await tx.auditLog.create({ data: { fleetItemId: id, staffUserId: staffOf(res).id, action: 'UNIT_UPDATED', metadata: changes } })
      }
      return after
    })
    .catch((error) => duplicateCode(error, data.registrationOrAssetCode))
  res.json(item)
})

/** Takes a unit off the market. Refused while it is held, because the client has a claim on it. */
router.post('/:id/blacklist', async (req, res) => {
  const id = String(req.params.id)
  const { reason } = blacklistSchema.parse(req.body ?? {})
  const item = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "FleetItem" WHERE "id" = ${id} FOR UPDATE`
    const unit = await tx.fleetItem.findUnique({ where: { id } })
    if (!unit) throw notFound('Unit')
    if (unit.isBlacklisted) throw conflict(`${unit.name} is already off the catalog.`, 'ALREADY_BLACKLISTED')
    const holder = await tx.bookingItem.findFirst({ where: { fleetItemId: id, itemStatus: { in: LOCKING_ITEM_STATUSES } }, select: { booking: { select: { referenceCode: true } } } })
    if (holder) throw conflict(`${unit.name} is held by ${holder.booking.referenceCode}. Cancel or complete that booking first.`, 'UNIT_LOCKED')
    const now = new Date()
    await tx.fleetOutage.create({
      data: { fleetItemId: id, reason, source: 'MANUAL_BLACKLIST', startedAt: now, createdById: staffOf(res).id },
    })
    await tx.auditLog.create({ data: { fleetItemId: id, staffUserId: staffOf(res).id, action: 'UNIT_BLACKLISTED', metadata: { reason } } })
    return tx.fleetItem.update({ where: { id }, data: { isBlacklisted: true, blacklistReason: reason, blacklistedAt: now } })
  })
  res.json(item)
})

router.post('/:id/clear', async (req, res) => {
  const id = String(req.params.id)
  const item = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "FleetItem" WHERE "id" = ${id} FOR UPDATE`
    const unit = await tx.fleetItem.findUnique({ where: { id } })
    if (!unit) throw notFound('Unit')
    if (unit.monthlyRateKes <= 0) throw conflict('Set a monthly rate before returning this unit to the catalog.', 'RATE_MISSING')
    const now = new Date()
    await tx.fleetOutage.updateMany({ where: { fleetItemId: id, endedAt: null }, data: { endedAt: now, resolvedById: staffOf(res).id } })
    await tx.auditLog.create({ data: { fleetItemId: id, staffUserId: staffOf(res).id, action: 'UNIT_CLEARED', metadata: { previousReason: unit.blacklistReason } } })
    return tx.fleetItem.update({ where: { id }, data: { isBlacklisted: false, blacklistReason: null, blacklistedAt: null } })
  })
  res.json(item)
})

export default router
