import type { StaffRole } from '@prisma/client'
import jwt from 'jsonwebtoken'
import { config } from '../config'

export interface StaffTokenPayload {
  staffId: string
  email: string
  name: string
  role: StaffRole
}

/** The Next.js app verifies this token with the same secret, so both apps must share JWT_SECRET. */
export function signStaffToken(payload: StaffTokenPayload): string {
  return jwt.sign(payload, config.jwtSecret, { algorithm: 'HS256', expiresIn: '12h' })
}

export function verifyStaffToken(token: string): StaffTokenPayload {
  return jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as StaffTokenPayload
}
