import { Router } from 'express'
import type { Prisma } from '@prisma/client'
import { prisma } from '../lib/prisma'
import { requireAuth, type AuthedRequest } from '../middleware/requireAuth'
import { sendSms } from '../lib/sms'
import { escapeHtml } from '../lib/html'
import { notifyEmail } from '../lib/notifications'

const router = Router()
router.use(requireAuth)
const STATUSES = ['PENDING_REVIEW', 'QUOTED', 'APPROVED', 'PAID', 'ACTIVE', 'COMPLETED', 'REJECTED', 'CANCELLED', 'ON_HOLD'] as const
const routeId = (value: string | string[]) => Array.isArray(value) ? value[0] : value
const money = (value: number) => value.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const audit = (tx: Prisma.TransactionClient, bookingId: string, staffUserId: string | undefined, action: string, metadata?: object) =>
  tx.activityLog.create({ data: { bookingId, staffUserId, action, metadata } })

router.get('/', async (req, res) => {
  const { status } = req.query
  if (status !== undefined && !STATUSES.includes(String(status) as (typeof STATUSES)[number])) {
    return res.status(400).json({ error: `Status must be one of: ${STATUSES.join(', ')}` })
  }
  const bookings = await prisma.booking.findMany({
    where: status ? { status: status as (typeof STATUSES)[number] } : undefined,
    include: { driver: true, vehicle: true, payments: { orderBy: { verifiedAt: 'asc' } } },
    orderBy: { createdAt: 'desc' },
  })
  res.json(bookings)
})

router.get('/:id', async (req, res) => {
  const booking = await prisma.booking.findUnique({
    where: { id: req.params.id },
    include: { driver: true, vehicle: true, payments: true, activityLogs: { orderBy: { createdAt: 'desc' } } },
  })
  if (!booking) return res.status(404).json({ error: 'Booking not found.' })
  res.json(booking)
})

router.patch('/:id/quote', async (req: AuthedRequest, res) => {
  const monthlyRate = Number(req.body?.finalMonthlyRate)
  const mobilizationFee = Number(req.body?.mobilizationFee ?? 0)
  if (!Number.isFinite(monthlyRate) || monthlyRate <= 0 || !Number.isFinite(mobilizationFee) || mobilizationFee < 0) {
    return res.status(400).json({ error: 'A positive monthly rate and non-negative mobilization fee are required.' })
  }
  const outcome = await prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({ where: { id: routeId(req.params.id) }, include: { vehicle: true } })
    if (!booking) return { error: 'Booking not found.', status: 404 as const }
    if (booking.status !== 'PENDING_REVIEW') return { error: 'Only pending requests can be quoted.', status: 409 as const }
    const finalQuotedAmount = monthlyRate * booking.leaseMonths + mobilizationFee
    const updated = await tx.booking.update({ where: { id: booking.id }, data: { finalMonthlyRate: monthlyRate, mobilizationFee, finalQuotedAmount, status: 'QUOTED' }, include: { vehicle: true } })
    await tx.bookingStatusHistory.create({ data: { bookingId: booking.id, from: 'PENDING_REVIEW', to: 'QUOTED' } })
    await audit(tx, booking.id, req.staff?.staffId, 'QUOTE_SENT', { monthlyRate, mobilizationFee, finalQuotedAmount })
    return { booking: updated }
  })
  if ('error' in outcome) return res.status(outcome.status ?? 500).json({ error: outcome.error })
  const b = outcome.booking
  await notifyEmail(
    b.id,
    'OFFICIAL_QUOTE',
    b.customerEmail,
    `Official leasing quote: ${b.referenceCode}`,
    `<p>Hi ${escapeHtml(b.customerName)},</p><p>Your official quote for ${escapeHtml(b.vehicle?.type ?? 'equipment')} is ready.</p><p>Monthly rate: KES ${money(Number(b.finalMonthlyRate))} × ${b.leaseMonths} months; mobilization: KES ${money(Number(b.mobilizationFee))}; total: <strong>KES ${money(Number(b.finalQuotedAmount))}</strong>.</p><p>Reference: ${escapeHtml(b.referenceCode)}. Contact our team to accept this quote.</p>`,
  )
  res.json(b)
})

