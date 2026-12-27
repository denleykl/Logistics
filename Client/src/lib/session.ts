import { jwtVerify } from 'jose'
import type { StaffRole } from './types'

export const SESSION_COOKIE = 'staff_session'

export interface StaffSession {
  id: string
  name: string
  email: string
  role: StaffRole
}

/** Verifies a token issued by the API. Needs the same JWT_SECRET as Server/.env. */
export async function verifyToken(token: string | undefined): Promise<StaffSession | null> {
  const secret = process.env.JWT_SECRET
  if (!token || !secret) return null
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), { algorithms: ['HS256'] })
    return {
      id: String(payload.staffId ?? ''),
      name: String(payload.name ?? payload.email),
      email: String(payload.email),
      role: payload.role as StaffRole,
    }
  } catch {
    return null
  }
}
