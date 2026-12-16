import { NextRequest, NextResponse } from 'next/server'
import { getSessionToken } from '@/lib/session-server'

const SERVER_URL = process.env.SERVER_URL ?? 'http://localhost:4000'
const ALLOWED_RESOURCES = ['bookings', 'drivers', 'fleet', 'payments']

/** Forwards staff requests to Express, adding the Authorization header from the cookie. */
async function forward(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params
  if (!ALLOWED_RESOURCES.includes(path[0])) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  if (path[0] === 'payments' && !['manual', 'credit-override'].includes(path[1] ?? '')) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  const token = await getSessionToken()
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const hasBody = !['GET', 'HEAD'].includes(req.method)
    const upstream = await fetch(`${SERVER_URL}/api/${path.join('/')}${req.nextUrl.search}`, {
      method: req.method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: hasBody ? await req.text() : undefined,
      cache: 'no-store',
    })
    return new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: { 'Content-Type': upstream.headers.get('content-type') ?? 'application/json' },
    })
  } catch {
    return NextResponse.json({ error: 'Cannot reach the server.' }, { status: 502 })
  }
}

export { forward as GET, forward as POST, forward as PATCH, forward as DELETE }
