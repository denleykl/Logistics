import { Router } from 'express'
import { prisma } from '../lib/prisma'
import { requireAuth } from '../middleware/requireAuth'

const router = Router()
router.use(requireAuth)

const STATUSES = ['AVAILABLE', 'BOOKED', 'MAINTENANCE', 'INACTIVE']
const CATEGORIES = ['TRUCK', 'HEAVY_MACHINERY', 'PICKUP', 'TRAILER']
const text = (v: unknown, max = 100) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

function date(v: unknown): Date | null | undefined {
  if (v === undefined || v === null || v === '') return undefined
  const d = new Date(String(v))
  return Number.isNaN(d.getTime()) ? null : d
}

router.get('/', async (_req, res) => {
  res.json(await prisma.vehicle.findMany({ orderBy: { plate: 'asc' } }))
})

router.post('/', async (req, res) => {
  const plate = text(req.body?.plate, 15)?.toUpperCase()
  const type = text(req.body?.type)
  const category = req.body?.category ?? 'TRUCK'
  const monthlyRate = Number(req.body?.monthlyRate)
  const capacitySpecs = text(req.body?.capacitySpecs, 200)
  const requiredLicenseClass = text(req.body?.requiredLicenseClass, 20)
  const inspectionExpiry = date(req.body?.inspectionExpiry)
  const insuranceExpiry = date(req.body?.insuranceExpiry)

  if (!plate || !type) return res.status(400).json({ error: 'Registration plate and vehicle type are required.' })
  if (!Number.isFinite(monthlyRate) || monthlyRate <= 0) return res.status(400).json({ error: 'A positive monthly lease rate is required.' })
  if (!CATEGORIES.includes(category)) return res.status(400).json({ error: `Category must be one of: ${CATEGORIES.join(', ')}` })
  if (inspectionExpiry === null || insuranceExpiry === null) return res.status(400).json({ error: 'Invalid date.' })

  const vehicle = await prisma.vehicle.create({ data: { plate, type, category, monthlyRate, capacitySpecs, requiredLicenseClass, inspectionExpiry, insuranceExpiry } })
  res.status(201).json(vehicle)
})

router.patch('/:id', async (req, res) => {
  const data: Record<string, unknown> = {}
  let currentStatus: string | null = null
  if (req.body?.status !== undefined) {
    if (!STATUSES.includes(req.body.status)) {
      return res.status(400).json({ error: `Status must be one of: ${STATUSES.join(', ')}` })
    }
    const current = await prisma.vehicle.findUnique({ where: { id: req.params.id } })
    if (!current) return res.status(404).json({ error: 'Vehicle not found.' })
    if (req.body.status === 'BOOKED' || current.status === 'BOOKED') {
      return res.status(409).json({ error: 'Vehicle locking and release must happen through the guarded booking workflow.' })
    }
    if (['MAINTENANCE', 'INACTIVE'].includes(req.body.status)) {
      const activeBooking = await prisma.booking.findFirst({ where: { vehicleId: current.id, status: { in: ['APPROVED', 'PAID', 'ACTIVE', 'ON_HOLD'] } } })
      if (activeBooking) return res.status(409).json({ error: 'A vehicle attached to an approved or active booking cannot be taken out of service.' })
    }
    currentStatus = current.status
    data.status = req.body.status
  }
  if (req.body?.type !== undefined) {
    const type = text(req.body.type)
    if (!type) return res.status(400).json({ error: 'Type cannot be empty.' })
    data.type = type
  }
  if (req.body?.category !== undefined) {
    if (!CATEGORIES.includes(req.body.category)) return res.status(400).json({ error: `Category must be one of: ${CATEGORIES.join(', ')}` })
    data.category = req.body.category
  }
  if (req.body?.monthlyRate !== undefined) {
    const monthlyRate = Number(req.body.monthlyRate)
    if (!Number.isFinite(monthlyRate) || monthlyRate <= 0) return res.status(400).json({ error: 'Monthly rate must be positive.' })
    data.monthlyRate = monthlyRate
  }
  for (const key of ['capacitySpecs', 'requiredLicenseClass'] as const) {
    if (req.body?.[key] !== undefined) data[key] = text(req.body[key], key === 'capacitySpecs' ? 200 : 20)
  }
  for (const key of ['lastService', 'nextService', 'inspectionExpiry', 'insuranceExpiry'] as const) {
    if (req.body?.[key] !== undefined) {
      const d = date(req.body[key])
      if (d === null) return res.status(400).json({ error: 'Invalid date.' })
      data[key] = d ?? null
    }
  }
  if (Object.keys(data).length === 0) return res.json(await prisma.vehicle.findUnique({ where: { id: req.params.id } }))
  if (currentStatus !== null) {
    const staffId = (req as typeof req & { staff?: { staffId?: string } }).staff?.staffId
    const outcome = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Vehicle" WHERE "id" = ${req.params.id} FOR UPDATE`
      const current = await tx.vehicle.findUnique({ where: { id: req.params.id } })
      if (!current || current.status === 'BOOKED' || current.status !== currentStatus) return { error: 'Vehicle status changed concurrently; refresh and try again.' }
      if (['MAINTENANCE', 'INACTIVE'].includes(String(data.status))) {
        const activeBooking = await tx.booking.findFirst({ where: { vehicleId: current.id, status: { in: ['APPROVED', 'PAID', 'ACTIVE', 'ON_HOLD'] } } })
        if (activeBooking) return { error: 'A vehicle attached to an approved or active booking cannot be taken out of service.' }
      }
      const updated = await tx.vehicle.update({ where: { id: current.id }, data: data as any })
      const bookings = await tx.booking.findMany({ where: { vehicleId: current.id }, select: { id: true } })
      if (bookings.length) await tx.activityLog.createMany({ data: bookings.map((booking) => ({ bookingId: booking.id, staffUserId: staffId, action: 'VEHICLE_STATUS_CHANGED', metadata: { from: currentStatus, to: req.body.status } })) })
      return { vehicle: updated }
    })
    if ('error' in outcome) return res.status(409).json({ error: outcome.error })
    return res.json(outcome.vehicle)
  }
  res.json(await prisma.vehicle.update({ where: { id: req.params.id }, data }))
})

export default router
