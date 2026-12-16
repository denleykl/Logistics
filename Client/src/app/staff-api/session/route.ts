import { NextResponse, type NextRequest } from 'next/server'
import { callApi, relay, unreachableResponse } from '@/lib/api-server'
import { SESSION_COOKIE, verifyToken } from '@/lib/session'

const cookieOptions = {
  httpOnly: true,
  sameSite: 'strict' as const,
  // Set COOKIE_SECURE=false only to run a production build over plain http on a private network.
  secure: process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== 'false',
  path: '/',
}

/** Signs in. The token goes into an HTTP-only cookie and is never readable by page scripts. */
export async function POST(req: NextRequest) {
  let upstream: Response
  try {
    upstream = await callApi('/api/auth/login', { method: 'POST', body: await req.text() })
  } catch (error) {
    return unreachableResponse(error)
  }
  // Wrong password (401), disabled account (403), rate limit (429) and database down (503) each keep
  // their own status and message.
  if (!upstream.ok) return relay(upstream)

  const { token } = (await upstream.json()) as { token: string }
  if (!(await verifyToken(token))) {
    const problem = process.env.JWT_SECRET ? 'JWT_SECRET in client/.env.local is different from Server/.env' : 'JWT_SECRET is missing from client/.env.local'
    console.error(`Sign-in succeeded but the session cannot be verified: ${problem}.`)
    return NextResponse.json(
      {
        code: 'SESSION_MISCONFIGURED',
        error: process.env.NODE_ENV === 'production' ? 'Sign-in is misconfigured. Contact your administrator.' : `Your password is correct, but ${problem}. Make them identical and restart the client.`,
      },
      { status: 500 },
    )
  }
  const res = NextResponse.json({ ok: true })
  res.cookies.set(SESSION_COOKIE, token, { ...cookieOptions, maxAge: 12 * 60 * 60 })
  return res
}

/** Signs out. */
export async function DELETE() {
  const res = NextResponse.json({ ok: true })
  res.cookies.set(SESSION_COOKIE, '', { ...cookieOptions, maxAge: 0 })
  return res
}
