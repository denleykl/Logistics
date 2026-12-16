import type { CSSProperties } from 'react'
import Machine, { machineWidth } from '@/components/ui/Machine'
import { CATEGORIES, kes } from '@/lib/format'
import type { CatalogItem, FleetCategory } from '@/lib/types'

/** One of each type at true relative size, with the lowest live rate under it. */
export default function Lineup({ items }: { items: CatalogItem[] | null }) {
  return (
    <div className="overflow-x-auto">
      <ul className="mx-auto flex min-w-[58rem] max-w-7xl gap-[1.8%] px-4 sm:px-8">
        {(Object.keys(CATEGORIES) as FleetCategory[]).map((category) => {
          const units = items?.filter((i) => i.category === category) ?? []
          const rates = units.filter((i) => i.availability === 'AVAILABLE').map((i) => i.monthlyRateKes)
          return (
            <li key={category} className="lineup-item" style={{ '--cm': machineWidth(category) } as CSSProperties}>
              <div className="flex grow items-end border-b-4 border-ink"><Machine category={category} className="machine-on-amber w-full" /></div>
              <p className="pt-3 font-bold">{CATEGORIES[category]}</p>
              <p className="tabular min-h-6 text-[0.9375rem] whitespace-nowrap">{rates.length ? `from ${kes(Math.min(...rates))}` : units.length ? 'All on lease' : ''}</p>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
