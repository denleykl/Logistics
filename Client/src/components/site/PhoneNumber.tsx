import type { Business } from '@/lib/types'

/** The phone number, as a link that calls it. In a demonstration it is plain text, because someone may own the made-up number. */
export default function PhoneNumber({ business, prefix = '', className = '' }: { business: Business; prefix?: string; className?: string }) {
  if (!business.phone) return null
  const text = prefix + business.phone
  return business.phoneLink ? <a href={business.phoneLink} className={`tabular ${className}`}>{text}</a> : <span className={`tabular ${className}`}>{text}</span>
}
