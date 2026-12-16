import type { CSSProperties } from 'react'
import Machine, { machineWidth, OperatorOutline } from '@/components/ui/Machine'
import { CATEGORIES, kes } from '@/lib/format'
import type { CatalogItem, FleetCategory } from '@/lib/types'

/** One of each type at true relative size, with the lowest live rate under it. The operator is an outline: the client brings one. */
export default function Lineup({ items }: { items: CatalogItem[] | null }) {
  return (
    <div className="overflow-x-auto">
      <ul className="mx-auto flex min-w-[62rem] max-w-7xl gap-[1.4%] px-4 sm:px-8">
        {(Object.keys(CATEGORIES) as FleetCategory[]).map((category) => {
          const rates = items?.filter((i) => i.category === category && i.availability === 'AVAILABLE').map((i) => i.monthlyRateKes) ?? []
          return (
            <li key={category} className="lineup-item" style={{ '--cm': machineWidth(category) } as CSSProperties}>
              <div className="flex grow items-end border-b-4 border-ink"><Machine category={category} className="machine-on-amber w-full" /></div>
              <p className="pt-3 font-bold">{CATEGORIES[category]}</p>
              <p className="tabular min-h-6 text-[0.9375rem] whitespace-nowrap">{items && (rates.length ? `from ${kes(Math.min(...rates))}` : 'All on lease')}</p>
            </li>
          )
        })}
        <li className="lineup-item" style={{ '--cm': 250 } as CSSProperties}>
          <div className="flex grow items-end justify-center border-b-4 border-dashed border-ink"><OperatorOutline className="w-[35%]" /></div>
          <p className="pt-3 font-bold">Operator</p>
          <p className="min-h-6 text-[0.9375rem]">Yours</p>
        </li>
      </ul>
    </div>
  )
}
