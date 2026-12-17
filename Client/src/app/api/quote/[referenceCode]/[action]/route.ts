import { NextResponse, type NextRequest } from 'next/server'
import { callApi, relay, unreachableResponse } from '@/lib/api-server'

/** What a client sends from their booking page: an answer to the quote, or a message. The key from their private link travels in the body, so it stays out of logs. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ referenceCode: string; action: string }> }) {
  const { referenceCode, action } = await params
  if (!['accept', 'decline', 'messages'].includes(action)) return NextResponse.json({ error: 'Not found.' }, { status: 404 })
  const { key, ...answer } = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>
  try {
    return await relay(await callApi(`/api/quote/${encodeURIComponent(referenceCode)}/${action}`, {
      method: 'POST',
      body: JSON.stringify(answer),
      headers: typeof key === 'string' && /^[\w-]{1,64}$/.test(key) ? { 'X-Tracking-Key': key } : {},
    }))
  } catch (error) {
    return unreachableResponse(error)
  }
}
