'use client'

import { createContext, useContext, type ReactNode } from 'react'
import type { Business } from '@/lib/types'

const BusinessContext = createContext<Business | null>(null)
/** The business details, in components that run in the browser. On the server, use readBusiness() from lib/site.ts. */
export const useBusiness = () => useContext(BusinessContext)!

export default function BusinessProvider({ business, children }: { business: Business; children: ReactNode }) {
  return <BusinessContext value={business}>{children}</BusinessContext>
}
