import Link from 'next/link'
import { Fragment, type ReactNode } from 'react'
import { Facts, Ledger, LedgerRow } from '@/components/ui/Ledger'
import Machine from '@/components/ui/Machine'
import Notice from '@/components/ui/Notice'
import { EarlierVersions, Figures, WhatChanged } from '@/components/ui/QuoteVersions'
import StatusPill from '@/components/ui/StatusPill'
import { capitalise, clientNames, date, dateTime, days, hireLength, kes, meter, months, percent } from '@/lib/format'
import type { Business, FullBooking, LimitedBooking, NextPayment, PaymentInstructions, PublicRevision, TrackedBooking, TrackedMachine } from '@/lib/types'
import BookingDocument, { documentName } from './BookingDocument'
import BookingMessages from './BookingMessages'
import BookingProgress from './BookingProgress'
import { breakdownText } from './breakdownText'
import PrintButton from './PrintButton'
import QuoteDecision from './QuoteDecision'
import TermsDocument from './TermsDocument'
import TrackForm from './TrackForm'

function nextStep(b: FullBooking): ReactNode {
  const one = b.machines.length === 1
  const machine = one ? 'the machine' : 'your machines'
  const next = b.nextPayment
  const payment = next && <> {next.late ? <>A payment of <strong>{kes(next.amountKes)}</strong> was due on {date(next.dueDate)}. If you have already paid, thank you, and please send us the receipt code.</> : <>Your next payment is <strong>{kes(next.amountKes)}</strong> by {date(next.dueDate)}.</>}</>
  switch (b.status) {
    case 'PENDING_REVIEW':
      return `We are working out delivery to your site. Your quote will arrive by ${b.smsUpdates ? 'email and SMS' : 'email'}, and there is nothing to pay yet. We reserve ${machine} once you are happy with the price.`
    case 'QUOTED':
      if (b.quoteOutdated) return <>We are updating your quote, because {one ? 'the machine on it' : 'a machine on it'} has changed. We will write to you as soon as the new version is here. There is nothing to accept or pay until then.</>
      if (b.accepted) return <><strong>Thank you for accepting our quote.</strong> We are checking {machine} one last time. Once {one ? 'it is' : 'they are'} reserved for you, we will send you the payment details. There is nothing to pay yet.</>
      if (b.revisions.some((r) => r.accepted)) return <>Your quote has changed since you accepted it, so we need your answer again. Please look at the new version below.</>
      return `Your quote is ready. Take your time with it. When you are happy with the price, accept it below, send us your LPO or call us, and we will reserve ${machine} for you.`
    case 'APPROVED':
      return (
        <>
          {one ? 'The machine is' : `All ${b.machines.length} machines are`} reserved for you{b.holdExpiresAt && <> until <strong>{dateTime(b.holdExpiresAt)}</strong></>}. Pay <strong>{kes(Math.max(0, b.quote!.upfrontDue - b.amountPaid))}</strong> to keep {one ? 'it' : 'them'}. If you need more time, please call us before then.
        </>
      )
    case 'PAID':
      return `Thank you. Your payment is confirmed. We will call you to agree ${one ? 'a delivery time' : 'a delivery time for each machine'}. On the day, please have your licensed operator there, and someone who can check the machine with us and sign for it.`
    case 'ACTIVE': {
      const broken = b.machines.filter((m) => m.breakdowns.some((log) => !log.resolvedAt))
      if (broken.length) return <>We are working on the {broken.map((m) => m.name).join(' and the ')}. Please keep {broken.length === 1 ? 'it' : 'them'} switched off until we tell you it is safe. We will write to you as soon as it is sorted out.{payment}</>
      return <>{one ? <>Your lease is running and ends on <strong>{date(b.machines[0].endDate)}</strong>.</> : <>{b.machines.filter((m) => m.itemStatus === 'ON_SITE').length} of your {b.machines.length} machines are on site. Each one has its own end date below.</>} Please grease {one ? 'the machine and check its' : 'them and check their'} fluids every working day, and call us if anything does not look right.{payment}</>
    }
    case 'OVERDUE': {
      const late = b.machines.filter((m) => m.overdue)
      return <>{late.length === 1 ? <>The lease on the {late[0].name} ended on <strong>{date(late[0].endDate)}</strong> and it has not been returned.</> : <>{late.length} of your machines have passed their end dates and have not been returned.</>} Please call us today so we can extend the lease or {b.delivery.note ? 'quote you for' : 'arrange'} collection.</>
    }
    case 'COMPLETED':
      return `${one ? 'The machine is' : 'Your machines are all'} back at our yard and everything is closed. Thank you for working with us.`
    case 'REJECTED':
      return <>We are sorry that we could not offer this lease. {b.closureReason}</>
    case 'CANCELLED':
      return b.declinedByClient ? <>You declined this quote. Thank you for telling us why: “{b.closureReason}” If things change, we would be glad to quote again.</> : <>This booking was cancelled. {b.closureReason}</>
  }
}

