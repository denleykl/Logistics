import { createHmac, timingSafeEqual } from 'node:crypto'
import type { StaffRole } from '@prisma/client'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { config } from '../config'

export const BCRYPT_COST = 12
export const PASSWORD_MIN_LENGTH = 10

export const hashStaffPassword = (password: string) => bcrypt.hash(password, BCRYPT_COST)
export const verifyStaffPassword = (password: string, hash: string) => bcrypt.compare(password, hash)

/**
 * One-way keyed digest of `passwordHash` stored in the JWT so resetting a password
 * revokes all prior tokens immediately without needing a database migration.
 * Role/name changes leave `passwordHash` intact so existing tokens keep working
 * and reflect the live database role on the very next request.
 */
export const passwordFingerprint = (passwordHash: string) =>
  createHmac('sha256', config.jwtSecret).update(passwordHash).digest('hex').slice(0, 24)

export function matchesPasswordFingerprint(tokenFp: string | undefined, passwordHash: string): boolean {
  if (typeof tokenFp !== 'string') return false
  const actual = Buffer.from(tokenFp)
  const expected = Buffer.from(passwordFingerprint(passwordHash))
  return actual.byteLength === expected.byteLength && timingSafeEqual(actual, expected)
}

export interface StaffTokenPayload {
  staffId: string
  email: string
  name: string
  role: StaffRole
  pwdFp: string
}

/** The Next.js app verifies this token with the same secret, so both apps must share JWT_SECRET. */
export function signStaffToken(payload: StaffTokenPayload): string {
  return jwt.sign(payload, config.jwtSecret, { algorithm: 'HS256', expiresIn: '12h' })
}

export function verifyStaffToken(token: string): StaffTokenPayload {
  return jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as StaffTokenPayload
}
