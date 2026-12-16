import { Request, Response, NextFunction } from 'express'
import { verifyStaffToken, StaffTokenPayload } from '../lib/auth'

export interface AuthedRequest extends Request {
  staff?: StaffTokenPayload
}

/**
 * Protects staff-only routes (bookings, drivers, fleet, payments).
 * Expects: Authorization: Bearer <token>
 */
export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization
  const token = header?.startsWith('Bearer ') ? header.slice(7) : null

  if (!token) {
    return res.status(401).json({ error: 'Missing or invalid Authorization header' })
  }

  try {
    req.staff = verifyStaffToken(token)
    next()
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' })
  }
}