/** Where one machine is, in a few words. */
function whereabouts(m: TrackedMachine): ReactNode {
  const term = `${hireLength(m)} from ${date(m.startDate)}`
  switch (m.itemStatus) {
    case 'RESERVED':
      return <>Reserved for you. {term}</>
    case 'ON_SITE':
      return m.overdue ? <span className="font-semibold text-red">Was due back on {date(m.endDate)}</span> : <><span className="font-semibold text-emerald">On site</span> until {date(m.endDate)}</>
    case 'RETURNED':
      return <>Returned on {date(m.returnedAt)}</>
    default:
      return term
  }
}

function Machines({ machines }: { machines: TrackedMachine[] }) {
  return (
    <ul className="tabular">
      {machines.map((m) => (
        <li key={m.id} className="flex gap-4 border-t border-line py-4 first:border-t-0 first:pt-0 last:pb-0">
          <div className="flex h-16 w-24 flex-none items-end justify-center border-b-2 border-ink bg-fog px-2"><Machine category={m.category} className="machine-on-fog max-h-12 w-full" /></div>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="font-semibold">{m.name}</span><span className="plate text-xs">{m.registrationOrAssetCode}</span></p>
            <p className="mt-1 text-[0.9375rem]">{whereabouts(m)}</p>
            {m.paidThroughDate && <p className="text-[0.9375rem] text-muted">{m.paidMonths >= (m.duration ?? m.durationMonths) ? 'Fully paid' : `Paid through ${date(m.paidThroughDate)}`}</p>}
            {m.earlierUnits.map((u) => <p key={u.to} className="text-[0.9375rem] text-muted">Replaced {u.name}, {u.registrationOrAssetCode}, on {date(u.to)}</p>)}
            {m.breakdowns.map((log) => <p key={log.id} className={`text-[0.9375rem] ${log.resolvedAt ? 'text-muted' : 'font-semibold text-amber-text'}`}>{breakdownText(log)}</p>)}
            {m.startMeterReading !== null && <p className="text-[0.9375rem] text-muted">Meter at delivery {meter(m.startMeterReading, m.meterUnit)}{m.endMeterReading !== null && <>, at return {meter(m.endMeterReading, m.meterUnit)}</>}</p>}
          </div>
        </li>
      ))}
    </ul>
  )
}

function HowToPay({ pay, due, delivery, next, reserved, several, upfrontBasis }: { pay: PaymentInstructions; due: number; delivery: string; next: NextPayment | null; reserved: boolean; several: boolean; upfrontBasis: string }) {
  const { phone, email } = pay.contact
  return (
    <section className="bg-white p-5 sm:p-7">
      <h2 className="title text-xl">How to pay</h2>
      {pay.demoNote && <Notice className="mt-3" tone="warning">{pay.demoNote}</Notice>}
      {due > 0 && <p className="mt-1 text-muted">Pay <strong className="tabular text-ink">{kes(due)}</strong> ({upfrontBasis} plus {delivery}{several && ', for all your machines together'}) before delivery.{!reserved && ` To keep your money safe, please pay only after we confirm that ${several ? 'your machines are' : 'the machine is'} reserved for you.`}</p>}
      {next && <p className="mt-1 text-muted">{next.late ? 'Due since' : 'Your next payment is due by'} {date(next.dueDate)}: <strong className="tabular text-ink">{kes(next.amountKes)}</strong>.</p>}
      {!pay.mpesa && !pay.bank && (
        <Notice className="mt-4" tone="warning">
          We will send you our payment details{phone || email ? <>, or contact us on {[phone, email].filter(Boolean).join(' or ')}</> : null}. To keep your money safe, please do not pay anyone until you have them from us.
        </Notice>
      )}
      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        {pay.mpesa && (
          <div>
            <h3 className="font-bold">M-Pesa Paybill</h3>
            <Ledger><LedgerRow label="Business number" value={pay.mpesa.paybill} /><LedgerRow label="Account number" value={pay.accountReference} /></Ledger>
            <p className="mt-1 text-sm text-muted">{pay.mpesa.limitNote}</p>
          </div>
        )}
        {pay.bank && (
          <div>
            <h3 className="font-bold">Bank transfer (EFT or RTGS)</h3>
            <Ledger>
              {pay.bank.bankName && <LedgerRow label="Bank" value={[pay.bank.bankName, pay.bank.branch].filter(Boolean).join(', ')} />}
              <LedgerRow label="Account name" value={pay.bank.accountName} />
              <LedgerRow label="Account number" value={pay.bank.accountNumber} />
              {pay.bank.swift && <LedgerRow label="SWIFT code" value={pay.bank.swift} />}
              <LedgerRow label="Payment reference" value={pay.accountReference} />
            </Ledger>
          </div>
        )}
      </div>
    </section>
  )
}

