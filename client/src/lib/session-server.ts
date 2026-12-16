import { cookies } from 'next/headers'
import { SESSION_COOKIE, verifyToken } from './session'

export async function getSessionToken() {
  return (await cookies()).get(SESSION_COOKIE)?.value
}

export async function getSession() {
  return verifyToken(await getSessionToken())
}
