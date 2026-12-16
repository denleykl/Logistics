import type { NextConfig } from 'next'

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  // Booking links carry a private key in the query string. Never pass it on to other sites.
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
]

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    root: import.meta.dirname,
    rules: {
      '*.css': { loaders: ['@tailwindcss/turbopack'], as: '*.css' },
    },
  },
  // Short addresses people are likely to type.
  redirects: async () => [
    { source: '/track', destination: '/quote', permanent: false },
    { source: '/track/:referenceCode', destination: '/quote/:referenceCode', permanent: false },
  ],
  headers: async () => [{ source: '/:path*', headers: securityHeaders }],
}

export default nextConfig
