import jwt from 'jsonwebtoken'

const JWT_SECRET = process.env.JWT_SECRET
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET is not set. Add it to .env (and use the same value in the Client).')
}

export interface StaffTokenPayload {
  staffId: string
  email: string
  role: string
}

export function signStaffToken(payload: StaffTokenPayload): string {
  return jwt.sign(payload, JWT_SECRET!, { algorithm: 'HS256', expiresIn: '12h' })
}

export function verifyStaffToken(token: string): StaffTokenPayload {
  return jwt.verify(token, JWT_SECRET!, { algorithms: ['HS256'] }) as StaffTokenPayload
}
