const ITEMS = [
  'Last-Mile Delivery',
  'Freight Forwarding',
  'Same-Day Courier',
  'Warehousing & Fulfillment',
  'Regional Distribution',
  'Temperature-Controlled Freight',
]

export default function Ticker() {
  return (
    <div className="overflow-hidden py-3 bg-[var(--color-amber)]">
      <div className="flex gap-16 whitespace-nowrap animate-marquee">
        {Array(3)
          .fill(null)
          .map((_, i) =>
            ITEMS.map((item) => (
              <span
                key={`${i}-${item}`}
                className="font-display text-xs uppercase font-bold tracking-widest text-[var(--color-navy)]"
              >
                {item} &nbsp; ✕ &nbsp;
              </span>
            )),
          )}
      </div>
    </div>
  )
}
