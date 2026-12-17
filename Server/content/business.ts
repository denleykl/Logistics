/**
 * WHO YOU ARE. The website, emails, SMS and PDFs all read this file, and nothing else.
 *
 * SETTING UP A REAL COMPANY
 *   1. Replace every value below with your own.
 *   2. Change `demo` to false.
 *   3. Restart the server. It checks this file and says what is wrong, if anything.
 *
 * Leave a value as '' if you do not have it. Whatever depends on it then disappears: no WhatsApp number
 * means no WhatsApp button anywhere. Only the name, town and region are needed.
 */
export const business = {
  /**
   * true: these are made-up details for showing the project to people. The site says so wherever they
   * appear, tells visitors not to pay, and never dials the number.
   * false: these are real. The server refuses to start if a made-up value is still here.
   */
  demo: true,

  name: 'Logistics',
  phone: '0700 000 000',
  whatsapp: '0700 000 000', // A mobile number. It can be the same one.
  email: 'hire@example.com',
  yard: 'Syokimau, Mombasa Road, Nairobi',
  town: 'Syokimau', // where your yard is, as in "Based in Syokimau." Needed.
  region: 'Nairobi', // where you work, as in "truck hire in Nairobi". Needed.
  hours: 'Monday to Saturday, 7am to 6pm',
  mapUrl: '', // Google Maps > your yard > Share > Copy link
  heroPhoto: '', // https:// address of a photo of your own machines, at least 1200 px wide

  /** The start of every booking reference: LGS-2026-0001. 2 to 5 capital letters. Old bookings keep theirs. */
  referencePrefix: 'LGS',

  /**
   * HOW CLIENTS PAY YOU. Leave out M-Pesa (paybill: '') or the bank (bankAccountNumber: '') if you do not
   * use it. With both left out, clients are told to wait until you send them payment details.
   *
   * If you would rather not keep these in Git, leave them as they are and set MPESA_PAYBILL and BANK_... in
   * Server/.env. As soon as one of those is set, this whole block is ignored, so the two never mix.
   *
   * On purpose, these cannot be changed from the staff pages. Otherwise anyone who got hold of one staff
   * password could send your clients' money to their own account.
   */
  payments: {
    paybill: '000000',
    bankName: 'Demo Bank',
    bankBranch: 'Nairobi',
    bankAccountName: 'Logistics (demo)',
    bankAccountNumber: '0000000000',
    bankSwift: '',
  },
}
