import { NextResponse, type NextRequest } from 'next/server'
import { callApi, relay, unreachableResponse } from '@/lib/api-server'
import { SESSION_COOKIE } from '@/lib/session'

const RESOURCES = ['bookings', 'fleet', 'inquiries', 'terms', 'reports', 'staff']
const SAFE_SEGMENT = /^[A-Za-z0-9_-]+(?:\.csv)?$/

/** Forwards staff requests to the API, swapping the cookie for a Bearer token. */
async function forward(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params
  // Segments arrive URL-decoded. Without this check, "bookings/..%2Fauth" would reach other endpoints.
  if (!RESOURCES.includes(path[0]) || !path.every((segment) => SAFE_SEGMENT.test(segment))) {
    return NextResponse.json({ error: 'Not found.', code: 'NOT_FOUND' }, { status: 404 })
  }
  const token = req.cookies.get(SESSION_COOKIE)?.value
  if (!token) return NextResponse.json({ error: 'Sign in to continue.', code: 'UNAUTHENTICATED' }, { status: 401 })
  try {
    return await relay(
      await callApi(`/api/${path.join('/')}${req.nextUrl.search}`, {
        method: req.method,
        headers: { Authorization: `Bearer ${token}` },
        body: req.method === 'GET' ? undefined : await req.text(),
      }),
    )
  } catch (error) {
    return unreachableResponse(error)
  }
}

export { forward as GET, forward as PATCH, forward as POST }
