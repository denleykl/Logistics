import { Router } from 'express'
import { prisma } from '../lib/prisma'
import { requireAuth } from '../middleware/requireAuth'
import { normalizePhone } from '../lib/phone'

const router = Router()
router.use(requireAuth)

const text = (v: unknown, max = 100) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/** undefined = not provided, null = invalid, Date = ok */
function date(v: unknown): Date | null | undefined {
  if (v === undefined || v === null || v === '') return undefined
  const d = new Date(String(v))
  return Number.isNaN(d.getTime()) ? null : d
}

router.get('/', async (_req, res) => {
  res.json(await prisma.driver.findMany({ orderBy: { name: 'asc' } }))
})

router.post('/', async (req, res) => {
  const name = text(req.body?.name)
  const phone = typeof req.body?.phone === 'string' ? normalizePhone(req.body.phone) : null
  const licenseExpiry = date(req.body?.licenseExpiry)
  const medicalExpiry = date(req.body?.medicalExpiry)

  if (!name) return res.status(400).json({ error: 'Driver name is required.' })
  if (!phone) return res.status(400).json({ error: 'A valid phone number is required, e.g. 0712 345 678.' })
  if (licenseExpiry === null || medicalExpiry === null) return res.status(400).json({ error: 'Invalid date.' })

  const driver = await prisma.driver.create({
    data: { name, phone, licenseClass: text(req.body?.licenseClass, 20), licenseExpiry, medicalExpiry },
  })
  res.status(201).json(driver)
})

router.patch('/:id', async (req, res) => {
  const data: Record<string, unknown> = {}
  if (req.body?.status !== undefined) {
    if (!['AVAILABLE', 'OFF_DUTY'].includes(req.body.status)) {
      return res.status(400).json({ error: 'Driver status can be set to AVAILABLE or OFF_DUTY; ON_DUTY is controlled by lease start.' })
    }
    const current = await prisma.driver.findUnique({ where: { id: req.params.id }, include: { bookings: { where: { status: 'ACTIVE' }, select: { id: true } } } })
    if (!current) return res.status(404).json({ error: 'Driver not found.' })
    if (req.body.status === 'AVAILABLE' && current.bookings.length > 0) {
      return res.status(409).json({ error: 'A driver assigned to an active lease cannot be marked available.' })
    }
    data.status = req.body.status
  }
  if (req.body?.name !== undefined) {
    const name = text(req.body.name)
    if (!name) return res.status(400).json({ error: 'Name cannot be empty.' })
    data.name = name
  }
  if (req.body?.phone !== undefined) {
    const phone = normalizePhone(String(req.body.phone))
    if (!phone) return res.status(400).json({ error: 'Invalid phone number.' })
    data.phone = phone
  }
  if (req.body?.licenseClass !== undefined) data.licenseClass = text(req.body.licenseClass, 20)
  for (const key of ['licenseExpiry', 'medicalExpiry'] as const) {
    if (req.body?.[key] !== undefined) {
      const d = date(req.body[key])
      if (d === null) return res.status(400).json({ error: 'Invalid date.' })
      data[key] = d ?? null
    }
  }
  res.json(await prisma.driver.update({ where: { id: req.params.id }, data }))
})

export default router
