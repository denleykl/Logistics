import { randomBytes } from 'node:crypto'
import { Router } from 'express'
import { prisma } from '../lib/prisma'
import { normalizePhone } from '../lib/phone'
import { escapeHtml } from '../lib/html'
import { notifyEmail } from '../lib/notifications'

const router = Router()
const clean = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

function money(value: number) {
  return value.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

router.get('/fleet', async (_req, res) => {
  const vehicles = await prisma.vehicle.findMany({
    where: { status: 'AVAILABLE', monthlyRate: { gt: 0 } },
    select: { id: true, type: true, category: true, plate: true, monthlyRate: true, capacitySpecs: true, requiredLicenseClass: true },
    orderBy: { type: 'asc' },
  })
  res.json(vehicles)
})

router.post('/', async (req, res) => {
  const name = clean(req.body?.name)
  const companyName = clean(req.body?.companyName ?? req.body?.company)
  const email = clean(req.body?.email)
  const rawPhone = clean(req.body?.phone, 30)
  const vehicleId = clean(req.body?.vehicleId, 100)
  const origin = clean(req.body?.origin)
  const destination = clean(req.body?.destination)
  const workDescription = clean(req.body?.workDescription ?? req.body?.message, 2000)
  const leaseMonths = Number(req.body?.leaseMonths ?? 1)
  const isWetLease = true
  const expectedStartDate = req.body?.expectedStartDate ? new Date(String(req.body.expectedStartDate)) : null

  if (!name || !companyName || !email || !vehicleId || !workDescription || !origin || !destination) {
    return res.status(400).json({ error: 'Name, company, email, machine, route, and work description are required.' })
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'A valid email is required.' })
  if (!Number.isInteger(leaseMonths) || leaseMonths < 1 || leaseMonths > 60) return res.status(400).json({ error: 'Lease duration must be from 1 to 60 months.' })
  if (expectedStartDate && Number.isNaN(expectedStartDate.getTime())) return res.status(400).json({ error: 'Invalid expected start date.' })

  const phone = rawPhone ? normalizePhone(rawPhone) : null
  if (rawPhone && !phone) return res.status(400).json({ error: 'Enter a valid phone number.' })

  const booking = await prisma.$transaction(async (tx) => {
    const vehicle = await tx.vehicle.findUnique({ where: { id: vehicleId } })
    if (!vehicle || vehicle.status !== 'AVAILABLE' || Number(vehicle.monthlyRate) <= 0) return null

    const referenceCode = `QTE-${new Date().getFullYear()}-${randomBytes(4).toString('hex').toUpperCase()}`
    return tx.booking.create({
      data: {
        referenceCode,
        customerName: name,
        customerEmail: email,
        customerPhone: phone,
        company: companyName,
        companyName,
        cargoType: vehicle.type,
        origin,
        destination,
        message: workDescription,
        workDescription,
        vehicleId,
        leaseMonths,
        baseMonthlyRate: vehicle.monthlyRate,
        isWetLease,
        expectedStartDate,
      },
      include: { vehicle: true },
    })
  })

  if (!booking) return res.status(409).json({ error: 'That machine is no longer available. Refresh the fleet and choose another.' })

  const estimate = Number(booking.baseMonthlyRate) * leaseMonths
  const vehicleDescription = `${booking.vehicle?.type ?? 'Equipment'}${booking.vehicle?.capacitySpecs ? ` (${booking.vehicle.capacitySpecs})` : ''}`
  const sent = await notifyEmail(
    booking.id,
    'QUOTE_RECEIVED',
    email,
    `Quote request received: ${booking.referenceCode}`,
    `<p>Hi ${escapeHtml(name)},</p><p>We received request <strong>${escapeHtml(booking.referenceCode)}</strong> for ${escapeHtml(vehicleDescription)}.</p><p>Lease term: ${leaseMonths} month(s). Indicative base rental: KES ${money(estimate)} (subject to final quotation and mobilization).</p><p>Route: ${escapeHtml(origin)} to ${escapeHtml(destination)}.</p><p>Our team will review your request and send the official quote.</p>`,
  )
  const staffInbox = process.env.STAFF_NOTIFICATION_EMAIL ?? 'dispatch@yourdomain.com'
  await notifyEmail(
    booking.id,
    'STAFF_QUOTE_REQUEST',
    staffInbox,
    `New leasing request: ${booking.referenceCode}`,
    `<p>New request <strong>${escapeHtml(booking.referenceCode)}</strong> from ${escapeHtml(name)} (${escapeHtml(companyName)}, ${escapeHtml(email)}).</p><p>${escapeHtml(vehicleDescription)} x ${leaseMonths} months; indicative KES ${money(estimate)}.</p><p>${escapeHtml(origin)} to ${escapeHtml(destination)}</p><p>${escapeHtml(workDescription)}</p>`,
  )

  res.status(201).json({ id: booking.id, referenceCode: booking.referenceCode, status: booking.status, notificationSent: sent })
})

export default router
