import { business, phoneLink, whatsappLink } from '@/lib/business'

/** Call and WhatsApp buttons. Renders nothing until a number is set in lib/business.ts. */
export default function ContactButtons({ className }: { className: string }) {
  return (
    <>
      {whatsappLink && <a href={whatsappLink} target="_blank" rel="noopener" className={`btn px-6 text-lg ${className}`}>WhatsApp us</a>}
      {phoneLink && <a href={phoneLink} className={`btn tabular px-6 text-lg ${className}`}>Call {business.phone}</a>}
    </>
  )
}
