import type { StaffRole } from '@prisma/client'
import type { NextFunction, Request, Response } from 'express'
import { matchesPasswordFingerprint, verifyStaffToken, type StaffTokenPayload } from '../lib/auth'
import { HttpError } from '../lib/errors'
import { prisma } from '../lib/prisma'

export interface StaffContext {
  id: string
  role: StaffRole
}

/**
 * Expects `Authorization: Bearer <token>`. The account is re-read on every request, so deactivating
 * someone, changing their role, or resetting their password takes effect immediately rather than
 * when their token expires.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1]
  if (!token) throw new HttpError(401, 'Sign in to continue.', 'UNAUTHENTICATED')
  let payload: StaffTokenPayload
  try {
    payload = verifyStaffToken(token)
  } catch {
    throw new HttpError(401, 'Your session has expired. Sign in again.', 'UNAUTHENTICATED')
  }
  const staff = await prisma.staffUser.findUnique({
    where: { id: payload.staffId },
    select: { id: true, role: true, isActive: true, passwordHash: true },
  })
  if (!staff) throw new HttpError(401, 'This account is no longer active.', 'UNAUTHENTICATED')
  if (!staff.isActive) throw new HttpError(401, 'This account is no longer active.', 'ACCOUNT_DISABLED')
  if (!matchesPasswordFingerprint(payload.pwdFp, staff.passwordHash)) {
    throw new HttpError(401, 'Your session has expired. Sign in again.', 'SESSION_REVOKED')
  }
  res.locals.staff = { id: staff.id, role: staff.role } satisfies StaffContext
  next()
}

export const staffOf = (res: Response) => res.locals.staff as StaffContext

export const requireRole =
  (...roles: StaffRole[]) =>
  (_req: Request, res: Response, next: NextFunction) => {
    if (!roles.includes(staffOf(res).role)) throw new HttpError(403, `This needs a ${roles.join(' or ').toLowerCase()} account.`, 'FORBIDDEN')
    next()
  }
