import { Router } from 'express'
import { timingSafeEqual } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { prisma } from '../lib/prisma'
import { requireAuth, type AuthedRequest } from '../middleware/requireAuth'
import { notifyEmail } from '../lib/notifications'
import { escapeHtml } from '../lib/html'

const router = Router()
const paymentProviders = ['MPESA', 'BANK_TRANSFER', 'CHEQUE', 'MANUAL'] as const

async function recordPayment(input: {
  referenceCode: string
  transactionCode: string
  amount: number
  provider: (typeof paymentProviders)[number]
  rawPayload?: unknown
  staffUserId?: string
}) {
  return prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({ where: { referenceCode: input.referenceCode } })
    if (!booking) return { error: 'Booking reference not found.', status: 404 as const }
    await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${booking.id} FOR UPDATE`
    const lockedBooking = await tx.booking.findUnique({ where: { id: booking.id } })
    if (!lockedBooking) return { error: 'Booking reference not found.', status: 404 as const }
    if (lockedBooking.status !== 'APPROVED' && lockedBooking.status !== 'PAID') return { error: 'Payment can only be recorded for an approved booking.', status: 409 as const }
    const payment = await tx.paymentTransaction.create({
      data: {
        bookingId: lockedBooking.id,
        provider: input.provider,
        transactionCode: input.transactionCode,
        amount: input.amount,
        rawPayload: input.rawPayload === undefined ? undefined : (input.rawPayload as Prisma.InputJsonValue),
      },
    })
    const transactions = await tx.paymentTransaction.findMany({ where: { bookingId: lockedBooking.id }, select: { amount: true } })
    const received = transactions.reduce((sum, item) => sum + Number(item.amount), 0)
    const required = Number(lockedBooking.finalQuotedAmount ?? 0)
    const isPaid = required > 0 && received >= required
    const updated = await tx.booking.update({
      where: { id: lockedBooking.id },
      data: { paymentStatus: isPaid ? 'PAID' : 'PARTIAL', status: isPaid ? 'PAID' : lockedBooking.status },
    })
    if (isPaid && lockedBooking.status !== 'PAID') {
      await tx.bookingStatusHistory.create({ data: { bookingId: lockedBooking.id, from: 'APPROVED', to: 'PAID' } })
    }
    await tx.activityLog.create({
      data: {
        bookingId: lockedBooking.id,
        staffUserId: input.staffUserId,
        action: 'PAYMENT_RECORDED',
        metadata: { provider: input.provider, transactionCode: input.transactionCode, amount: input.amount, received, required, isPaid },
      },
    })
    return { booking: updated, payment, isPaid }
  })
}

router.post('/mpesa/callback', async (req, res) => {
  const expectedToken = process.env.MPESA_WEBHOOK_TOKEN
  const providedToken = req.header('x-webhook-token') ?? ''
  const validToken = Boolean(expectedToken) && Buffer.byteLength(providedToken) === Buffer.byteLength(expectedToken ?? '') &&
    timingSafeEqual(Buffer.from(providedToken), Buffer.from(expectedToken ?? ''))
  if (!validToken) return res.status(401).json({ error: 'Unauthorized webhook.' })

  const payload = req.body ?? {}
  const callback = payload?.Body?.stkCallback
  const metadataItems: Array<{ Name: string; Value: unknown }> = callback?.CallbackMetadata?.Item ?? []
  const metadata = Object.fromEntries(metadataItems.map((item) => [item.Name, item.Value]))
  const result = payload?.Result ?? payload
  const transactionCode = String(metadata.MpesaReceiptNumber ?? result.TransID ?? '').trim()
  const referenceCode = String(metadata.BillRefNumber ?? metadata.AccountReference ?? result.BillRefNumber ?? '').trim()
  const amount = Number(metadata.Amount ?? result.TransAmount)
  const resultCode = callback?.ResultCode ?? result.ResultCode

  if (resultCode !== undefined && Number(resultCode) !== 0) return res.json({ ok: true, ignored: true })
  if (!transactionCode || !referenceCode || !Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Callback is missing a receipt code, booking reference, or valid amount.' })
  }

  try {
    const outcome = await recordPayment({ referenceCode, transactionCode, amount, provider: 'MPESA', rawPayload: payload })
    if ('error' in outcome) {
      if (outcome.status === 404) return res.json({ ok: true, ignored: true })
      return res.status(outcome.status ?? 500).json({ error: outcome.error })
    }
    if (outcome.isPaid) {
      await notifyEmail(outcome.booking.id, 'PAYMENT_VERIFIED', process.env.STAFF_NOTIFICATION_EMAIL ?? 'dispatch@yourdomain.com', `Payment verified — ${referenceCode}`, `<p>Booking ${referenceCode} has received sufficient payment and is ready to start work.</p>`)
    }
    res.json({ ok: true, paymentStatus: outcome.booking.paymentStatus })
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') return res.json({ ok: true, duplicate: true })
    throw error
  }
})

router.use(requireAuth)

router.post('/manual', async (req: AuthedRequest, res) => {
  const { referenceCode, transactionCode } = req.body ?? {}
  const amount = Number(req.body?.amount)
  const provider = req.body?.provider
  if (typeof referenceCode !== 'string' || typeof transactionCode !== 'string' || !transactionCode.trim()) {
    return res.status(400).json({ error: 'Booking reference and transaction code are required.' })
  }
  if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Payment amount must be positive.' })
  if (!paymentProviders.includes(provider)) return res.status(400).json({ error: `Provider must be one of: ${paymentProviders.join(', ')}` })
  if (!['admin', 'finance'].includes(req.staff?.role ?? '')) return res.status(403).json({ error: 'Finance or admin role required.' })

  try {
    const outcome = await recordPayment({ referenceCode, transactionCode: transactionCode.trim(), amount, provider, rawPayload: req.body, staffUserId: req.staff?.staffId })
    if ('error' in outcome) return res.status(outcome.status ?? 500).json({ error: outcome.error })
    if (outcome.isPaid) {
      await notifyEmail(outcome.booking.id, 'PAYMENT_VERIFIED', process.env.STAFF_NOTIFICATION_EMAIL ?? 'dispatch@yourdomain.com', `Payment verified — ${referenceCode}`, `<p>Booking ${referenceCode} has received sufficient payment and is ready to start work.</p>`)
    }
    res.json({ booking: outcome.booking, payment: outcome.payment, paymentStatus: outcome.booking.paymentStatus })
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') return res.status(409).json({ error: 'That transaction code has already been recorded.' })
    throw error
  }
})

router.post('/credit-override', async (req: AuthedRequest, res) => {
  if (req.staff?.role !== 'admin') return res.status(403).json({ error: 'Admin role required.' })
  const referenceCode = req.body?.referenceCode
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : ''
  if (typeof referenceCode !== 'string' || !reason) return res.status(400).json({ error: 'Booking reference and override reason are required.' })
  const outcome = await prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({ where: { referenceCode } })
    if (!booking) return { error: 'Booking reference not found.', status: 404 as const }
    if (booking.status !== 'APPROVED') return { error: 'Only approved bookings can receive a credit override.', status: 409 as const }
    const updated = await tx.booking.update({ where: { id: booking.id }, data: { status: 'PAID', paymentStatus: 'PAID' } })
    await tx.bookingStatusHistory.create({ data: { bookingId: booking.id, from: 'APPROVED', to: 'PAID' } })
    await tx.activityLog.create({ data: { bookingId: booking.id, staffUserId: req.staff?.staffId, action: 'CREDIT_TERMS_OVERRIDE', metadata: { reason } } })
    return { booking: updated }
  })
  if ('error' in outcome) return res.status(outcome.status ?? 500).json({ error: outcome.error })
  await notifyEmail(outcome.booking.id, 'PAYMENT_VERIFIED', process.env.STAFF_NOTIFICATION_EMAIL ?? 'dispatch@yourdomain.com', `Credit terms approved — ${referenceCode}`, `<p>Booking ${referenceCode} is marked paid by admin credit override and is ready to start work.</p><p>Reason: ${escapeHtml(reason)}</p>`)
  res.json(outcome.booking)
})

export default router
