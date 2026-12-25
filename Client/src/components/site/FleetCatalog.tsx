'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import Notice from '@/components/ui/Notice'
import { Pill } from '@/components/ui/StatusPill'
import { kes } from '@/lib/format'
import { quoteList, useQuoteList } from '@/lib/quote-list'
import type { CatalogItem, FleetCategory, Site, Terms } from '@/lib/types'
import MachinePhoto from './MachinePhoto'
import QuoteDialog from './QuoteDialog'
import SectionLink from './SectionLink'

export default function FleetCatalog({ items, terms, site }: { items: CatalogItem[]; terms: Terms; site: Site }) {
  const { machineTypes } = site.labels
  const router = useRouter()
  const pathname = usePathname()
  // The category lives in the address, so the homepage, an advert or a WhatsApp message can link straight to it.
  // Links shared before it was renamed use ?type=.
  const search = useSearchParams()
  const wanted = search.get('category') ?? search.get('type')
  const category = wanted && wanted in machineTypes ? (wanted as FleetCategory) : null
  const setCategory = (next: FleetCategory | null) => window.history.replaceState(null, '', next ? `${pathname}?category=${next}` : pathname)
  const [showLeased, setShowLeased] = useState(false)
  const [quoting, setQuoting] = useState(false)
  const listed = useQuoteList()
  const picked = listed.flatMap(({ id }) => items.find((i) => i.id === id && i.availability === 'AVAILABLE') ?? [])
  // Reserved by someone else, or taken out of service, since it was picked.
  const gone = listed.filter(({ id }) => !picked.some((i) => i.id === id))
  const goneNames = gone.map(({ id, name }) => items.find((i) => i.id === id)?.name || name || 'a machine you picked')
  const goneRef = useRef<HTMLDivElement>(null)
  // The form says it itself while it is open.
  const goneKey = quoting && picked.length ? '' : gone.map((p) => p.id).join()
  useEffect(() => {
    if (goneKey) goneRef.current?.scrollIntoView({ block: 'nearest' })
  }, [goneKey])

  const categories = (Object.keys(machineTypes) as FleetCategory[]).filter((c) => items.some((i) => i.category === c))
  const inCategory = items.filter((i) => !category || i.category === category)
  const visible = inCategory.filter((i) => showLeased || i.availability === 'AVAILABLE').sort((a, b) => Number(a.availability === 'LEASED') - Number(b.availability === 'LEASED'))
  const leased = inCategory.filter((i) => i.availability === 'LEASED').length

  return (
    <>
      {goneKey && (
        <div ref={goneRef} role="status" className="mb-6 scroll-mt-24">
          <Notice tone="warning">
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
              <p className="min-w-0 flex-[1_1_20rem]"><strong>{goneNames.join(' and ')}</strong> {gone.length === 1 ? 'is' : 'are'} no longer available, so we took {gone.length === 1 ? 'it' : 'them'} off your list. {picked.length > 0 ? 'The rest of your list is still here.' : 'Please choose another, or ask us for a callback and we will help you find one.'}</p>
              <button type="button" onClick={() => quoteList.remove(...gone.map((p) => p.id))} className="link font-semibold">Dismiss</button>
            </div>
          </Notice>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
        <div role="group" aria-label="Machine type" className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:px-0">
          <button type="button" aria-pressed={!category} onClick={() => setCategory(null)} className="chip">All types</button>
          {categories.map((c) => (
            <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className="chip">{machineTypes[c]}</button>
          ))}
        </div>
        {leased > 0 && (
          <label className="flex items-center gap-2.5 font-medium">
            <input type="checkbox" checked={showLeased} onChange={(e) => setShowLeased(e.target.checked)} className="size-5 accent-ink" />
            Include currently hired machines ({leased})
          </label>
        )}
      </div>

      {visible.length === 0 ? (
        <div className="mt-8 bg-fog px-6 py-12 text-center">
          <p className="title text-xl">{category ? `All our ${machineTypes[category].toLowerCase()} are out working right now` : 'All our machines are out working right now'}</p>
          <p className="mt-2 text-muted">Each one comes back here once it is home and inspected. <SectionLink section="callback" className="link font-semibold text-ink">Ask us when one is due</SectionLink></p>
        </div>
      ) : (
        <ul className="mt-8 grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((item) => {
            const available = item.availability === 'AVAILABLE'
            const onList = picked.includes(item)
            return (
              <li key={item.id} className="flex flex-col bg-white">
                <div className="relative">
                  <MachinePhoto item={item} />
                  <span className="absolute top-3 left-3">
                    <Pill className={available ? 'border-emerald bg-emerald text-white' : 'border-muted bg-white text-muted'}>{available ? 'Available' : 'Currently hired'}</Pill>
                  </span>
                </div>
                <div className="flex grow flex-col p-5">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="title text-xl">{item.name}</h3>
                    <span className="plate mt-0.5 text-sm">{item.registrationOrAssetCode}</span>
                  </div>
                  <p className="tabular mt-2">
                    <span className="title text-2xl">{kes(item.monthlyRateKes)}</span> <span className="text-muted">/ month</span>
                    {item.dailyRateKes !== null && (
                      <>
                        <span className="mx-2 text-muted">·</span>
                        <span className="title text-xl">{kes(item.dailyRateKes)}</span> <span className="text-muted">/ day</span>
                      </>
                    )}
                    <span className="block text-sm text-muted">Before VAT</span>
                  </p>
                  {item.estimatedMobilizationKes > 0 && <p className="tabular text-[0.9375rem]">{item.deliveryLabel} from {kes(item.estimatedMobilizationKes)}</p>}
                  <dl className="mt-4 grid grid-cols-2 border-t border-line pt-4 gap-x-5 gap-y-2 text-[0.9375rem]">
                    {Object.entries(item.specs).map(([label, value]) => (
                      <div key={label}>
                        <dt className="text-sm text-muted">{label}</dt>
                        <dd className="font-medium">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  {item.attachments && <p className="mt-3 text-[0.9375rem]"><span className="block text-sm text-muted">Attachments</span><span className="font-medium">{item.attachments}</span></p>}
                  {item.specSheet && <p className="mt-3 text-[0.9375rem]"><a href={item.specSheet} target="_blank" rel="noopener" className="link font-semibold">Spec sheet<span className="sr-only"> for {item.name}, {item.registrationOrAssetCode}</span></a></p>}
                  <div className="mt-auto pt-5">
                    {available ? (
                      <div className="grid grid-cols-[1fr_auto] gap-2">
                        <button type="button" onClick={() => {
                          quoteList.add(item)
                          setQuoting(true)
                        }} className="btn btn-primary">Request quote<span className="sr-only"> for {item.name}, {item.registrationOrAssetCode}</span></button>
                        <button type="button" aria-pressed={onList} onClick={() => (onList ? quoteList.remove(item.id) : quoteList.add(item))} className={`btn w-32 px-2 ${onList ? 'btn-dark' : 'btn-plain'}`}>{onList ? 'On your list' : 'Add to list'}<span className="sr-only">: {item.name}, {item.registrationOrAssetCode}</span></button>
                      </div>
                    ) : (
                      <p className="flex min-h-11 items-center justify-center bg-fog font-semibold text-muted">On hire</p>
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
          site={site}
          onClose={() => {
            setQuoting(false)
            router.refresh()
          }}
        />
      )}
    </>
  )
}
