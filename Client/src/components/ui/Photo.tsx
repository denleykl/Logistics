'use client'

import { useState } from 'react'

/** A photo from Client/public/showcase/ or from any other site. One that does not load leaves no broken box behind. */
export default function Photo({ src, alt, className = '' }: { src: string; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) return null
  return (
    // The address can be on any host, which next/image would reject.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      // It may have failed before this code was ready to hear about it.
      ref={(img) => {
        if (img?.complete && img.naturalWidth === 0) setFailed(true)
      }}
      onError={() => setFailed(true)}
      className={`aspect-[4/3] w-full bg-fog object-cover ${className}`}
    />
  )
}
