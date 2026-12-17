'use client'

import { useState } from 'react'
import Machine from '@/components/ui/Machine'
import type { CatalogItem } from '@/lib/types'

/** The machine's own photo, cropped to the same shape on every card. The drawing stands in until there is one, or if it fails to load. */
export default function MachinePhoto({ item }: { item: CatalogItem }) {
  const [failed, setFailed] = useState(false)
  const available = item.availability === 'AVAILABLE'
  return (
    <div className="relative flex aspect-[16/10] items-end justify-center overflow-hidden border-b-4 border-ink bg-fog px-6">
      {item.imageUrl && !failed ? (
        // Staff can paste a photo address from any host, which next/image would reject.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={item.imageUrl}
          alt={item.name}
          loading="lazy"
          // It may have failed before this code was ready to hear about it.
          ref={(img) => {
            if (img?.complete && img.naturalWidth === 0) setFailed(true)
          }}
          onError={() => setFailed(true)}
          className={`absolute inset-0 size-full object-cover ${available ? '' : 'grayscale'}`}
        />
      ) : (
        <Machine category={item.category} className={`max-h-[78%] w-full ${available ? 'machine-on-fog' : 'machine-idle'}`} />
      )}
    </div>
  )
}
