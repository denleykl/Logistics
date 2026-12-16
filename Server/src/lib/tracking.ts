import { createHmac, timingSafeEqual } from 'node:crypto'
import { config } from '../config'

/**
 * Reference codes are sequential, so anyone can guess them. The private key in the links we send
 * proves the visitor is the client; without it the tracking page shows the status only.
 * Derived from JWT_SECRET, so there is nothing extra to store.
 */
export const trackingKey = (referenceCode: string) =>
  createHmac('sha256', config.jwtSecret).update(`track:${referenceCode}`).digest('base64url').slice(0, 22)

export function isValidTrackingKey(referenceCode: string, key: string | undefined): boolean {
  if (!key) return false
  const expected = Buffer.from(trackingKey(referenceCode))
  const given = Buffer.from(key)
  return expected.length === given.length && timingSafeEqual(expected, given)
}

export const trackingUrl = (referenceCode: string) =>
  `${config.publicSiteUrl}/quote/${referenceCode}?k=${trackingKey(referenceCode)}`