router.patch('/:id/status', async (req: AuthedRequest, res) => {
  const target = req.body?.status as string
  if (target !== 'RESUME' && !STATUSES.includes(target as (typeof STATUSES)[number])) return res.status(400).json({ error: `Status must be one of: ${STATUSES.join(', ')}, RESUME` })
  if (['QUOTED', 'PAID', 'ACTIVE'].includes(target)) return res.status(400).json({ error: 'Use the dedicated quote, payment, or start workflow for this transition.' })

  const outcome = await prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({ where: { id: routeId(req.params.id) }, include: { vehicle: true } })
    if (!booking) return { error: 'Booking not found.', status: 404 as const }
    let nextStatus: (typeof STATUSES)[number] | 'RESUME' = target as (typeof STATUSES)[number] | 'RESUME'
    let heldFromStatus = booking.heldFromStatus
    let historyFrom = booking.status

    if (nextStatus === 'ON_HOLD') {
      if (['COMPLETED', 'REJECTED', 'CANCELLED', 'ON_HOLD'].includes(booking.status)) return { error: 'This booking cannot be put on hold.', status: 409 as const }
      heldFromStatus = booking.status
    } else if (booking.status === 'ON_HOLD' && nextStatus === 'RESUME') {
      if (!booking.heldFromStatus) return { error: 'There is no saved status to resume.', status: 409 as const }
      if (booking.vehicleId && ['APPROVED', 'PAID', 'ACTIVE'].includes(booking.heldFromStatus)) {
        const vehicle = await tx.vehicle.findUnique({ where: { id: booking.vehicleId } })
        if (!vehicle || vehicle.status !== 'BOOKED') return { error: 'The reserved vehicle is no longer available; contact an administrator.', status: 409 as const }
      }
      nextStatus = booking.heldFromStatus
      historyFrom = 'ON_HOLD'
      heldFromStatus = null
    } else if (nextStatus === 'APPROVED') {
      if (booking.status !== 'QUOTED' || !booking.vehicleId || !booking.finalQuotedAmount) return { error: 'A quoted booking with a final amount and selected vehicle is required.', status: 409 as const }
      await tx.$queryRaw`SELECT "id" FROM "Vehicle" WHERE "id" = ${booking.vehicleId} FOR UPDATE`
      const lock = await tx.vehicle.updateMany({ where: { id: booking.vehicleId, status: 'AVAILABLE' }, data: { status: 'BOOKED' } })
      if (lock.count !== 1) return { error: 'The selected vehicle is no longer available.', status: 409 as const }
    } else if (nextStatus === 'COMPLETED' || nextStatus === 'CANCELLED' || nextStatus === 'REJECTED') {
      if (['COMPLETED', 'CANCELLED', 'REJECTED'].includes(booking.status)) return { error: 'Booking is already terminal.', status: 409 as const }
      if (nextStatus === 'COMPLETED' && booking.status !== 'ACTIVE') return { error: 'Only an active lease can be completed.', status: 409 as const }
      if (nextStatus === 'COMPLETED' && booking.isWetLease && !booking.driverId) return { error: 'Active wet lease is missing its assigned driver; resolve assignment before completing.', status: 409 as const }
      if (nextStatus === 'REJECTED' && !['PENDING_REVIEW', 'QUOTED'].includes(booking.status)) return { error: 'Only pending or quoted requests can be rejected.', status: 409 as const }
      const heldStatus = booking.status === 'ON_HOLD' ? booking.heldFromStatus : booking.status
      if (booking.vehicleId && ['APPROVED', 'PAID', 'ACTIVE'].includes(heldStatus ?? '')) {
        await tx.$queryRaw`SELECT "id" FROM "Vehicle" WHERE "id" = ${booking.vehicleId} FOR UPDATE`
        const ownsVehicle = await tx.booking.count({ where: { vehicleId: booking.vehicleId, id: { not: booking.id }, OR: [
          { status: { in: ['APPROVED', 'PAID', 'ACTIVE'] } },
          { status: 'ON_HOLD', heldFromStatus: { in: ['APPROVED', 'PAID', 'ACTIVE'] } },
        ] } })
        if (ownsVehicle === 0) {
          await tx.vehicle.updateMany({ where: { id: booking.vehicleId, status: 'BOOKED' }, data: { status: 'AVAILABLE' } })
        }
      }
      if (booking.driverId) {
        await tx.$queryRaw`SELECT "id" FROM "Driver" WHERE "id" = ${booking.driverId} FOR UPDATE`
        const ownsDriver = await tx.booking.count({ where: { driverId: booking.driverId, id: { not: booking.id }, OR: [
          { status: 'ACTIVE' },
          { status: 'ON_HOLD', heldFromStatus: 'ACTIVE' },
        ] } })
        if (ownsDriver === 0) await tx.driver.updateMany({ where: { id: booking.driverId, status: 'ON_DUTY' }, data: { status: 'AVAILABLE' } })
      }
    } else {
      return { error: 'That state transition is not allowed.', status: 409 as const }
    }

    const finalStatus = nextStatus as (typeof STATUSES)[number]
    const updated = await tx.booking.update({ where: { id: booking.id }, data: { status: finalStatus, heldFromStatus } })
    await tx.bookingStatusHistory.create({ data: { bookingId: booking.id, from: historyFrom, to: finalStatus } })
    await audit(tx, booking.id, req.staff?.staffId, 'STATUS_CHANGED', { from: booking.status, to: finalStatus })
    return { booking: updated }
  })
  if ('error' in outcome) return res.status(outcome.status ?? 500).json({ error: outcome.error })

  const b = outcome.booking
  if (b.status === 'APPROVED') {
    await notifyEmail(b.id, 'JOB_APPROVED', b.customerEmail, `Lease approved: ${b.referenceCode}`, `<p>Your lease ${escapeHtml(b.referenceCode)} is approved.</p><p>Payment instructions: ${escapeHtml(process.env.PAYMENT_INSTRUCTIONS ?? 'Please contact our finance team for M-Pesa or bank payment details.')}</p><p>Use ${escapeHtml(b.referenceCode)} as your payment reference. Amount due: KES ${money(Number(b.finalQuotedAmount))}.</p>`)
  } else {
    const messages: Partial<Record<typeof b.status, { subject: string; text: string }>> = {
      COMPLETED: { subject: 'Lease completed', text: 'Your lease has been marked complete. Our team will coordinate equipment collection or release.' },
      CANCELLED: { subject: 'Lease request cancelled', text: 'Your lease request has been cancelled. Contact our team if you believe this was made in error.' },
      REJECTED: { subject: 'Lease request update', text: 'We are unable to proceed with this lease request. Please contact our team for further information.' },
      ON_HOLD: { subject: 'Lease request on hold', text: 'Your lease request has been placed on hold. Our team will contact you with an update.' },
    }
    const message = messages[b.status]
    if (message) await notifyEmail(b.id, `STATUS_${b.status}`, b.customerEmail, `${message.subject}: ${b.referenceCode}`, `<p>${escapeHtml(message.text)}</p><p>Reference: ${escapeHtml(b.referenceCode)}</p>`)
    if (target === 'RESUME') await notifyEmail(b.id, `STATUS_RESUMED_${b.status}`, b.customerEmail, `Lease request resumed — ${b.referenceCode}`, `<p>Your lease request ${escapeHtml(b.referenceCode)} has been resumed and is now ${escapeHtml(b.status)}.</p>`)
  }
  res.json(b)
})

