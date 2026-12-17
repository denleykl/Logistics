import { date, days, kes } from '@/lib/format'
import type { TrackedMachine } from '@/lib/types'

/** One line per breakdown, in terms of what the client got for it. */
export function breakdownText(log: TrackedMachine['breakdowns'][number]) {
  const service = log.category === 'ROUTINE_SERVICE'
  if (!log.resolvedAt) return `${service ? 'Stopped for a service' : 'Stopped for a repair'} since ${date(log.reportedAt)}`
  const result = log.daysAdded ? `${days(log.daysAdded)} added to your lease` : log.creditKes ? `${kes(log.creditKes)} taken off your bill` : 'no change to your lease'
  return `${service ? 'Service' : 'Repair'} from ${date(log.reportedAt)} to ${date(log.resolvedAt)}: ${result}`
}
