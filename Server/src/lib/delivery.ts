import type { Booking, DeliveryBasis, FleetCategory } from '@prisma/client'

/** Heavy plant cannot drive to site, so it goes on a low-bed. */
const LOW_BED: FleetCategory[] = ['EARTHMOVING', 'HEAVY_EXCAVATION']
const TERMS: Record<DeliveryBasis, { term: string; lowBed: string }> = {
  ONE_WAY: { term: 'one-way delivery', lowBed: 'one-way low-bed delivery' },
  ROUND_TRIP: { term: 'delivery and collection', lowBed: 'low-bed delivery and collection' },
}
export const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/**
 * What the delivery price on this booking was quoted to cover, in words. Quotes from before this was
 * recorded say "delivery" and no more, because nobody can tell now what was agreed.
 */
export function deliveryOf({ deliveryBasis: basis }: Pick<Booking, 'deliveryBasis'>) {
  const term = basis ? TERMS[basis].term : 'delivery'
  return {
    term,
    /** For one machine, at the start of a line. */
    label: (category: FleetCategory) => capitalise(basis && LOW_BED.includes(category) ? TERMS[basis].lowBed : term),
    note: basis === 'ONE_WAY' ? 'Return collection at the end of the hire is quoted separately.' : null,
  }
}
