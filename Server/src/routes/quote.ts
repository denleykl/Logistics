import { Router, type Request } from 'express'
import { rateLimit } from 'express-rate-limit'
import { acceptedAgreement, liveAgreement } from '../lib/agreements'
import { netPaid, nextPayment, paidThrough } from '../lib/billing'
import { acceptQuote, declineQuote, isLate, loadBooking, LOCKING_ITEM_STATUSES, PAYABLE_STATUSES, withItems } from '../lib/booking-state-machine'
import { deliveryLabel, deliveryOf, quotedLabel } from '../lib/delivery'
import { badRequest, conflict, HttpError, notFound } from '../lib/errors'
import { messagesOf, postMessage, publicMessages } from '../lib/messages'
import { inBackground, notifyClient, notifyPosted, notifyStaff } from '../lib/notifications'
import { isKenyan, normalizeAnyPhone } from '../lib/phone'
import { paymentInstructions } from '../lib/payment-instructions'
import { adjustments, calculateQuote, lineHire, liveItems, upfrontDue } from '../lib/pricing'
import { prisma } from '../lib/prisma'
import { currentRevision, isAccepted, publicRevisions } from '../lib/quote-revisions'
import { nextReferenceCode } from '../lib/reference'
import { isValidTrackingKey, trackingKey } from '../lib/tracking'
import { acceptSchema, declineSchema, messageSchema, quoteRequestSchema } from '../lib/validation'
import { rules, showcase } from '../settings'

const router = Router()

const limiter = (limit: number, minutes: number, error: string, skipFailedRequests = false) =>
  rateLimit({ skipFailedRequests, windowMs: minutes * 60_000, limit, standardHeaders: 'draft-7', legacyHeaders: false, message: { error, code: 'RATE_LIMITED' } })
// Only accepted requests count, so fixing typos in the form never locks anyone out.
// The catalog itself has no limit.
const submitLimiter = limiter(10, 60, 'Too many requests from this connection. Try again in an hour, or call us.', true)
const decisionLimiter = limiter(20, 15, 'Too many tries. Wait a few minutes, or call us.')
const messageLimiter = limiter(15, 15, 'You have sent many messages in a short time. Please wait a few minutes, or call us.')
const lookupLimiter = limiter(60, 15, 'Too many lookups. Try again in a few minutes.')

/** What content/showcase.ts adds to a machine: its own photo, two lines that replace the same ones from /staff, and two that are only there. */
function withShowcase<T extends { registrationOrAssetCode: string; imageUrl: string | null; specs: unknown }>(item: T) {
  const extra = showcase.machines[item.registrationOrAssetCode]
  const specs = Object.entries(item.specs as Record<string, string>)
  for (const [label, value] of [['Year', extra?.year?.toString()], ['Operating weight', extra?.operatingWeight]] as const) {
    if (!value) continue
    const line = specs.find(([known]) => known.toLowerCase() === label.toLowerCase())
    if (line) line[1] = value
    else specs.push([label, value])
  }
  return { ...item, specs: Object.fromEntries(specs), imageUrl: extra?.photo || item.imageUrl, attachments: extra?.attachments || null, specSheet: extra?.specSheet || null }
}

