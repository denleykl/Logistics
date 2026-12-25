import { capitalise, date, dateTime, hireLength, kes, percent } from '@/lib/format'
import type { Business, FullBooking, TrackedMachine } from '@/lib/types'
import { breakdownText } from './breakdownText'
import Wordmark from './Wordmark'

/** What the printed page is, judged from how far the booking has got. */
export function documentName(b: FullBooking) {
  if (b.status === 'REJECTED' || b.status === 'CANCELLED' || !b.quote || b.quoteOutdated) return 'Booking summary'
  return b.payments.length ? 'Payment receipt' : 'Quotation'
}

function dates(m: TrackedMachine) {
  if (m.activatedAt) return `${date(m.activatedAt)} to ${date(m.returnedAt ?? m.endDate)}`
  return `${hireLength(m)} from ${date(m.startDate)}`
}

/** The A4 version of a booking. Hidden on screen, and the only thing that prints. */
export default function BookingDocument({ booking: b, business }: { booking: FullBooking; business: Business }) {
  const { quote, paymentInstructions: pay } = b
  const balance = quote ? quote.total - b.amountPaid : 0
  const dueNow = quote ? Math.max(0, quote.upfrontDue - b.amountPaid) : 0
  const delivery = capitalise(b.delivery.term)
  const closed = b.status === 'REJECTED' || b.status === 'CANCELLED'
  const changes = b.machines.flatMap((m) => [
    ...m.earlierUnits.map((u) => ({ key: `${m.id}-${u.to}`, at: u.to, text: `${m.registrationOrAssetCode}: in place of ${u.name}, ${u.registrationOrAssetCode}, on site ${date(u.from)} to ${date(u.to)}` })),
    ...m.breakdowns.map((log) => ({ key: log.id, at: log.reportedAt, text: `${m.registrationOrAssetCode}: ${breakdownText(log)}` })),
  ]).sort((x, y) => x.at.localeCompare(y.at))
  const showPayment = pay && (pay.mpesa || pay.bank) && balance > 0 && !b.quoteOutdated
  return (
    <article className="print-document tabular hidden print:block">
      <header className="flex items-start justify-between gap-8 border-b-4 border-amber pb-5">
        <div>
          <Wordmark />
          <p className="mt-2">{[business.yard, business.phone, business.email].filter(Boolean).map((line) => <span key={line} className="block">{line}</span>)}</p>
        </div>
        <div className="text-right">
          <p className="title text-2xl">{documentName(b)}</p>
          <p className="font-bold">{b.referenceCode}</p>
          <p>{b.quotedAt ? `Quoted ${date(b.quotedAt)}${b.revisions.length > 1 ? `, version ${b.revisions.length}` : ''}` : `Requested ${date(b.createdAt)}`}</p>
        </div>
      </header>

      <dl className="my-6 grid grid-cols-3 gap-6">
        <div><dt className="text-muted">Prepared for</dt><dd className="font-semibold">{b.companyName}</dd>{b.clientName !== b.companyName && <dd>{b.clientName}</dd>}</div>
        <div><dt className="text-muted">Delivery site</dt><dd className="font-semibold">{b.siteLocation}</dd></div>
        <div><dt className="text-muted">Hire terms</dt><dd className="font-semibold">Dry lease: machine only</dd><dd>Servicing and insurance included. Operator and fuel by the client.</dd></div>
      </dl>
      {closed && <p className="mb-6 border-l-4 border-red pl-3 font-semibold">{b.declinedByClient ? 'The client declined this quote.' : b.status === 'CANCELLED' ? 'This booking was cancelled.' : 'This request was declined.'} {b.closureReason}</p>}

      <table className="w-full">
        <thead><tr><th>Machine</th><th>Lease</th><th>Rate</th><th>Rental</th><th>{delivery}</th></tr></thead>
        <tbody>
          {b.machines.map((m) => (
            <tr key={m.id}>
              <td><span className="font-semibold">{m.name}</span><br />{m.registrationOrAssetCode}</td>
              <td>{dates(m)}{m.paidThroughDate && <><br /><span className="text-muted">{m.paidMonths >= (m.duration ?? m.durationMonths) ? 'Fully paid' : `Paid through ${date(m.paidThroughDate)}`}</span></>}</td>
              <td>{m.leaseUnit === 'DAYS' ? `${kes(m.dailyRate ?? 0)} / day` : `${kes(m.monthlyRate)} / mo`}</td>
              <td>{kes(m.hireSubtotal)}<br /><span className="text-muted">{hireLength(m)}{m.monthlyCapApplied && ' (monthly cap)'}</span></td>
              <td>{m.mobilizationFee === null ? 'To be confirmed' : kes(m.mobilizationFee)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {quote && (
        <dl className="print-totals">
          <div><dt>Rental</dt><dd>{kes(quote.rental)}</dd></div>
          <div><dt>{delivery} (mobilization)</dt><dd>{kes(quote.mobilization)}</dd></div>
          {quote.replacementTransport > 0 && <div><dt>Transport for a replacement machine</dt><dd>{kes(quote.replacementTransport)}</dd></div>}
          {quote.credits > 0 && <div><dt>Credit for days lost to breakdowns</dt><dd>−{'\u00a0'}{kes(quote.credits)}</dd></div>}
          {quote.vatRate !== null && quote.vatAmount !== null && <div><dt>VAT ({percent(quote.vatRate)})</dt><dd>{kes(quote.vatAmount)}</dd></div>}
          <div className="strong"><dt>Total</dt><dd>{kes(quote.total)}</dd></div>
          {b.payments.map((p) => <div key={p.reference}><dt>Received {date(p.date)}, {p.reference}</dt><dd>−{'\u00a0'}{kes(p.amountKes)}</dd></div>)}
          {b.payments.length > 0 && <div className="strong"><dt>{balance < 0 ? 'Paid above the total' : 'Balance'}</dt><dd>{kes(Math.abs(balance))}</dd></div>}
          {b.nextPayment && <div><dt>{b.nextPayment.late ? 'Due since' : 'Next payment, due by'} {date(b.nextPayment.dueDate)}</dt><dd>{kes(b.nextPayment.amountKes)}</dd></div>}
          {dueNow > 0 && !b.nextPayment && !closed && (
            <div>
              <dt>
                Due before delivery (
                {b.machines.every((m) => m.leaseUnit === 'DAYS')
                  ? `100% upfront: full hire + ${b.delivery.term}`
                  : b.machines.every((m) => m.leaseUnit !== 'DAYS')
                    ? `first month + ${b.delivery.term}`
                    : `upfront + ${b.delivery.term}`}
                )
              </dt>
              <dd>{kes(dueNow)}</dd>
            </div>
          )}
        </dl>
      )}

      {changes.length > 0 && (
        <section className="mt-7">
          <h2 className="font-bold">Breakdowns and replacements</h2>
          {changes.map((c) => <p key={c.key}>{c.text}</p>)}
        </section>
      )}

      {showPayment && (
        <section className="mt-7">
          <h2 className="font-bold">How to pay</h2>
          {pay.demoNote && <p className="font-semibold">{pay.demoNote}</p>}
          {b.status === 'QUOTED' && <p>Please pay only after we confirm that your {b.machines.length === 1 ? 'machine is' : 'machines are'} reserved for you.</p>}
          {pay.mpesa && <p>M-Pesa Paybill {pay.mpesa.paybill}, account number {pay.accountReference}</p>}
          {pay.bank && <p>{[pay.bank.bankName, pay.bank.branch].filter(Boolean).join(', ') || 'Bank transfer'}: {pay.bank.accountName}, account {pay.bank.accountNumber}{pay.bank.swift && `, SWIFT ${pay.bank.swift}`}, reference {pay.accountReference}</p>}
        </section>
      )}

      <footer className="mt-8 border-t border-line pt-3 text-muted">
        <p>{!b.termsVersion ? 'No agreement version is recorded for this booking.' : b.termsAcceptedAt ? `Dry-Lease Agreement ${b.termsVersion}, accepted by the client on ${dateTime(b.termsAcceptedAt)}.` : `Dry-Lease Agreement ${b.termsVersion} applies.`} This document is not a tax invoice.</p>
        {!closed && b.delivery.note && <p>{b.delivery.note}</p>}
      </footer>
    </article>
  )
}
