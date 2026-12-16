/**
 * Browser-side helper. Staff pages never talk to the Express server directly —
 * they call /staff-api/*, which attaches the session token server-side.
 */
export async function staffFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/staff-api/${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
  })
  const data = await res.json().catch(() => null)

  // 401, or a bare 404 page (no JSON body) = session expired -> back to sign in
  if (res.status === 401 || (res.status === 404 && !data)) {
    window.location.href = '/staff/login'
    throw new Error('Session expired')
  }
  if (!res.ok) throw new Error(data?.error ?? 'Request failed')
  return data as T
}
