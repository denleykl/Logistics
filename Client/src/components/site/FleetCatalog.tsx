'use client'

import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useState } from 'react'
import Machine from '@/components/ui/Machine'
import { Pill } from '@/components/ui/StatusPill'
import { CATEGORIES, kes } from '@/lib/format'
import { quoteList, useQuoteList } from '@/lib/quote-list'
import type { CatalogItem, FleetCategory, Terms } from '@/lib/types'
import QuoteDialog from './QuoteDialog'

export default function FleetCatalog({ items, terms }: { items: CatalogItem[]; terms: Terms }) {
  const router = useRouter()
  const pathname = usePathname()
  // The type lives in the address, so the homepage, an advert or a WhatsApp message can link straight to it.
  const type = useSearchParams().get('type')
  const category = type && type in CATEGORIES ? (type as FleetCategory) : null
  const setCategory = (next: FleetCategory | null) => window.history.replaceState(null, '', next ? `${pathname}?type=${next}` : pathname)
  const [showLeased, setShowLeased] = useState(false)
  const [quoting, setQuoting] = useState(false)
  // A machine someone else has reserved since it was picked simply drops off the list.
  const listed = useQuoteList()
  const picked = listed.flatMap((id) => items.find((i) => i.id === id && i.availability === 'AVAILABLE') ?? [])

  const categories = (Object.keys(CATEGORIES) as FleetCategory[]).filter((c) => items.some((i) => i.category === c))
  const inCategory = items.filter((i) => !category || i.category === category)
  const visible = inCategory.filter((i) => showLeased || i.availability === 'AVAILABLE').sort((a, b) => Number(a.availability === 'LEASED') - Number(b.availability === 'LEASED'))
  const leased = inCategory.filter((i) => i.availability === 'LEASED').length

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
        <div role="group" aria-label="Machine type" className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:px-0">
          <button type="button" aria-pressed={!category} onClick={() => setCategory(null)} className="chip">All types</button>
          {categories.map((c) => (
            <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className="chip">{CATEGORIES[c]}</button>
          ))}
        </div>
        {leased > 0 && (
          <label className="flex items-center gap-2.5 font-medium">
            <input type="checkbox" checked={showLeased} onChange={(e) => setShowLeased(e.target.checked)} className="size-5 accent-ink" />
            Show {leased} currently leased
          </label>
        )}
      </div>

      {visible.length === 0 ? (
        <div className="mt-8 bg-fog px-6 py-12 text-center">
          <p className="title text-xl">{category ? `All our ${CATEGORIES[category].toLowerCase()} are out working right now` : 'All our machines are out working right now'}</p>
          <p className="mt-2 text-muted">Each one comes back here once it is home and inspected. <Link href="/#talk" className="link font-semibold text-ink">Ask us when one is due</Link></p>
        </div>
      ) : (
        <ul className="mt-8 grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((item) => {
            const available = item.availability === 'AVAILABLE'
            const onList = picked.includes(item)
            return (
              <li key={item.id} className="flex flex-col bg-white">
                <div className="relative flex h-52 items-end justify-center overflow-hidden border-b-4 border-ink bg-fog px-6">
                  {item.imageUrl ? (
                    // Staff can paste a photo address from any host, which next/image would reject.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.imageUrl} alt={item.name} loading="lazy" className={`absolute inset-0 size-full object-cover ${available ? '' : 'grayscale'}`} />
                  ) : (
                    <Machine category={item.category} className={`max-h-40 w-full ${available ? 'machine-on-fog' : 'machine-idle'}`} />
                  )}
                  <span className="absolute top-3 left-3">
                    <Pill className={available ? 'border-emerald bg-emerald text-white' : 'border-muted bg-white text-muted'}>{available ? 'Available' : 'Currently leased'}</Pill>
                  </span>
                </div>
                <div className="flex grow flex-col p-5">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="title text-xl">{item.name}</h3>
                    <span className="plate mt-0.5 text-sm">{item.registrationOrAssetCode}</span>
                  </div>
                  <dl className="mt-4 grid grid-cols-2 gap-x-5 gap-y-2 text-[0.9375rem]">
                    {Object.entries(item.specs).map(([label, value]) => (
                      <div key={label}>
                        <dt className="text-sm text-muted">{label}</dt>
                        <dd className="font-medium">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="mt-auto pt-6">
                    <p className="tabular"><span className="title text-2xl">{kes(item.monthlyRateKes)}</span> <span className="text-muted">a month</span></p>
                    {item.estimatedMobilizationKes > 0 && <p className="tabular text-[0.9375rem] text-muted">Transport to site from {kes(item.estimatedMobilizationKes)}</p>}
                    {available ? (
                      <div className="mt-4 grid grid-cols-[1fr_auto] gap-2">
                        <button type="button" onClick={() => {
                          quoteList.add(item.id)
                          setQuoting(true)
                        }} className="btn btn-primary">Request quote<span className="sr-only"> for {item.name}, {item.registrationOrAssetCode}</span></button>
                        <button type="button" aria-pressed={onList} onClick={() => (onList ? quoteList.remove(item.id) : quoteList.add(item.id))} className={`btn w-32 px-2 ${onList ? 'btn-dark' : 'btn-plain'}`}>{onList ? 'On your list' : 'Add to list'}<span className="sr-only">: {item.name}, {item.registrationOrAssetCode}</span></button>
                      </div>
                    ) : (
                      <p className="mt-4 flex min-h-11 items-center justify-center bg-fog font-semibold text-muted">On lease</p>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {picked.length > 0 && (
        // Stays in view at the bottom while the visitor keeps browsing.
        <div role="region" aria-label="Your quote list" className="sticky bottom-0 z-10 -mx-4 mt-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 bg-ink px-4 py-3 text-white sm:mx-0 sm:px-6">
          <p className="min-w-0">
            <span className="font-semibold">{picked.length} <span className="hidden sm:inline">{picked.length === 1 ? 'machine ' : 'machines '}</span>on your list</span>
            <span className="hidden text-faint lg:inline"> {picked.map((i) => i.name).join(', ')}</span>
          </p>
          <div className="flex items-center gap-5">
            <button type="button" onClick={() => quoteList.clear()} className="link font-semibold text-faint">Clear</button>
            <button type="button" onClick={() => setQuoting(true)} className="btn btn-primary">Get one quote</button>
          </div>
        </div>
      )}

      {quoting && (
        <QuoteDialog
          machines={picked}
          terms={terms}
          onClose={() => {
            setQuoting(false)
            router.refresh()
          }}
        />
      )}
    </>
  )
}
