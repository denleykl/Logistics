import { NextResponse, type NextRequest } from 'next/server'
import { SESSION_COOKIE, verifyToken } from '@/lib/session'

/**
 * First check for /staff pages. It keeps signed-out visitors out of the dashboard. The API checks the
 * token again on every request, and that is what actually protects the data.
 */
export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl
  const session = await verifyToken(req.cookies.get(SESSION_COOKIE)?.value)

  if (pathname === '/staff/login') {
    return session ? NextResponse.redirect(new URL('/staff', req.url)) : NextResponse.next()
  }
  if (session) return NextResponse.next()

  const login = new URL('/staff/login', req.url)
  if (pathname !== '/staff' || search) login.searchParams.set('next', pathname + search)
  return NextResponse.redirect(login)
}

export const config = { matcher: ['/staff', '/staff/:path*'] }