function Limited({ booking }: { booking: LimitedBooking }) {
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_24rem]">
      <div className="space-y-8 bg-white p-5 sm:p-7">
        <ul className="title space-y-1 text-xl">{booking.machines.map((m, i) => <li key={i}>{m.name}</li>)}</ul>
        <BookingProgress status={booking.status} />
      </div>
      <div className="bg-white p-5 sm:p-7">
        <h2 className="title mb-1 text-xl">Is this your booking?</h2>
        <p className="mb-4 text-muted">To keep your details private, please confirm your phone or email to see the rest.</p>
        <TrackForm referenceCode={booking.referenceCode} />
      </div>
    </div>
  )
}

const answered = ({ accepted }: PublicRevision) => accepted && `${accepted.online ? 'You accepted it here' : 'You accepted it by phone or LPO'} on ${dateTime(accepted.at)}.${accepted.endedAt ? ' That no longer counts, because the quote has changed since.' : ''}`

function Full({ booking: b, business, trackingKey }: { booking: FullBooking; business: Business; trackingKey: string }) {
  const client = clientNames(b)
  const closed = b.status === 'REJECTED' || b.status === 'CANCELLED'
  const several = b.machines.length > 1
  const balance = (b.quote?.total ?? 0) - b.amountPaid
  const version = b.revisions.at(-1)
  const earlier = b.revisions.slice(0, -1)
  return (
    <div className="space-y-6">
      <div className="bg-white p-5 sm:p-7">
        <BookingProgress status={b.status} />
        <Notice tone={b.status === 'OVERDUE' ? 'error' : b.status === 'APPROVED' ? 'warning' : b.status === 'ACTIVE' || b.status === 'PAID' ? 'success' : 'info'} className={closed ? '' : 'mt-6'}>{nextStep(b)}</Notice>
        {b.status === 'QUOTED' && version && (
          <>
            {(version.note || version.changes.length > 0) && (
              <section aria-labelledby="what-changed" className="mt-6">
                <h2 id="what-changed" className="title text-xl">{version.number === 1 ? 'A note from our team' : `What changed in version ${version.number}`}</h2>
                <WhatChanged note={version.note} changes={version.changes} className="mt-2 max-w-[70ch]" />
              </section>
            )}
            {/* Starts afresh with each version and each answer. */}
            <QuoteDecision key={`${version.number}-${b.accepted}-${b.quoteOutdated}`} referenceCode={b.referenceCode} trackingKey={trackingKey} revision={version.number} total={version.snapshot.total} withVat={version.snapshot.vatRate !== null} hasKraPin={b.hasKraPin} accepted={b.accepted} canAccept={!b.quoteOutdated} business={business} />
          </>
        )}
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section className="bg-white p-5 sm:p-7">
          <h2 className="title mb-5 text-xl">{several ? `Your ${b.machines.length} machines` : 'Your machine'}</h2>
          <Machines machines={b.machines} />
          <Facts className="mt-6 border-t-2 border-ink pt-5" items={[['Client', client.contact ? `${client.contact}, ${client.main}` : client.main], ['Delivery site', b.siteLocation]]} />
        </section>

        <section className="bg-white p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="title text-xl">{b.quote ? 'Your quote' : 'Estimate'}</h2>
            {b.quote && !b.quoteOutdated && <PrintButton fileName={`${b.referenceCode} ${documentName(b)}`} />}
          </div>
          {version && <p className="mt-1 text-[0.9375rem] text-muted">Version {version.number}, sent {dateTime(version.sentAt)}.{version.accepted && !version.accepted.endedAt && <span className="text-emerald"> {answered(version)}</span>}{b.quoteOutdated ? ' We are replacing this one.' : b.quote && b.quote.total !== version.snapshot.total && ' The total below includes what has changed on your booking since.'}</p>}
          {/* The machines have moved on, so show the old version as it was sent rather than a mix of both. */}
          {b.quoteOutdated && version ? <div className="mt-2"><Figures snapshot={version.snapshot} /></div> : <Ledger className="mt-2">
            {b.machines.map((m) => (
              <Fragment key={m.id}>
                <LedgerRow
                  label={
                    <>
                      {several && <span className="block font-semibold text-ink">{m.name}</span>}
                      {m.leaseUnit === 'DAYS'
                        ? <>{days(m.duration)} × {kes(m.dailyRate ?? 0)}{m.monthlyCapApplied && <span className="ml-1.5 font-semibold text-emerald">(monthly cap applied)</span>}</>
                        : <>{months(m.duration ?? m.durationMonths)} × {kes(m.monthlyRate)}</>}
                    </>
                  }
                  value={kes(m.hireSubtotal)}
                />
                {several && m.mobilizationFee !== null && <LedgerRow label={`${m.deliveryLabel}, ${m.registrationOrAssetCode}`} value={kes(m.mobilizationFee)} />}
              </Fragment>
            ))}
            {(!several || !b.quote) && <LedgerRow label={`${several ? capitalise(b.delivery.term) : b.machines[0].deliveryLabel} to your site`} value={b.quote ? kes(b.quote.mobilization) : 'To be confirmed'} />}
            {b.quote && b.quote.replacementTransport > 0 && <LedgerRow label="Transport for a replacement machine" value={kes(b.quote.replacementTransport)} />}
            {b.quote && b.quote.credits > 0 && <LedgerRow label="Credit for days lost to breakdowns" value={`−\u00a0${kes(b.quote.credits)}`} />}
            {b.quote && <LedgerRow label={b.quote.vatRate === null ? 'VAT' : `VAT (${percent(b.quote.vatRate)})`} value={b.quote.vatAmount === null ? 'Not applied' : kes(b.quote.vatAmount)} />}
            {b.quote && <LedgerRow strong label="Total" value={kes(b.quote.total)} />}
          </Ledger>}
          {!closed && b.status !== 'COMPLETED' && b.delivery.note && <p className="mt-2 text-sm text-muted">{b.delivery.note}</p>}
          {b.payments.length > 0 && b.quote && (
            <>
              <h3 className="mt-6 font-bold">Payments received</h3>
              <Ledger className="mt-1">
                {b.payments.map((p) => <LedgerRow key={p.reference} label={`${date(p.date)}, ${p.reference}`} value={kes(p.amountKes)} />)}
                <LedgerRow strong label={balance < 0 ? 'Paid above the total' : 'Balance'} value={kes(Math.abs(balance))} />
              </Ledger>
            </>
          )}
          {version && b.status !== 'QUOTED' && version.number > 1 && (version.note || version.changes.length > 0) && (
            <details className="mt-6"><summary className="font-bold">What changed in version {version.number}</summary><WhatChanged note={version.note} changes={version.changes} className="mt-2 text-[0.9375rem]" /></details>
          )}
          {earlier.length > 0 && (
            <>
              <h3 className="mt-6 mb-2 font-bold">Earlier versions</h3>
              <EarlierVersions versions={earlier} about={answered} />
            </>
          )}
        </section>
      </div>

      {b.paymentInstructions && b.quote && !b.quoteOutdated && balance > 0 && (
        <HowToPay
          pay={b.paymentInstructions}
          delivery={b.delivery.term}
          due={b.nextPayment ? 0 : Math.max(0, b.quote.upfrontDue - b.amountPaid)}
          next={b.nextPayment}
          reserved={b.status !== 'QUOTED'}
          several={several}
          upfrontBasis={
            b.machines.every((m) => m.leaseUnit === 'DAYS')
              ? '100% upfront: full hire'
              : b.machines.every((m) => m.leaseUnit !== 'DAYS')
                ? 'first month'
                : 'upfront payment'
          }
        />
      )}

      <BookingMessages referenceCode={b.referenceCode} trackingKey={trackingKey} messages={b.messages} business={business} />

      <details className="group bg-white p-5 sm:p-7" open={b.status === 'QUOTED'}>
        <summary className="title text-xl">Dry-Lease Agreement</summary>
        {b.termsAcceptedAt && <p className="mt-2 text-emerald">You accepted {b.terms ? 'these terms' : 'our agreement'} on {dateTime(b.termsAcceptedAt)}.</p>}
        {b.terms ? <div className="mt-5"><TermsDocument terms={b.terms} headingLevel="h3" /></div> : (
          <Notice className="mt-5" tone="warning">
            {b.termsVersion ? `The text of the agreement on this booking, version ${b.termsVersion}, is not available here.` : 'No agreement version is recorded for this booking, so we cannot show its text here.'} Please ask us for a copy. The terms on our website today may be different.
          </Notice>
        )}
      </details>
    </div>
  )
}

export default function BookingView({ booking, business, trackingKey }: { booking: TrackedBooking; business: Business; trackingKey: string }) {
  return (
    <>
      <div className="print:hidden">
        <div className="mb-8 flex flex-wrap items-center gap-x-5 gap-y-3">
          <h1 className="display tabular text-3xl sm:text-5xl">{booking.referenceCode}</h1>
          <StatusPill status={booking.status} />
        </div>
        {booking.access === 'full' ? <Full booking={booking} business={business} trackingKey={trackingKey} /> : <Limited booking={booking} />}
        <p className="mt-10"><Link href="/fleet" className="link font-semibold">See the rest of the fleet</Link></p>
      </div>
      {booking.access === 'full' && <BookingDocument booking={booking} business={business} />}
    </>
  )
}
