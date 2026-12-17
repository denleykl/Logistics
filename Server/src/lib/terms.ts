import { config } from '../config'

/**
 * The Dry-Lease Agreement. This is the only copy: the website and emails read it from here.
 *
 * To change the wording, add a NEW version here, then set TERMS_VERSION in Server/.env to make it live.
 * Never edit a version that clients have accepted, because bookings record which one they agreed to.
 * A version that has never been live is a draft, and can still be edited freely.
 */
export interface Terms {
  version: string
  effectiveDate: string
  summary: { title: string; text: string }[]
  sections: { heading: string; clauses: string[] }[]
}

export const CURRENT_TERMS_VERSION = config.termsVersion
/** Waiting for an advocate. Staff can read and print it at /staff/agreement; clients never see it until it is live. */
export const DRAFT_TERMS_VERSION = 'DL-2026.3'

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

const previous = VERSIONS['DL-2026.1'].sections
const section = (heading: string) => previous.find((s) => s.heading === heading)!
const [dryLease, minimumTerm, requestOnly, ownership] = section('The lease').clauses
const [rates, , hold, receipts] = section('Rates and payment').clauses
const [fuel, maintenance, stopWork, hours] = section('Care and servicing').clauses

/** DRAFT. Adds breakdowns, replacement units, extensions and monthly payment dates for each machine. */
VERSIONS['DL-2026.3'] = {
  version: 'DL-2026.3',
  effectiveDate: 'the day the Lessee accepts it',
  summary: [
    ...VERSIONS['DL-2026.2'].summary.filter((s) => s.title !== 'We handle servicing'),
    { title: 'We handle servicing and repairs', text: 'We plan and pay for scheduled maintenance, and we repair faults that are not caused by your team or site.' },
    { title: 'You do not pay for our breakdowns', text: 'If a fault of ours stops the machine, every lost day is added to your lease or taken off your bill.' },
    { title: 'A replacement if we need one', text: 'We may bring another machine of the same type. Your rate and dates stay the same.' },
  ],
  sections: [
    {
      heading: 'The lease',
      clauses: [
        dryLease,
        minimumTerm,
        'One booking may cover several machines. Each machine has its own start date, term, rate and end date, and this agreement applies to each of them.',
        requestOnly,
        'The parties may extend the lease of a machine by whole months. The Lessor confirms the new end date and total in writing, by email or SMS. The same monthly rate applies unless both parties agree otherwise, and no new mobilization fee is charged.',
        ownership,
      ],
    },
    {
      heading: 'Rates and payment',
      clauses: [
        rates,
        'The first month and the mobilization fee for every machine on the booking are payable before dispatch. Each later month is payable in advance, on or before the day it starts. Months are counted for each machine from its own handover date.',
        'Payments are applied to the oldest amount due on the booking first.',
        hold,
        receipts,
      ],
    },
    section('Operator'),
    {
      heading: 'Care and servicing',
      clauses: [
        fuel,
        maintenance,
        'The Lessor repairs mechanical, hydraulic and electrical faults at its own cost, unless the Lessee is responsible for the fault under this agreement.',
        stopWork,
        hours,
      ],
    },
    {
      heading: 'Breakdowns and replacement units',
      clauses: [
        'The Lessee must report a breakdown to the Lessor on the day it happens. The Lessor logs the machine, the date, the kind of fault and who is responsible for it, and gives the Lessee the logged dates on request.',
        'Downtime is counted in whole days, from the day the breakdown is reported up to, but not including, the day the machine is back in working order or replaced. A breakdown put right on the day it is reported counts as one day.',
        'If the Lessee did not cause the breakdown, the Lessor makes up for each day of downtime in one of two ways: it adds one day to the end of that machine’s lease without rent, or it credits one thirtieth of that machine’s monthly rate. Days are added unless the Lessor confirms a credit in writing.',
        'When days are added, the dates of later monthly payments for that machine move by the same number of days. A credit reduces the next amount due on the booking. If nothing more is due, the Lessor refunds it.',
        'No days are added and no credit is given for downtime caused by negligence, misuse, overloading, wrong or contaminated fuel, missed daily checks or unauthorised repairs, or by the Lessee’s operator or site. Scheduled servicing, weather, and time when the Lessee has no operator or work for the machine are not downtime.',
        'The Lessor may replace a broken machine with another of the same type that can do the same work. The lease continues at the same rate and, apart from any days added, with the same end date.',
        'When a machine is replaced, the parties record the closing meter reading of the first unit, and the meter reading and condition of the replacement on a new handover checklist, which the Lessee’s representative signs. From then on this agreement applies to the replacement.',
        'The Lessor pays to transport a replacement, unless the Lessee is responsible for the breakdown. In that case the Lessor confirms the transport charge in writing and it is added to the booking.',
      ],
    },
    section('Site, security and tracking'),
    section('Insurance and liability'),
    section('Delivery and return'),
    section('Ending the lease and personal data'),
  ],
}

/** What the draft leaves open. Shown to staff next to it, to take to the advocate. */
export const DRAFT_QUESTIONS = [
  'If a breakdown drags on and we cannot repair or replace the machine, after how many days may the client end that lease and get unused rent back? The draft does not say.',
  'Are added days or a credit the client’s only remedy for downtime, or can they also claim for lost work? The draft does not limit this.',
  'Is one thirtieth of the monthly rate a fair daily credit, and is VAT on a credit handled correctly (credit notes)?',
  'Who decides when the two sides disagree about the cause of a breakdown?',
  'Rent continues after the end date until the machine is returned. Should that pause while the machine is broken through our fault?',
  'Is confirming an extension by email or SMS enough, or should the client sign?',
  'Clients who accepted an earlier version keep it. Should they be offered this one, and how should they accept it?',
]

if (!VERSIONS[CURRENT_TERMS_VERSION]) {
  console.error(`\nThe server cannot start. TERMS_VERSION in Server/.env is "${CURRENT_TERMS_VERSION}", but the versions are ${Object.keys(VERSIONS).join(', ')}.\n`)
  process.exit(1)
}

export const currentTerms = () => VERSIONS[CURRENT_TERMS_VERSION]
export const termsByVersion = (version: string | null) => (version ? VERSIONS[version] : undefined) ?? currentTerms()
