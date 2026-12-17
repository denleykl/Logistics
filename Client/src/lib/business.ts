/**
 * Your business details, shown across the public website. EDIT THIS FILE.
 *
 * Leave a value as '' until you have the real one. The page hides anything that is empty, so
 * visitors never see a blank phone number or a dead button.
 *
 * Emails and SMS use COMPANY_NAME, COMPANY_PHONE and COMPANY_EMAIL in Server/.env. Set those to match.
 */
export const business = {
  name: 'Logistics',
  phone: '', // '0712 345 678'
  whatsapp: '', // '0712 345 678'. Can be the same number.
  email: '', // 'hire@yourcompany.co.ke'
  yard: 'Syokimau, Mombasa Road, Nairobi',
  hours: '', // 'Monday to Saturday, 7am to 6pm'
  heroPhoto: '', // A photo of your own machines or yard, at least 1200 px wide. Until then the drawings stand alone.
  mapUrl: '', // Google Maps > your yard > Share > Copy link
}

/** 0712 345 678 -> 254712345678 */
const international = (phone: string) => phone.replace(/\D/g, '').replace(/^0/, '254')

export const phoneLink = business.phone ? `tel:+${international(business.phone)}` : null
export const whatsappLink = business.whatsapp
  ? `https://wa.me/${international(business.whatsapp)}?text=${encodeURIComponent('Hello, I would like to ask about hiring a machine.')}`
  : null
export const hasDirectLine = Boolean(phoneLink || whatsappLink)
export const hasContact = Boolean(business.phone || business.whatsapp || business.email)