/** Public catalog. Blacklisted units are never returned, not even as unavailable. */
router.get('/fleet', async (_req, res) => {
  const items = await prisma.fleetItem.findMany({
    where: { isBlacklisted: false, monthlyRateKes: { gt: 0 } },
    select: {
      id: true, name: true, category: true, registrationOrAssetCode: true, specs: true,
      monthlyRateKes: true, dailyRateKes: true, estimatedMobilizationKes: true, imageUrl: true,
      bookingItems: { where: { itemStatus: { in: LOCKING_ITEM_STATUSES } }, select: { id: true }, take: 1 },
    },
    orderBy: [{ category: 'asc' }, { monthlyRateKes: 'asc' }],
  })
  res.set('Cache-Control', 'no-store').json(items.map(({ bookingItems, ...item }) => ({ ...withShowcase(item), deliveryLabel: deliveryLabel(rules.deliveryBasis, item.category), availability: bookingItems.length ? 'LEASED' : 'AVAILABLE' })))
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
      select: { id: true, name: true, registrationOrAssetCode: true, monthlyRateKes: true, dailyRateKes: true },
    })
    const units = new Map(found.map((u) => [u.id, u]))
    const gone = items.flatMap((i, index) => (units.has(i.fleetItemId) ? [] : [index]))
    if (gone.length) {
      const names = (await tx.fleetItem.findMany({ where: { id: { in: gone.map((index) => items[index].fleetItemId) } }, select: { name: true, registrationOrAssetCode: true } })).map((u) => `${u.name} (${u.registrationOrAssetCode})`)
      const taken = names.length ? `the ${names.join(' and the ')}` : 'that machine'
      throw conflict(
        items.length === 1
          ? `Someone has just reserved ${taken}. Please choose another. What you typed here is kept. Or call us and we will help you find one.`
          : `Someone has just reserved ${taken}. Take ${gone.length === 1 ? 'it' : 'them'} off your list to send the rest, or call us and we will help you find another.`,
        'UNIT_UNAVAILABLE',
        Object.fromEntries(gone.map((index) => [`items.${index}.fleetItemId`, 'Just reserved by someone else.'])),
      )
    }
    const monthlyOnly = items.flatMap((i, index) => (i.leaseUnit === 'DAYS' && units.get(i.fleetItemId)!.dailyRateKes === null ? [index] : []))
    if (monthlyOnly.length) {
      const names = monthlyOnly.map((index) => {
        const u = units.get(items[index].fleetItemId)!
        return `${u.name} (${u.registrationOrAssetCode})`
      })
      throw badRequest(
        `${names.join(' and ')} ${monthlyOnly.length === 1 ? 'is' : 'are'} available for monthly hire only.`,
        'DAILY_RATE_UNAVAILABLE',
        Object.fromEntries(monthlyOnly.map((index) => [`items.${index}.leaseUnit`, 'Daily hire is not available for this machine.'])),
      )
    }
    const { id } = await tx.booking.create({
      data: {
        ...client,
        referenceCode: await nextReferenceCode(tx),
        termsAccepted: true,
        termsAcceptedAt: new Date(),
        termsVersion,
        items: {
          createMany: {
            data: items.map((i, position) => {
              const unit = units.get(i.fleetItemId)!
              return {
                fleetItemId: i.fleetItemId,
                position,
                leaseUnit: i.leaseUnit,
                startDate: i.startDate,
                duration: i.duration,
                durationMonths: i.leaseUnit === 'MONTHS' ? i.duration : 0,
                monthlyRateSnapshot: unit.monthlyRateKes,
                dailyRateSnapshot: i.leaseUnit === 'DAYS' ? unit.dailyRateKes : null,
              }
            }),
          },
        },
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
  const { rental, mobilization, monthlyCapApplied } = calculateQuote(items, b.vatRate)
  const delivery = deliveryOf(b)
  const payable = b.status === 'QUOTED' || (PAYABLE_STATUSES.includes(b.status) && (b.status !== 'COMPLETED' || (b.totalQuoteAmount ?? 0) > netPaid(b)))
  res.json({
    access: 'full',
    ...basic,
    machines: items.map((i) => {
      const hire = lineHire(i)
      return {
        id: i.id,
        name: i.fleetItem.name,
        category: i.fleetItem.category,
        registrationOrAssetCode: i.fleetItem.registrationOrAssetCode,
        meterUnit: i.fleetItem.meterUnit,
        itemStatus: i.itemStatus,
        leaseUnit: i.leaseUnit,
        startDate: i.startDate,
        duration: i.duration,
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
        dailyRate: i.dailyRateSnapshot,
        hireSubtotal: hire.hireSubtotal,
        monthlyCapApplied: hire.monthlyCapApplied,
        mobilizationFee: i.mobilizationFee,
        deliveryLabel: quotedLabel(i),
        startMeterReading: i.startMeterReading,
        endMeterReading: i.endMeterReading,
      }
    }),
    clientName: b.clientName,
    companyName: b.companyName,
    siteLocation: b.siteLocation,
    quotedAt: b.quotedAt,
    holdExpiresAt: b.status === 'APPROVED' ? b.holdExpiresAt : null,
    closureReason: b.closureReason,
    declinedByClient: b.declinedByClientAt !== null,
    revisions: publicRevisions(b),
    messages: publicMessages(await messagesOf(b.id)),
    /** Machines were swapped or removed after the newest quote. A new one is on its way. */
    quoteOutdated: b.quoteOutdatedAt !== null,
    accepted: isAccepted(b),
    /** The PIN itself is never sent back. */
    hasKraPin: b.kraPin !== null,
    smsUpdates: b.clientPhone !== null && isKenyan(b.clientPhone),
    quote: b.totalQuoteAmount === null ? null : { rental, mobilization, ...adjustments(items), vatRate: b.vatRate, vatAmount: b.vatAmount, total: b.totalQuoteAmount, upfrontDue: upfrontDue(b), monthlyCapApplied },
    amountPaid: netPaid(b),
    nextPayment: b.status === 'ACTIVE' || b.status === 'OVERDUE' ? nextPayment(b, now) : null,
    payments: b.payments.map((p) => ({ reference: p.mpesaOrBankRef, amountKes: p.amountKes, date: p.paidAt })),
    paymentInstructions: payable ? paymentInstructions(b.referenceCode) : null,
    delivery,
    termsVersion: b.termsVersion,
    /** Null when the version is unknown. The page then says so, and never shows another one. */
    terms: await acceptedAgreement(b.termsVersion),
    termsAcceptedAt: b.termsAcceptedAt,
  })
})

/** The booking behind a private link. Without the right key nobody learns whether the booking exists. */
async function ownBooking(req: Request) {
  const referenceCode = normalizeReference(String(req.params.referenceCode))
  const b = isValidTrackingKey(referenceCode, req.get('x-tracking-key')) ? await prisma.booking.findUnique({ where: { referenceCode }, select: { id: true } }) : null
  if (!b) throw new HttpError(403, 'Open this booking from the link in our email or SMS to reply to us.', 'PRIVATE_LINK_NEEDED')
  return b.id
}

router.post('/:referenceCode/accept', decisionLimiter, async (req, res) => {
  const id = await ownBooking(req)
  const booking = await acceptQuote(id, { ...acceptSchema.parse(req.body ?? {}), via: 'ONLINE', staffUserId: null })
  inBackground(notifyClient('QUOTE_ACCEPTED', booking))
  inBackground(notifyStaff('QUOTE_ACCEPTED', booking))
  res.json({ accepted: true, revision: currentRevision(booking)!.number })
})

router.post('/:referenceCode/decline', decisionLimiter, async (req, res) => {
  const id = await ownBooking(req)
  const booking = await declineQuote(id, declineSchema.parse(req.body ?? {}).reason)
  inBackground(notifyClient('QUOTE_DECLINED', booking))
  inBackground(notifyStaff('QUOTE_DECLINED', booking))
  res.json({ status: booking.status })
})

router.post('/:referenceCode/messages', messageLimiter, async (req, res) => {
  const id = await ownBooking(req)
  const { body } = messageSchema.parse(req.body ?? {})
  await postMessage(id, body, null)
  inBackground(prisma.booking.findUniqueOrThrow({ where: { id }, include: withItems }).then((b) => notifyPosted('STAFF', b, body)))
  res.status(201).json({ ok: true })
})

/** Exchanges a reference plus the phone or email on the booking for the private key. */
router.post('/:referenceCode/verify', lookupLimiter, async (req, res) => {
  const referenceCode = normalizeReference(String(req.params.referenceCode))
  const contact = String(req.body?.contact ?? '').trim()
  const b = await prisma.booking.findUnique({ where: { referenceCode }, select: { clientEmail: true, clientPhone: true } })
  const phone = normalizeAnyPhone(contact)
  const matches = b && ((phone !== null && phone === b.clientPhone) || contact.toLowerCase() === b.clientEmail.toLowerCase())
  if (!matches) throw new HttpError(404, 'That phone number or email does not match this booking.', 'CONTACT_MISMATCH')
  res.json({ trackingKey: trackingKey(referenceCode) })
})

export default router
