import type { DeliveryBasis } from '@prisma/client'

/**
 * Today's rules, for new quotes. A booking gets its own copy when its official quote is sent, and keeps
 * it, so changing a value here never touches a quote, a payment or a lease that already exists. Sending
 * the quote again takes today's values.
 *
 * Once a booking has been quoted, read booking.vatRate, booking.deliveryBasis and
 * booking.breakdownCreditDivisor. Never read these.
 *
 * Some of these are also written in the agreement (VAT, transport, the daily credit). Changing one here
 * does not change what clients sign: that takes a new agreement version.
 */
export const rules: { vatRate: number; deliveryBasis: DeliveryBasis; breakdownCreditDivisor: number } = {
  /** 0.16 is 16%. Staff choose on each quote whether VAT is added. */
  vatRate: 0.16,
  /** ONE_WAY: the delivery price covers the trip to site, and collection is quoted separately. ROUND_TRIP: it covers both. */
  deliveryBasis: 'ONE_WAY',
  /** A lost day is credited at the monthly rate divided by this. */
  breakdownCreditDivisor: 30,
}
