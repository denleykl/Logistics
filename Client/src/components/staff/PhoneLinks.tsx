/** The number as a tap-to-call link, with WhatsApp beside it. */
export default function PhoneLinks({ phone }: { phone: string }) {
  const local = phone.startsWith('+254') ? `0${phone.slice(4, 7)} ${phone.slice(7, 10)} ${phone.slice(10)}` : phone
  return (
    <span className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
      <a href={`tel:${phone}`} className="link tabular font-semibold whitespace-nowrap">{local}</a>
      <a href={`https://wa.me/${phone.replace(/\D/g, '')}`} target="_blank" rel="noopener" className="link text-[0.9375rem] text-emerald">WhatsApp</a>
    </span>
  )
}
