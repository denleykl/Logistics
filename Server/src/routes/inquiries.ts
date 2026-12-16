import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { inBackground, notifyInquiry } from '../lib/notifications'
import { prisma } from '../lib/prisma'
import { inquirySchema, listInquiriesSchema, updateInquirySchema } from '../lib/validation'
import { requireAuth, staffOf } from '../middleware/requireAuth'

const router = Router()

const submitLimiter = rateLimit({
  windowMs: 60 * 60_000,
  limit: 5,
  skipFailedRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'We already have your messages and will call you back. If it is urgent, please phone us.', code: 'RATE_LIMITED' },
})

/** Public. A callback request from the homepage. */
router.post('/', submitLimiter, async (req, res) => {
  const { website, ...input } = inquirySchema.parse(req.body ?? {})
  if (!website) {
    const inquiry = await prisma.inquiry.create({ data: input })
    inBackground(notifyInquiry(inquiry))
  }
  res.status(201).json({ ok: true })
})

router.use(requireAuth)

/** GET /api/inquiries?view=open|handled. Open ones come oldest first, because they have waited longest. */
router.get('/', async (req, res) => {
  const { view } = listInquiriesSchema.parse(req.query)
  const [items, open] = await Promise.all([
    prisma.inquiry.findMany({
      where: { handledAt: view === 'open' ? null : { not: null } },
      include: { handledBy: { select: { name: true } } },
      orderBy: view === 'open' ? { createdAt: 'asc' } : { handledAt: 'desc' },
      take: 100,
    }),
    prisma.inquiry.count({ where: { handledAt: null } }),
  ])
  res.json({ items, open })
})

router.patch('/:id', async (req, res) => {
  const { handled } = updateInquirySchema.parse(req.body ?? {})
  const inquiry = await prisma.inquiry.update({
    where: { id: String(req.params.id) },
    data: handled ? { handledAt: new Date(), handledById: staffOf(res).id } : { handledAt: null, handledById: null },
  })
  res.json(inquiry)
})

export default router
