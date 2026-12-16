import { NextRequest, NextResponse } from 'next/server'
import { SESSION_COOKIE, verifyToken } from '@/lib/session'

// The only staff URLs reachable without a session.
const OPEN_PATHS = ['/staff/login', '/staff-api/session']

/**
 * Gatekeeper for everything under /staff and /staff-api.
 * No valid session => the visitor gets the site's ordinary 404 page, identical
 * to any mistyped URL, so a customer poking around learns nothing.
 */
export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl
  const session = await verifyToken(req.cookies.get(SESSION_COOKIE)?.value)

  if (OPEN_PATHS.includes(pathname)) {
    if (pathname === '/staff/login' && session) {
      return NextResponse.redirect(new URL('/staff', req.url))
    }
    return NextResponse.next()
  }

  if (!session) {
    return NextResponse.rewrite(new URL('/__not-found', req.url))
  }
  return NextResponse.next()
}

export const config = {
  matcher: ['/staff/:path*', '/staff-api/:path*'],
}