router.patch('/:id/start', async (req: AuthedRequest, res) => {
  const requestedDriverId = typeof req.body?.driverId === 'string' ? req.body.driverId : null
  const outcome = await prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({ where: { id: routeId(req.params.id) }, include: { vehicle: true } })
    if (!booking) return { error: 'Booking not found.', status: 404 as const }
    if (booking.status !== 'PAID' || booking.paymentStatus !== 'PAID') return { error: 'Payment must be verified before work starts.', status: 409 as const }
    if (!booking.vehicleId || booking.vehicle?.status !== 'BOOKED') return { error: 'The vehicle must be locked to this booking before work starts.', status: 409 as const }

    let driver = null
    if (booking.isWetLease) {
      const driverId = requestedDriverId ?? booking.driverId
      if (!driverId) return { error: 'Wet leases require an assigned driver.', status: 400 as const }
      driver = await tx.driver.findUnique({ where: { id: driverId } })
      if (!driver || driver.status !== 'AVAILABLE') return { error: 'Selected driver is unavailable.', status: 409 as const }
      const now = new Date()
      if (!driver.licenseExpiry || driver.licenseExpiry <= now || !driver.medicalExpiry || driver.medicalExpiry <= now) {
        return { error: 'Driver licence and medical certification must both be current.', status: 400 as const }
      }
      if (booking.vehicle.requiredLicenseClass && driver.licenseClass !== booking.vehicle.requiredLicenseClass) {
        return { error: `Driver must hold licence class ${booking.vehicle.requiredLicenseClass}.`, status: 400 as const }
      }
      const claimed = await tx.driver.updateMany({ where: { id: driverId, status: 'AVAILABLE' }, data: { status: 'ON_DUTY' } })
      if (claimed.count !== 1) return { error: 'Selected driver was assigned to another job.', status: 409 as const }
    } else if (requestedDriverId) {
      return { error: 'Dry leases do not require an internal driver.', status: 400 as const }
    }

    const startedAt = new Date()
    const endDate = new Date(startedAt)
    const targetDay = endDate.getDate()
    endDate.setDate(1)
    endDate.setMonth(endDate.getMonth() + booking.leaseMonths)
    const finalDay = new Date(endDate.getFullYear(), endDate.getMonth() + 1, 0).getDate()
    endDate.setDate(Math.min(targetDay, finalDay))
    const updated = await tx.booking.update({
      where: { id: booking.id },
      data: { status: 'ACTIVE', driverId: driver?.id ?? null, startDate: startedAt, endDate },
      include: { driver: true, vehicle: true },
    })
    await tx.bookingStatusHistory.create({ data: { bookingId: booking.id, from: 'PAID', to: 'ACTIVE' } })
    await audit(tx, booking.id, req.staff?.staffId, 'LEASE_STARTED', { driverId: driver?.id ?? null, startDate: startedAt.toISOString(), endDate: endDate.toISOString() })
    return { booking: updated }
  })
  if ('error' in outcome) return res.status(outcome.status ?? 500).json({ error: outcome.error })

  const b = outcome.booking
  await notifyEmail(b.id, 'WORK_STARTED', b.customerEmail, `Lease started: ${b.referenceCode}`, `<p>Your lease ${escapeHtml(b.referenceCode)} is now active.</p><p>${b.driver ? `Driver: ${escapeHtml(b.driver.name)} (${escapeHtml(b.driver.phone)}). ` : 'This is an equipment-only lease. '}${b.vehicle ? `Equipment: ${escapeHtml(b.vehicle.type)}, registration ${escapeHtml(b.vehicle.plate)}.` : ''}</p><p>Lease ends ${b.endDate?.toLocaleDateString('en-KE')}.</p>`)
  if (b.driver) await sendSms({ to: b.driver.phone, body: `New lease job ${b.referenceCode}: ${b.origin ?? 'site'} → ${b.destination ?? 'destination'} for ${b.customerName}.` })
  res.json(b)
})

export default router
