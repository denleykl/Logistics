import { NextRequest, NextResponse } from 'next/server'
import { SESSION_COOKIE } from '@/lib/session'

const SERVER_URL = process.env.SERVER_URL ?? 'http://localhost:4000'

/** POST = sign in (stores the token in an httpOnly cookie). DELETE = sign out. */
export async function POST(req: NextRequest) {
  let upstream: Response
  try {
    const forwarded = req.headers.get('x-forwarded-for')
    upstream = await fetch(`${SERVER_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(forwarded ? { 'x-forwarded-for': forwarded } : {}) },
      body: await req.text(),
      cache: 'no-store',
    })
  } catch {
    return NextResponse.json({ error: 'Cannot reach the server.' }, { status: 502 })
  }

  const data = await upstream.json().catch(() => null)
  if (!upstream.ok || !data?.token) {
    return NextResponse.json({ error: data?.error ?? 'Sign in failed.' }, { status: upstream.status === 429 ? 429 : 401 })
  }

  const res = NextResponse.json({ ok: true })
  res.cookies.set(SESSION_COOKIE, data.token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 12,
  })
  return res
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true })
  res.cookies.set(SESSION_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 })
  return res
}
