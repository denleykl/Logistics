import Link from 'next/link'
import { Suspense, type CSSProperties } from 'react'
import Machine, { machineWidth } from '@/components/ui/Machine'
import { readFleet } from '@/lib/api-server'
import { kes } from '@/lib/format'
import type { FleetCategory, Site } from '@/lib/types'

/**
 * The lowest rate in a category, from the live fleet. It goes by the machines that are free, so it matches
 * what the visitor sees on the next page, and by the ones out on hire when none is. Empty if there is
 * nothing to show.
 */
async function FromRate({ category }: { category: FleetCategory }) {
  const { data } = await readFleet()
  const machines = data?.filter((i) => i.category === category) ?? []
  const free = machines.filter((i) => i.availability === 'AVAILABLE')
  const rates = (free.length ? free : machines).map((i) => i.monthlyRateKes)
  return rates.length ? <>From {kes(Math.min(...rates))}/mo</> : null
}

/** One of each type at true relative size. Each opens that part of the fleet. */
export default function Lineup({ machineTypes, note }: { machineTypes: Site['labels']['machineTypes']; note: string }) {
  return (
    <>
      <div className="overflow-x-auto">
        <ul className="mx-auto flex min-w-[58rem] max-w-7xl gap-[1.8%] px-4 sm:px-8">
          {(Object.keys(machineTypes) as FleetCategory[]).map((category) => (
            <li key={category} className="lineup-item" style={{ '--cm': machineWidth(category) } as CSSProperties}>
              <Link href={`/fleet?category=${category}`} className="group flex grow flex-col justify-end">
                <span className="block border-b-4 border-ink"><Machine category={category} className="machine-on-amber w-full" /></span>
                <span className="pt-3 font-bold underline-offset-4 group-hover:underline">{machineTypes[category]}</span>
                {/* Always one line tall, so the machines stay on the same ground when a rate is missing or still loading. */}
                <span className="tabular block h-5 text-sm whitespace-nowrap text-amber-ink"><Suspense><FromRate category={category} /></Suspense></span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <p className="mx-auto mt-5 max-w-7xl px-4 text-sm text-amber-ink sm:px-8">{note}</p>
    </>
  )
}
