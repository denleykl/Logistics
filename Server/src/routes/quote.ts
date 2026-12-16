import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { LOCKING_STATUSES } from '../lib/booking-state-machine'
import { conflict, HttpError, notFound } from '../lib/errors'
import { inBackground, notifyClient, notifyStaff } from '../lib/notifications'
import { normalizeKenyanPhone } from '../lib/phone'
import { paymentInstructions } from '../lib/payment-instructions'
import { upfrontDue } from '../lib/pricing'
import { prisma } from '../lib/prisma'
import { nextReferenceCode } from '../lib/reference'
import { CURRENT_TERMS_VERSION, currentTerms, termsByVersion } from '../lib/terms'
import { isValidTrackingKey, trackingKey } from '../lib/tracking'
import { quoteRequestSchema } from '../lib/validation'

const router = Router()

const limiter = (limit: number, minutes: number, error: string, skipFailedRequests = false) =>
  rateLimit({ skipFailedRequests, windowMs: minutes * 60_000, limit, standardHeaders: 'draft-7', legacyHeaders: false, message: { error, code: 'RATE_LIMITED' } })
// Only accepted requests count, so fixing typos in the form never locks anyone out.
// The catalog itself has no limit.
const submitLimiter = limiter(10, 60, 'Too many requests from this connection. Try again in an hour, or call us.', true)
const lookupLimiter = limiter(60, 15, 'Too many lookups. Try again in a few minutes.')

/** Public catalog. Blacklisted units are never returned, not even as unavailable. */
router.get('/fleet', async (_req, res) => {
  const items = await prisma.fleetItem.findMany({
    where: { isBlacklisted: false, monthlyRateKes: { gt: 0 } },
    select: {
      id: true, name: true, category: true, registrationOrAssetCode: true, specs: true,
      monthlyRateKes: true, estimatedMobilizationKes: true, imageUrl: true,
      bookings: { where: { status: { in: LOCKING_STATUSES } }, select: { id: true }, take: 1 },
    },
    orderBy: [{ category: 'asc' }, { monthlyRateKes: 'asc' }],
  })
  res.set('Cache-Control', 'no-store').json(items.map(({ bookings, ...item }) => ({ ...item, availability: bookings.length ? 'LEASED' : 'AVAILABLE' })))
})

router.get('/terms', (_req, res) => {
  res.json(currentTerms())
})

/** Creates a PENDING_REVIEW request. The machine stays available to everyone else. */
router.post('/', submitLimiter, async (req, res) => {
  const { termsVersion, fleetItemId, ...input } = quoteRequestSchema.parse(req.body ?? {})
  if (termsVersion !== CURRENT_TERMS_VERSION) {
    throw conflict('We have updated our terms since you opened this page. Please reload, read them again and resend your request.', 'TERMS_OUTDATED')
  }
  const booking = await prisma.$transaction(async (tx) => {
    const item = await tx.fleetItem.findUnique({
      where: { id: fleetItemId },
      include: { bookings: { where: { status: { in: LOCKING_STATUSES } }, select: { id: true }, take: 1 } },
    })
    if (!item || item.isBlacklisted || item.monthlyRateKes <= 0 || item.bookings.length) {
      throw conflict('Someone has just reserved that machine. Please choose another, or call us and we will help you find one.', 'UNIT_UNAVAILABLE')
    }
    const created = await tx.booking.create({
      data: {
        ...input,
        referenceCode: await nextReferenceCode(tx),
        fleetItemId: item.id,
        monthlyRateSnapshot: item.monthlyRateKes,
        termsAccepted: true,
        termsAcceptedAt: new Date(),
        termsVersion,
      },
      include: { fleetItem: true },
    })
    await tx.auditLog.create({
      data: { bookingId: created.id, fleetItemId: item.id, action: 'REQUEST_RECEIVED', newStatus: 'PENDING_REVIEW', metadata: { termsVersion } },
    })
    return created
  })
  inBackground(notifyClient('PENDING_REVIEW', booking))
  inBackground(notifyStaff('NEW_REQUEST', booking))
  res.status(201).json({ referenceCode: booking.referenceCode, status: booking.status, trackingKey: trackingKey(booking.referenceCode) })
})

const normalizeReference = (value: string) => value.trim().toUpperCase()

/**
 * Public tracking. With the private key (header `x-tracking-key`) it returns the full quote; without it,
 * only the status and machine, because reference codes are sequential and easy to guess.
 */
router.get('/:referenceCode', lookupLimiter, async (req, res) => {
  const referenceCode = normalizeReference(String(req.params.referenceCode))
  const b = await prisma.booking.findUnique({ where: { referenceCode }, include: { fleetItem: true, payments: { orderBy: { createdAt: 'asc' } } } })
  if (!b) throw notFound('Booking')
  const basic = {
    referenceCode: b.referenceCode,
    status: b.status,
    createdAt: b.createdAt,
    machine: { name: b.fleetItem.name, category: b.fleetItem.category },
  }
  res.set('Cache-Control', 'no-store')
  if (!isValidTrackingKey(referenceCode, req.get('x-tracking-key'))) {
    res.json({ access: 'limited', ...basic })
    return
  }
  const quoted = b.totalQuoteAmount !== null
  const payable = quoted && (b.status === 'QUOTED' || LOCKING_STATUSES.includes(b.status))
  res.json({
    access: 'full',
    ...basic,
    machine: { ...basic.machine, registrationOrAssetCode: b.fleetItem.registrationOrAssetCode, meterUnit: b.fleetItem.meterUnit },
    clientName: b.clientName,
    companyName: b.companyName,
    siteLocation: b.siteLocation,
    durationMonths: b.durationMonths,
    startDate: b.startDate,
    activatedAt: b.activatedAt,
    endDate: b.endDate,
    holdExpiresAt: b.status === 'APPROVED' ? b.holdExpiresAt : null,
    closureReason: b.closureReason,
    startMeterReading: b.startMeterReading,
    endMeterReading: b.endMeterReading,
    monthlyRate: b.monthlyRateSnapshot,
    quote: quoted
      ? { rental: b.monthlyRateSnapshot * b.durationMonths, mobilizationFee: b.mobilizationFee ?? 0, vatAmount: b.vatAmount, total: b.totalQuoteAmount, upfrontDue: upfrontDue(b) }
      : null,
    amountPaid: b.amountPaid ?? 0,
    payments: b.payments.map((p) => ({ reference: p.mpesaOrBankRef, amountKes: p.amountKes, date: p.createdAt })),
    paymentInstructions: payable ? paymentInstructions(b.referenceCode) : null,
    terms: termsByVersion(b.termsVersion),
    termsAcceptedAt: b.termsAcceptedAt,
  })
})

/** Exchanges a reference plus the phone or email on the booking for the private key. */
router.post('/:referenceCode/verify', lookupLimiter, async (req, res) => {
  const referenceCode = normalizeReference(String(req.params.referenceCode))
  const contact = String(req.body?.contact ?? '').trim()
  const b = await prisma.booking.findUnique({ where: { referenceCode }, select: { clientEmail: true, clientPhone: true } })
  const phone = normalizeKenyanPhone(contact)
  const matches = b && ((phone !== null && phone === b.clientPhone) || contact.toLowerCase() === b.clientEmail.toLowerCase())
  if (!matches) throw new HttpError(404, 'That phone number or email does not match this booking.', 'CONTACT_MISMATCH')
  res.json({ trackingKey: trackingKey(referenceCode) })
})

export default router
