/**
 * The Dry-Lease Agreement. This is the only copy: the website and emails read it from here.
 *
 * To change the wording, add a NEW version and point CURRENT_TERMS_VERSION at it. Never edit a
 * published version, because bookings record which version the client accepted.
 */
export interface Terms {
  version: string
  effectiveDate: string
  summary: { title: string; text: string }[]
  sections: { heading: string; clauses: string[] }[]
}

export const CURRENT_TERMS_VERSION = 'DL-2026.2'

const VERSIONS: Record<string, Terms> = {
  'DL-2026.1': {
    version: 'DL-2026.1',
    effectiveDate: '16 December 2026',
    summary: [
      { title: 'You supply the operator', text: 'An NTSA-licensed driver or certified plant operator, employed and paid by you.' },
      { title: 'You cover fuel and daily checks', text: 'Diesel, daily greasing, and engine oil, coolant and hydraulic fluid checks.' },
      { title: 'We cover servicing', text: 'Scheduled preventive maintenance, including the 250-hour engine and hydraulic service.' },
      { title: 'We cover insurance', text: 'Comprehensive commercial or plant cover. It applies only while an authorised, licensed operator is at the controls.' },
      { title: 'You keep the machine secure', text: 'Overnight site security. The unit is GPS-tracked and must stay at the agreed site.' },
      { title: '200 engine-hours a month', text: 'The monthly rate covers normal use up to 200 engine-hours. Agree extra hours with us first.' },
      { title: 'You pay for negligence', text: 'Damage from misuse, overloading, skipped daily checks or unlicensed operation is charged to you.' },
    ],
    sections: [
      {
        heading: 'The lease',
        clauses: [
          'This is a dry lease. The Lessor supplies the vehicle or machine only. No driver, operator or fuel is included.',
          'The minimum term is one month. The term starts when the handover checklist is signed at delivery and runs for the number of calendar months in the official quote.',
          'A quote request does not reserve equipment. A unit is reserved only once the Lessor confirms the booking as approved.',
          'The equipment stays the property of the Lessor at all times. The Lessee may not sell, sub-lease, charge or lend it.',
        ],
      },
      {
        heading: 'Rates and payment',
        clauses: [
          'Rates are in Kenyan Shillings per month, as stated in the official quote. VAT at 16% is added where the quote shows it.',
          'The first month and the mobilization fee are payable before dispatch. Each later month is payable in advance.',
          'An approved booking is held for the period stated in the approval notice. If the upfront payment has not arrived by then, the Lessor may cancel the booking and release the unit.',
          'Payments must quote the booking reference. A booking is marked paid only after the Lessor has verified the receipt on its own statement.',
        ],
      },
      {
        heading: 'Operator',
        clauses: [
          'The Lessee must supply an operator who holds a valid NTSA driving licence for the vehicle class, or a recognised plant operator certificate for machinery, and must give the Lessor copies on request.',
          'Nobody else may operate the equipment. Operation by an unlicensed or unauthorised person is a material breach and may void the insurance.',
          'The operator’s pay, statutory deductions, work injury cover, accommodation and protective equipment are the Lessee’s responsibility.',
        ],
      },
      {
        heading: 'Care and servicing',
        clauses: [
          'The Lessee pays for fuel, and must grease the machine and check engine oil, coolant, hydraulic fluid and tyres or tracks every working day.',
          'The Lessor carries out scheduled preventive maintenance, including the 250-hour engine and hydraulic service. The Lessee must make the unit available for it.',
          'The Lessee must stop work and tell the Lessor immediately if a warning light, leak or fault appears. Repairs may be done only by the Lessor or with its written consent.',
          'The monthly rate covers up to 200 engine-hours a month on hour-metered machines. Further hours, and the charge for them, must be agreed in writing beforehand.',
        ],
      },
      {
        heading: 'Site, security and tracking',
        clauses: [
          'The equipment must stay at the delivery site in the booking, unless the Lessor agrees to a move in writing.',
          'The unit carries a GPS tracker and may be geofenced to the site. Tampering with the tracker is a material breach.',
          'The Lessee must provide overnight security and safe parking for the whole term.',
        ],
      },
      {
        heading: 'Insurance and liability',
        clauses: [
          'The Lessor maintains comprehensive commercial or plant insurance for the term, subject to the insurer’s authorised-operator conditions.',
          'The Lessee pays for loss or damage caused by negligence, misuse, overloading, missed daily checks, unauthorised operation or inadequate security, and for any amount the insurer declines for those reasons.',
          'The Lessee must report any accident, theft or injury to the Lessor and the police within 24 hours.',
        ],
      },
      {
        heading: 'Delivery and return',
        clauses: [
          'Transport to and from the site, including low-loader hire, is charged to the Lessee as the mobilization fee in the quote.',
          'At delivery both parties record the meter reading, fuel level and condition on the handover checklist, and the Lessee’s representative signs it.',
          'At the end of the term the equipment must be returned in the same condition, fair wear and tear excepted. The Lessor records the closing meter reading and inspects the unit.',
          'If equipment is not returned by the end date and no renewal has been agreed, the lease is overdue and rent continues until it is returned.',
        ],
      },
      {
        heading: 'Ending the lease and personal data',
        clauses: [
          'The Lessor may end the lease and recover the equipment if the Lessee is in material breach, including non-payment.',
          'The Lessor uses the Lessee’s contact details, KRA PIN and equipment location data only to run the lease, issue invoices and meet legal duties, in line with the Data Protection Act, 2019.',
          'This agreement is governed by the laws of Kenya.',
        ],
      },
    ],
  },
}

/** Same agreement, clause for clause. Only the short summary is worded more plainly. */
VERSIONS['DL-2026.2'] = {
  ...VERSIONS['DL-2026.1'],
  version: 'DL-2026.2',
  summary: [
    { title: 'Your own operator', text: 'You bring an NTSA-licensed driver or certified plant operator, on your payroll, so the machine is in hands you know.' },
    { title: 'You handle fuel and daily checks', text: 'Diesel, greasing, and a look at the engine oil, coolant and hydraulic fluid each working day.' },
    { title: 'We handle servicing', text: 'We plan and pay for scheduled maintenance, including the 250-hour engine and hydraulic service.' },
    { title: 'The machine is insured', text: 'We carry comprehensive commercial or plant cover. It applies only while an authorised, licensed operator is at the controls.' },
    { title: 'Safe on your site', text: 'You arrange overnight security, and the machine stays at the agreed site. It is GPS-tracked, which helps protect it too.' },
    { title: '200 engine-hours a month included', text: 'That covers normal use. If you expect more, talk to us first so any extra cost is agreed before the work.' },
    { title: 'Fair about damage', text: 'Normal wear is expected. You pay for damage from misuse, overloading, skipped daily checks or an unlicensed operator.' },
  ],
}

export const currentTerms = () => VERSIONS[CURRENT_TERMS_VERSION]
export const termsByVersion = (version: string | null) => (version ? VERSIONS[version] : undefined) ?? currentTerms()
