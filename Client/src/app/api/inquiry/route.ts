import type { NextRequest } from 'next/server'
import { callApi, relay, unreachableResponse } from '@/lib/api-server'

export async function POST(req: NextRequest) {
  try {
    return await relay(await callApi('/api/inquiries', { method: 'POST', body: await req.text() }))
  } catch (error) {
    return unreachableResponse(error)
  }
}
