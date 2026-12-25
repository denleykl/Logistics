import 'server-only'
import { cache } from 'react'
import { headers } from 'next/headers'
import { connection, NextResponse } from 'next/server'
import type { CatalogItem } from './types'

/** The Express API. Only this server talks to it, and browsers never see the address. */
export const API_URL = (process.env.API_URL ?? process.env.SERVER_URL ?? 'http://localhost:4000').replace(/\/+$/, '')

/** Why a request never got an answer from the API. */
export class ApiUnreachableError extends Error {
  constructor(readonly reason: string) {
    super(`API unreachable at ${API_URL}: ${reason}`)
  }
}

function explain(error: unknown): string {
  const e = error as { name?: string; message?: string; cause?: { code?: string; message?: string; errors?: { code?: string }[] } }
  if (e?.name === 'TimeoutError') return 'TIMEOUT'
  return e?.cause?.code ?? e?.cause?.errors?.[0]?.code ?? e?.cause?.message ?? e?.message ?? 'unknown error'
}

/** Calls the API and returns whatever it answers. Throws ApiUnreachableError only if there was no answer. */
export async function callApi(path: string, init: RequestInit = {}): Promise<Response> {
  const visitor = (await headers()).get('x-forwarded-for')
  try {
    return await fetch(`${API_URL}${path}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
      ...init,
      headers: { 'Content-Type': 'application/json', ...(visitor ? { 'X-Forwarded-For': visitor } : {}), ...init.headers },
    })
  } catch (error) {
    throw new ApiUnreachableError(explain(error))
  }
}

/** Reads JSON for a server component. Null if the API is down or refuses. */
export async function readApi<T>(path: string, init?: RequestInit): Promise<{ data: T; error: null } | { data: null; error: 'UNREACHABLE' | number }> {
  await connection() // Live data only: stops prerendering and prefetching here instead of failing the fetch.
  try {
    const res = await callApi(path, init)
    if (!res.ok) return { data: null, error: res.status }
    return { data: (await res.json()) as T, error: null }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    return { data: null, error: 'UNREACHABLE' }
  }
}

/** The public fleet, read once per page however many parts of it ask. */
export const readFleet = cache(() => readApi<CatalogItem[]>('/api/quote/fleet'))

/**
 * 503 with a message that says what to do. The address and cause are shown only in development,
 * because the sign-in page is public.
 */
export function unreachableResponse(error: unknown) {
  if (!(error instanceof ApiUnreachableError)) throw error
  console.error(error.message)
  const hint =
    error.reason === 'TIMEOUT'
      ? 'It accepted the connection but did not answer in 20 seconds. Check that it can reach the database.'
      : 'Start it with `npm run dev` in Server/ and read its first lines of output. If it runs elsewhere, set API_URL in client/.env.local.'
  return NextResponse.json(
    {
      code: 'API_UNREACHABLE',
      error: process.env.NODE_ENV === 'production' ? 'The booking system is offline right now. Try again in a few minutes.' : `No answer from the API at ${API_URL} (${error.reason}). ${hint}`,
    },
    { status: 503 },
  )
}

/** Passes an API response through to the browser unchanged. */
export async function relay(upstream: Response) {
  const disposition = upstream.headers.get('content-disposition')
  return new NextResponse(await upstream.text(), {
    status: upstream.status,
    headers: {
      'Content-Type': upstream.headers.get('content-type') ?? 'application/json',
      'Cache-Control': 'no-store',
      ...(disposition ? { 'Content-Disposition': disposition } : {}),
    },
  })
}
