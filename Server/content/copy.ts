/**
 * WHAT YOU SAY. The text of the homepage and the fleet page, and the names of machine types and statuses.
 *
 * Words in {braces} are filled in from your settings, so they are always right:
 *   {name} {town} {region}   from business.ts
 *   {serviceInterval}        "250-hour"          serviceIntervalHours in rules.ts
 *   {shortestHire}           "one month"         minHireMonths in rules.ts
 *   {delivery}               "one-way delivery"  deliveryBasis in rules.ts, in the words under `delivery` below
 *   {machineTypes}           "pickups, cargo trucks, ... and excavators"
 * Start one with a capital, like {Delivery}, to start a sentence with it.
 *
 * Where a sentence needs different words for each kind of delivery, give both:
 *   { ONE_WAY: '...', ROUND_TRIP: '...' }
 *
 * Do not promise here what your agreement does not. Emails and SMS are in src/lib/notifications.ts, because
 * their wording depends on the booking. Buttons and form labels are part of the pages.
 */
export const copy = {
  /** What the delivery price covers. A booking keeps the line it was quoted with; a change here is for new quotes. */
  delivery: {
    ONE_WAY: { term: 'one-way delivery', lowBedTerm: 'one-way low-bed delivery', note: 'Return collection at the end of the hire is quoted separately.' },
    ROUND_TRIP: { term: 'delivery and collection', lowBedTerm: 'low-bed delivery and collection', note: '' },
  },

  labels: {
    machineTypes: {
      LIGHT_COMMERCIAL: 'Pickups',
      MEDIUM_CARGO: 'Cargo trucks',
      HEAVY_HAULAGE: 'Tippers',
      EARTHMOVING: 'Backhoe loaders',
      HEAVY_EXCAVATION: 'Excavators',
    },
    statuses: {
      PENDING_REVIEW: 'Pending review',
      QUOTED: 'Quoted',
      APPROVED: 'Approved',
      PAID: 'Paid',
      ACTIVE: 'Active',
      OVERDUE: 'Overdue',
      COMPLETED: 'Completed',
      REJECTED: 'Rejected',
      CANCELLED: 'Cancelled',
    },
    /** The six steps a client sees on their booking. */
    progress: ['Requested', 'Quoted', 'Reserved', 'Paid', 'On site', 'Returned'],
  },

  /** What a client's WhatsApp message to you starts with. */
  whatsappGreeting: 'Hello, I would like to ask about hiring a machine.',
  /** At the bottom of every page, and in search results for pages without their own description. */
  tagline: 'Plant machinery and commercial vehicles for hire by the month, across Kenya.',

  home: {
    searchTitle: 'Plant machinery and truck hire by the month in {region} | {name}',
    searchDescription: 'Inspected, insured and GPS-tracked machines for hire by the month, delivered to your site from our yard in {town}. You provide the licensed operator.',

    headline: 'The right machine for your site, without buying it',
    introduction: [
      'Inspected, insured and ready to work. Hire by the month and keep your money on the job.',
      'Based in {town}. You provide the licensed operator; we provide the machine.',
    ],
    photoDescription: 'Machines from the {name} yard',
    ratesNote: 'Monthly rates exclude {delivery}; VAT is shown separately where applicable.',

    reasonsTitle: 'Know what is included before the machine reaches your site',
    reasons: [
      { title: 'Easier on your cash', text: 'A monthly rate is easy to plan for, and leaves your money free for materials and wages.' },
      { title: 'Checked before it reaches you', text: 'We inspect every machine at our yard, service it on a {serviceInterval} cycle, insure it and track it by GPS.' },
      { title: 'A clear bill', text: 'Every monthly rate is published. Delivery and VAT each have their own line in your quote.' },
    ],

    stepsTitle: 'How monthly hire works',
    steps: [
      { title: 'Choose your machine', text: 'Pick one from the fleet, or describe the work and we will suggest one.' },
      { title: 'Check your quote', text: 'It shows the monthly rate, {delivery}, and VAT where it applies.' },
      { title: 'Confirm the booking', text: 'Accept the quote online, send your LPO or call us, and we reserve the machine.' },
      { title: 'Pay the first month and delivery', text: 'By M-Pesa or bank transfer. We confirm every payment by email and SMS.' },
      { title: 'Receive the machine', text: 'We go over it with your team on site before we hand it over.' },
    ],

    costsTitle: 'What we look after, and what you do',
    costs: [
      {
        title: 'Included in monthly hire',
        items: [
          { title: 'Scheduled servicing', text: 'Including the {serviceInterval} engine and hydraulic service.' },
          { title: 'Insurance', text: 'Comprehensive commercial or plant cover.' },
          { title: 'GPS tracking', text: 'Fitted to every machine.' },
        ],
      },
      {
        title: 'Your responsibility',
        items: [
          { title: 'Your own operator', text: 'Someone licensed or certified, employed by you.' },
          { title: 'Fuel and daily checks', text: 'Diesel, greasing and fluid levels.' },
          { title: 'Overnight security', text: 'You provide secure overnight parking on site.' },
        ],
      },
      {
        title: 'Charged separately',
        items: [
          {
            title: 'Transport',
            text: {
              ONE_WAY: 'One-way delivery to your site — low-bed transport for heavy machinery. Return collection is quoted separately.',
              ROUND_TRIP: 'Delivery to your site, and collection at the end of the hire — low-bed transport for heavy machinery.',
            },
          },
          { title: 'VAT', text: 'On its own line, where it applies.' },
        ],
      },
    ],
    shortestHire: 'You can hire for as little as {shortestHire}.',

    callbackTitle: 'Not sure which machine suits your site? Speak with dispatch.',
    callbackText: 'Tell us the work, the site and when you want to start. We will call you back and help you choose the machine and the number of months.',
  },

  fleet: {
    searchTitle: 'Our fleet: {machineTypes}',
    searchDescription: '{MachineTypes} for monthly hire in {region}, with monthly rates in KES.',
    title: 'Machines for monthly hire',
    introduction: 'Dispatch confirms availability with your quote. Need more than one machine? Add each one to your list, then send a single request for all of them.',
    ratesNote: {
      ONE_WAY: 'Rates are per month, before VAT and one-way delivery.',
      ROUND_TRIP: 'Rates are per month, before VAT. Delivery and collection are extra.',
    },
  },
}
