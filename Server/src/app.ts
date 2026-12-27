import cors from 'cors'
import express from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import { config } from './config'
import { withItems } from './lib/booking-state-machine'
import { prisma } from './lib/prisma'
import { describeError, errorHandler } from './middleware/errors'
import authRoutes from './routes/auth'
import bookingRoutes from './routes/bookings'
import fleetRoutes from './routes/fleet'
import inquiryRoutes from './routes/inquiries'
import quoteRoutes from './routes/quote'
import reportRoutes from './routes/reports'
import staffRoutes from './routes/staff'
import termsRoutes from './routes/terms'
import { publicSite } from './settings'

const loginLimit = (limit: number, key?: 'email') =>
  rateLimit({
    windowMs: 15 * 60_000,
    limit,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => (key === 'email' ? `email:${String(req.body?.email ?? '').trim().toLowerCase()}` : ipKeyGenerator(req.ip ?? '')),
    message: { error: 'Too many failed sign-in attempts. Try again in 15 minutes.', code: 'RATE_LIMITED' },
  })

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  // The Next.js server is the only expected caller. It passes the visitor's address in X-Forwarded-For.
  app.set('trust proxy', 1)
  app.use(cors({ origin: config.clientOrigin }))
  app.use(express.json({ limit: '50kb' }))

  /** The process is up. */
  app.get('/health', (_req, res) => {
    res.json({ ok: true })
  })
  /** The database is reachable and has the columns this version needs. */
  app.get('/health/ready', async (_req, res) => {
    try {
      await prisma.booking.findFirst({ include: withItems })
      await prisma.fleetItem.findFirst()
      await prisma.bookingMessage.findFirst()
      res.json({ ok: true })
    } catch (error) {
      const { body } = describeError(error)
      res.status(503).json({ ok: false, ...body })
    }
  })

  /** The business details and limits the website shows. From content/, so it works without the database. */
  app.get('/api/site', (_req, res) => {
    res.set('Cache-Control', 'no-store').json(publicSite())
  })
  app.use('/api/quote', quoteRoutes)
  // Limited per address and per account, so rotating addresses does not help guess one password.
  app.use('/api/auth/login', loginLimit(30), loginLimit(10, 'email'))
  app.use('/api/auth', authRoutes)
  app.use('/api/bookings', bookingRoutes)
  app.use('/api/fleet', fleetRoutes)
  app.use('/api/inquiries', inquiryRoutes)
  app.use('/api/reports', reportRoutes)
  app.use('/api/staff', staffRoutes)
  app.use('/api/terms', termsRoutes)

  app.use((_req, res) => {
    res.status(404).json({ error: 'No such endpoint.', code: 'NOT_FOUND' })
  })
  app.use(errorHandler)
  return app
}
