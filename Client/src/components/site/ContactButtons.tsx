import type { Business } from '@/lib/types'
import PhoneNumber from './PhoneNumber'

/** Call and WhatsApp buttons, for whichever numbers there are. */
export default function ContactButtons({ business, className }: { business: Business; className: string }) {
  return (
    <>
      {business.whatsappLink && <a href={business.whatsappLink} target="_blank" rel="noopener" className={`btn px-6 text-lg ${className}`}>WhatsApp us</a>}
      {/* Only something that can be pressed looks like a button. */}
      <PhoneNumber business={business} prefix={business.phoneLink ? 'Call ' : 'Phone: '} className={business.phoneLink ? `btn px-6 text-lg ${className}` : 'self-center text-lg font-semibold'} />
    </>
  )
}
