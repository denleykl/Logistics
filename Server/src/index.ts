import 'dotenv/config'
import express, { NextFunction, Request, Response } from 'express'
import cors from 'cors'
import rateLimit from 'express-rate-limit'
import quoteRoutes from './routes/quote'
import bookingRoutes from './routes/bookings'
import driverRoutes from './routes/drivers'
import fleetRoutes from './routes/fleet'
import authRoutes from './routes/auth'
import paymentRoutes from './routes/payments'
import { scheduleLeaseExpiryAlerts } from './lib/lease-expiry'

const app = express()
const PORT = process.env.PORT ?? 4000

// The Client's Next.js server calls us and forwards the visitor's IP in X-Forwarded-For.
app.set('trust proxy', 1)

app.use(cors({ origin: process.env.CLIENT_ORIGIN ?? 'http://localhost:3000' }))
app.use(express.json({ limit: '50kb' }))

const limiterOptions = { standardHeaders: true, legacyHeaders: false } as const
const loginLimiter = rateLimit({ ...limiterOptions, windowMs: 15 * 60 * 1000, limit: 10, message: { error: 'Too many sign-in attempts. Try again in 15 minutes.' } })
const quoteLimiter = rateLimit({ ...limiterOptions, windowMs: 60 * 60 * 1000, limit: 20, message: { error: 'Too many requests. Please try again later.' } })

// Public
app.use('/api/quote', quoteLimiter, quoteRoutes)
app.use('/api/auth/login', loginLimiter)
app.use('/api/auth', authRoutes)

// Staff-only (each router applies requireAuth itself)
app.use('/api/bookings', bookingRoutes)
app.use('/api/drivers', driverRoutes)
app.use('/api/fleet', fleetRoutes)
app.use('/api/payments', paymentRoutes)

app.get('/health', (_req, res) => res.json({ ok: true }))

// Express 5 forwards errors from async handlers here.
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err?.code === 'P2002') return res.status(409).json({ error: 'That record already exists (duplicate value).' })
  if (err?.code === 'P2025') return res.status(404).json({ error: 'Record not found.' })
  console.error(err)
  res.status(500).json({ error: 'Internal server error' })
})

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`)
  scheduleLeaseExpiryAlerts()
})
