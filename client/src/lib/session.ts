import { jwtVerify } from 'jose'

export const SESSION_COOKIE = 'staff_session'

export interface StaffSession {
  email: string
  role: string
}

/** Verifies the staff JWT (signed by the Express server with the same JWT_SECRET). */
export async function verifyToken(token: string | undefined): Promise<StaffSession | null> {
  const secret = process.env.JWT_SECRET
  if (!token || !secret) return null
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret))
    return { email: String(payload.email), role: String(payload.role) }
  } catch {
    return null
  }
}
