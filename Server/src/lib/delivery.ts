import type { Booking, DeliveryBasis, FleetCategory } from '@prisma/client'
import { copy, rules } from '../settings'
import { capitalise } from './fill-copy'

export { capitalise }

/** The line for one machine in a quote sent today: "One-way low-bed delivery". Saved on the booking when the quote goes out. */
export function deliveryLabel(basis: DeliveryBasis, category: FleetCategory) {
  const { term, lowBedTerm } = copy.delivery[basis]
  return capitalise(rules.lowBedTypes.includes(category) ? lowBedTerm : term)
}

/** The line a machine was quoted with. Before there is a quote, nobody has said yet what delivery covers. */
export const quotedLabel = (item: { deliveryLabel: string | null }) => item.deliveryLabel ?? 'Delivery'

/**
 * What the delivery price on this booking covers, in general words. Quotes from before that was recorded
 * say "delivery" and no more, because nobody can tell now what was agreed.
 */
export function deliveryOf({ deliveryBasis: basis }: Pick<Booking, 'deliveryBasis'>) {
  return basis ? { term: copy.delivery[basis].term, note: copy.delivery[basis].note || null } : { term: 'delivery', note: null }
}
