import Link from 'next/link'
import type { CSSProperties } from 'react'
import Machine, { machineWidth } from '@/components/ui/Machine'
import { CATEGORIES } from '@/lib/format'
import type { FleetCategory } from '@/lib/types'

/** One of each type at true relative size. Each opens that part of the fleet. */
export default function Lineup() {
  return (
    <div className="overflow-x-auto">
      <ul className="mx-auto flex min-w-[58rem] max-w-7xl gap-[1.8%] px-4 sm:px-8">
        {(Object.keys(CATEGORIES) as FleetCategory[]).map((category) => (
          <li key={category} className="lineup-item" style={{ '--cm': machineWidth(category) } as CSSProperties}>
            <Link href={`/fleet?type=${category}`} className="group flex grow flex-col justify-end">
              <span className="block border-b-4 border-ink"><Machine category={category} className="machine-on-amber w-full" /></span>
              <span className="pt-3 font-bold underline-offset-4 group-hover:underline">{CATEGORIES[category]}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
