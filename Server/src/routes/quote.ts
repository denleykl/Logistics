import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { acceptedAgreement, liveAgreement } from '../lib/agreements'
import { nextPayment, paidThrough } from '../lib/billing'
import { isLate, loadBooking, LOCKING_ITEM_STATUSES, PAYABLE_STATUSES, withItems } from '../lib/booking-state-machine'
import { deliveryOf } from '../lib/delivery'
import { conflict, HttpError, notFound } from '../lib/errors'
import { inBackground, notifyClient, notifyStaff } from '../lib/notifications'
import { normalizeKenyanPhone } from '../lib/phone'
import { paymentInstructions } from '../lib/payment-instructions'
import { adjustments, calculateQuote, liveItems, upfrontDue } from '../lib/pricing'
import { prisma } from '../lib/prisma'
import { nextReferenceCode } from '../lib/reference'
import { isValidTrackingKey, trackingKey } from '../lib/tracking'
import { quoteRequestSchema } from '../lib/validation'
import { rules } from '../settings'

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
      bookingItems: { where: { itemStatus: { in: LOCKING_ITEM_STATUSES } }, select: { id: true }, take: 1 },
    },
    orderBy: [{ category: 'asc' }, { monthlyRateKes: 'asc' }],
  })
  const delivery = deliveryOf(rules)
  res.set('Cache-Control', 'no-store').json(items.map(({ bookingItems, ...item }) => ({ ...item, deliveryLabel: delivery.label(item.category), availability: bookingItems.length ? 'LEASED' : 'AVAILABLE' })))
})

router.get('/terms', async (_req, res) => {
  res.json(await liveAgreement())
})

/** Creates one PENDING_REVIEW request for one or several machines. They stay available to everyone else. */
router.post('/', submitLimiter, async (req, res) => {
  const { termsVersion, items, ...client } = quoteRequestSchema.parse(req.body ?? {})
  if (termsVersion !== (await liveAgreement()).version) {
    throw conflict('We have updated our terms since you opened this page. Please reload, read them again and resend your request.', 'TERMS_OUTDATED')
  }
  const booking = await prisma.$transaction(async (tx) => {
    const found = await tx.fleetItem.findMany({
      where: { id: { in: items.map((i) => i.fleetItemId) }, isBlacklisted: false, monthlyRateKes: { gt: 0 }, bookingItems: { none: { itemStatus: { in: LOCKING_ITEM_STATUSES } } } },
      select: { id: true, name: true, registrationOrAssetCode: true, monthlyRateKes: true },
    })
    const units = new Map(found.map((u) => [u.id, u]))
    const gone = items.flatMap((i, index) => (units.has(i.fleetItemId) ? [] : [index]))
    if (gone.length) {
      throw conflict(
        items.length === 1
          ? 'Someone has just reserved that machine. Please choose another, or call us and we will help you find one.'
          : `Someone has just reserved ${gone.length === 1 ? 'one of your machines' : `${gone.length} of your machines`}. Take ${gone.length === 1 ? 'it' : 'them'} off your list to send the rest, or call us and we will help you find another.`,
        'UNIT_UNAVAILABLE',
        Object.fromEntries(gone.map((index) => [`items.${index}.fleetItemId`, 'Just reserved by someone else.'])),
      )
    }
    const { id } = await tx.booking.create({
      data: {
        ...client,
        referenceCode: await nextReferenceCode(tx),
        termsAccepted: true,
        termsAcceptedAt: new Date(),
        termsVersion,
        items: { createMany: { data: items.map((i, position) => ({ ...i, position, monthlyRateSnapshot: units.get(i.fleetItemId)!.monthlyRateKes })) } },
      },
    })
    await tx.auditLog.create({
      data: { bookingId: id, action: 'REQUEST_RECEIVED', newStatus: 'PENDING_REVIEW', metadata: { termsVersion, units: found.map((u) => `${u.name} (${u.registrationOrAssetCode})`) } },
    })
    return (await loadBooking(tx, id))!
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
  const b = await prisma.booking.findUnique({ where: { referenceCode }, include: { ...withItems, payments: { orderBy: { createdAt: 'asc' } } } })
  if (!b) throw notFound('Booking')
  const items = liveItems(b)
  const basic = { referenceCode: b.referenceCode, status: b.status, createdAt: b.createdAt }
  res.set('Cache-Control', 'no-store')
  if (!isValidTrackingKey(referenceCode, req.get('x-tracking-key'))) {
    res.json({ access: 'limited', ...basic, machines: items.map(({ fleetItem: { name, category } }) => ({ name, category })) })
    return
  }
  const now = new Date()
  const { rental, mobilization } = calculateQuote(items, b.vatRate)
  const delivery = deliveryOf(b)
  const payable = b.status === 'QUOTED' || (PAYABLE_STATUSES.includes(b.status) && b.status !== 'COMPLETED')
  res.json({
    access: 'full',
    ...basic,
    machines: items.map((i) => ({
      id: i.id,
      name: i.fleetItem.name,
      category: i.fleetItem.category,
      registrationOrAssetCode: i.fleetItem.registrationOrAssetCode,
      meterUnit: i.fleetItem.meterUnit,
      itemStatus: i.itemStatus,
      startDate: i.startDate,
      durationMonths: i.durationMonths,
      activatedAt: i.activatedAt,
      endDate: i.endDate,
      overdue: isLate(i, now),
      returnedAt: i.returnedAt,
      paidThroughDate: i.itemStatus === 'ON_SITE' ? i.paidThroughDate : null,
      paidMonths: paidThrough(b, i).months,
      // Staff notes stay with staff.
      breakdowns: i.breakdowns.map(({ id, category, reportedAt, resolvedAt, downtimeDays, daysAdded, creditKes, transportKes }) => ({ id, category, reportedAt, resolvedAt, downtimeDays, daysAdded, creditKes, transportKes })),
      earlierUnits: i.swaps.map((s) => ({ name: s.fleetItem.name, registrationOrAssetCode: s.fleetItem.registrationOrAssetCode, from: s.onSiteFrom, to: s.onSiteTo })),
      monthlyRate: i.monthlyRateSnapshot,
      mobilizationFee: i.mobilizationFee,
      deliveryLabel: delivery.label(i.fleetItem.category),
      startMeterReading: i.startMeterReading,
      endMeterReading: i.endMeterReading,
    })),
    clientName: b.clientName,
    companyName: b.companyName,
    siteLocation: b.siteLocation,
    quotedAt: b.quotedAt,
    holdExpiresAt: b.status === 'APPROVED' ? b.holdExpiresAt : null,
    closureReason: b.closureReason,
    quote: b.totalQuoteAmount === null ? null : { rental, mobilization, ...adjustments(items), vatRate: b.vatRate, vatAmount: b.vatAmount, total: b.totalQuoteAmount, upfrontDue: upfrontDue(b) },
    amountPaid: b.amountPaid ?? 0,
    nextPayment: b.status === 'ACTIVE' || b.status === 'OVERDUE' ? nextPayment(b, now) : null,
    payments: b.payments.map((p) => ({ reference: p.mpesaOrBankRef, amountKes: p.amountKes, date: p.createdAt })),
    paymentInstructions: payable ? paymentInstructions(b.referenceCode) : null,
    delivery: { term: delivery.term, note: delivery.note },
    termsVersion: b.termsVersion,
    /** Null when the version is unknown. The page then says so, and never shows another one. */
    terms: await acceptedAgreement(b.termsVersion),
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
