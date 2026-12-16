import type { NextRequest } from 'next/server'
import { callApi, relay, unreachableResponse } from '@/lib/api-server'

export async function POST(req: NextRequest, { params }: { params: Promise<{ referenceCode: string }> }) {
  const { referenceCode } = await params
  try {
    return await relay(await callApi(`/api/quote/${encodeURIComponent(referenceCode)}/verify`, { method: 'POST', body: await req.text() }))
  } catch (error) {
    return unreachableResponse(error)
  }
}
