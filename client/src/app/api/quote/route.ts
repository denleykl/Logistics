import { NextRequest, NextResponse } from 'next/server'

const SERVER_URL = process.env.SERVER_URL ?? 'http://localhost:4000'

/** Public quote endpoint. The browser only ever sees this URL, never the Express server's. */
export async function POST(req: NextRequest) {
  try {
    const forwarded = req.headers.get('x-forwarded-for')
    const upstream = await fetch(`${SERVER_URL}/api/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(forwarded ? { 'x-forwarded-for': forwarded } : {}) },
      body: await req.text(),
      cache: 'no-store',
    })
    return new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: { 'Content-Type': 'application/json' },
    })
  } catch {
    return NextResponse.json({ error: 'Service unavailable' }, { status: 502 })
  }
}
