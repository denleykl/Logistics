/**
 * HOW YOU HIRE. Change a value, restart the server, and the website, emails, SMS, PDFs and staff pages follow.
 *
 * These do not rewrite the agreement. Some are also written in it (VAT, transport, the shortest hire, the
 * service, the daily credit). If one no longer matches, the server says so when it starts, and you need a
 * new agreement version: see agreements/README.md.
 */
export const rules = {
  /** The agreement new clients accept: a file in agreements/. The first start with a new name locks its wording for good. */
  liveAgreement: 'DL-2026.3',

  // ---- Fixed on each booking when its official quote is sent. Changing these never touches an existing quote. ----

  /** 0.16 is 16%. Staff choose on each quote whether VAT is added. */
  vatRate: 0.16,
  /**
   * ONE_WAY: the delivery price covers the trip to site, and collection is quoted separately. ROUND_TRIP: it covers both.
   * The website, quotes, emails and PDFs all follow this. The words are in copy.ts. Your agreement has to say the same.
   */
  deliveryBasis: 'ONE_WAY',
  /** A lost day is credited at the monthly rate divided by this. */
  breakdownCreditDivisor: 30,

  // ---- Requests and extensions ----

  minHireMonths: 1,
  /** The longest first hire, and the longest extension at one time. */
  maxHireMonths: 36,
  /** Shortest and longest short-term daily hire, in inclusive Nairobi calendar days. */
  minHireDays: 1,
  maxHireDays: 29,
  maxMachinesPerRequest: 10,
  /** How far ahead a hire can start. */
  startWithinMonths: 12,

  // ---- After the quote ----

  /** How long an approved machine is held for payment. The deadline is told to the client, and staff release the machine. */
  holdHours: 48,
  /** How long before a lease ends, or a month falls due, the client is reminded. */
  reminderDays: 7,

  // ---- Machines ----

  /** For machines with an hour meter. */
  serviceIntervalHours: 250,
  /** Types too heavy to drive to site. New quotes describe their delivery as low-bed. */
  lowBedTypes: ['EARTHMOVING', 'HEAVY_EXCAVATION'],
  /** Usual monthly rates in KES. Staff are warned when they type one far outside this, to catch a missing zero. Never shown to clients. */
  usualMonthlyRates: {
    LIGHT_COMMERCIAL: [180_000, 240_000],
    MEDIUM_CARGO: [320_000, 420_000],
    HEAVY_HAULAGE: [550_000, 700_000],
    EARTHMOVING: [650_000, 800_000],
    HEAVY_EXCAVATION: [1_100_000, 1_450_000],
  },

  /** What M-Pesa allows. Safaricom sets these, so check them now and then. */
  mpesaLimitsKes: { perPayment: 250_000, perDay: 500_000 },
}
