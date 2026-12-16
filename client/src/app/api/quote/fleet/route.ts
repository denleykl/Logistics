import { NextResponse } from 'next/server'

const SERVER_URL = process.env.SERVER_URL ?? 'http://localhost:4000'

export async function GET() {
  try {
    const upstream = await fetch(`${SERVER_URL}/api/quote/fleet`, { cache: 'no-store' })
    return new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: { 'Content-Type': 'application/json' },
    })
  } catch {
    return NextResponse.json({ error: 'Service unavailable' }, { status: 502 })
  }
}
