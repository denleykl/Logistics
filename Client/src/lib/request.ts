/** A failed request, with the API's message and any per-field messages. */
export class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message)
  }
}

/** Browser-side JSON request. Rejects with RequestError. */
export async function send<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    })
  } catch {
    throw new RequestError('No connection. Check your internet and try again.', 0, 'OFFLINE')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new RequestError(data?.error ?? `The request failed (${res.status}).`, res.status, data?.code, data?.fields)
  return data as T
}

/** Staff requests go through /staff-api. An expired session returns to the sign-in page. */
export async function staffSend<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  try {
    return await send<T>(`/staff-api/${path}`, method, body)
  } catch (error) {
    if (error instanceof RequestError && error.status === 401) {
      await fetch('/staff-api/session', { method: 'DELETE' }).catch(() => {})
      const back = window.location.pathname + window.location.search
      // A full reload on purpose: it drops everything the signed-out session had in memory.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`${window.location.origin}/staff/login?next=${encodeURIComponent(back)}`)
    }
    throw error
  }
}
