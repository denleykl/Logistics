import Link from 'next/link'
import type { ReactNode } from 'react'
import { Facts, Ledger, LedgerRow } from '@/components/ui/Ledger'
import Machine from '@/components/ui/Machine'
import Notice from '@/components/ui/Notice'
import StatusPill from '@/components/ui/StatusPill'
import { clientNames, date, dateTime, kes, meter, months } from '@/lib/format'
import type { FullBooking, LimitedBooking, PaymentInstructions, TrackedBooking } from '@/lib/types'
import BookingProgress from './BookingProgress'
import TermsDocument from './TermsDocument'
import TrackForm from './TrackForm'

function nextStep(b: FullBooking): ReactNode {
  switch (b.status) {
    case 'PENDING_REVIEW':
      return 'We are checking the site and transport. Your official quote will arrive by email and SMS. The machine is not reserved yet.'
    case 'QUOTED':
      return 'Your quote is ready. To go ahead, reply to our email with your LPO or call us. We then reserve the machine for you.'
    case 'APPROVED':
      return (
        <>
          The machine is reserved for you{b.holdExpiresAt && <> until <strong>{dateTime(b.holdExpiresAt)}</strong></>}. Pay <strong>{kes(Math.max(0, b.quote!.upfrontDue - b.amountPaid))}</strong> to keep it.
        </>
      )
    case 'PAID':
      return 'Payment confirmed. We will call you to agree a delivery time. Please have your licensed operator on site to sign the handover checklist.'
    case 'ACTIVE':
      return <>Your lease is running and ends on <strong>{date(b.endDate)}</strong>. Grease the machine and check its fluids every working day.</>
    case 'OVERDUE':
      return <>This lease ended on <strong>{date(b.endDate)}</strong> and the machine has not been returned. Contact us today to renew it or arrange collection.</>
    case 'COMPLETED':
      return 'The machine is back at our yard and this lease is closed. Thank you.'
    case 'REJECTED':
      return <>We could not offer this lease. {b.closureReason}</>
    case 'CANCELLED':
      return <>This booking was cancelled. {b.closureReason}</>
  }
}

function HowToPay({ pay, due, reserved }: { pay: PaymentInstructions; due: number; reserved: boolean }) {
  const { phone, email } = pay.contact
  return (
    <section className="bg-white p-5 sm:p-7">
      <h2 className="title text-xl">How to pay</h2>
      {due > 0 && <p className="mt-1 text-muted">Pay <strong className="tabular text-ink">{kes(due)}</strong> (month 1 plus transport) before dispatch.{!reserved && ' Please pay only after we confirm that the machine is reserved for you.'}</p>}
      {!pay.mpesa && !pay.bank && (
        <Notice className="mt-4" tone="warning">
          Our finance team will send you payment details{phone || email ? <>, or contact us on {[phone, email].filter(Boolean).join(' or ')}</> : null}. Do not pay anyone until you have them from us.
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
        <p className="title text-xl">{booking.machine.name}</p>
        <BookingProgress status={booking.status} />
      </div>
      <div className="bg-white p-5 sm:p-7">
        <h2 className="title mb-1 text-xl">Is this your booking?</h2>
        <p className="mb-4 text-muted">Confirm a contact detail to see the quote, payments and agreement.</p>
        <TrackForm referenceCode={booking.referenceCode} />
      </div>
    </div>
  )
}

function Full({ booking: b }: { booking: FullBooking }) {
  const client = clientNames(b)
  const closed = b.status === 'REJECTED' || b.status === 'CANCELLED'
  return (
    <div className="space-y-6">
      <div className="bg-white p-5 sm:p-7">
        <BookingProgress status={b.status} />
        <Notice tone={b.status === 'OVERDUE' ? 'error' : b.status === 'APPROVED' ? 'warning' : b.status === 'ACTIVE' || b.status === 'PAID' ? 'success' : 'info'} className={closed ? '' : 'mt-6'}>{nextStep(b)}</Notice>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section className="bg-white p-5 sm:p-7">
          <div className="mb-6 flex h-36 items-end justify-center border-b-4 border-ink bg-fog px-6"><Machine category={b.machine.category} className="machine-on-fog max-h-28 w-full" /></div>
          <div className="mb-5 flex flex-wrap items-center gap-3"><h2 className="title text-xl">{b.machine.name}</h2><span className="plate text-sm">{b.machine.registrationOrAssetCode}</span></div>
          <Facts
            items={[
              ['Client', client.contact ? `${client.contact}, ${client.main}` : client.main],
              ['Delivery site', b.siteLocation],
              ['Duration', months(b.durationMonths)],
              b.activatedAt ? ['Lease dates', `${date(b.activatedAt)} to ${date(b.endDate)}`] : ['Target start', date(b.startDate)],
              ...(b.startMeterReading !== null ? ([['Starting meter', meter(b.startMeterReading, b.machine.meterUnit)]] as [string, ReactNode][]) : []),
              ...(b.endMeterReading !== null ? ([['Closing meter', meter(b.endMeterReading, b.machine.meterUnit)]] as [string, ReactNode][]) : []),
            ]}
          />
        </section>

        <section className="bg-white p-5 sm:p-7">
          <h2 className="title text-xl">{b.quote ? 'Official quote' : 'Estimate'}</h2>
          <Ledger className="mt-2">
            <LedgerRow label={`${months(b.durationMonths)} × ${kes(b.monthlyRate)}`} value={kes(b.monthlyRate * b.durationMonths)} />
            <LedgerRow label="Mobilization (transport to site)" value={b.quote ? kes(b.quote.mobilizationFee) : 'To be confirmed'} />
            {b.quote && <LedgerRow label="VAT (16%)" value={b.quote.vatAmount === null ? 'Not applied' : kes(b.quote.vatAmount)} />}
            {b.quote && <LedgerRow strong label="Total" value={kes(b.quote.total)} />}
          </Ledger>
          {b.payments.length > 0 && b.quote && (
            <>
              <h3 className="mt-6 font-bold">Payments received</h3>
              <Ledger className="mt-1">
                {b.payments.map((p) => <LedgerRow key={p.reference} label={`${date(p.date)}, ${p.reference}`} value={kes(p.amountKes)} />)}
                <LedgerRow strong label="Balance" value={kes(b.quote.total - b.amountPaid)} />
              </Ledger>
            </>
          )}
        </section>
      </div>

      {b.paymentInstructions && b.quote && <HowToPay pay={b.paymentInstructions} due={Math.max(0, b.quote.upfrontDue - b.amountPaid)} reserved={b.status !== 'QUOTED'} />}

      <details className="group bg-white p-5 sm:p-7" open={b.status === 'QUOTED'}>
        <summary className="title text-xl">Dry-Lease Agreement</summary>
        {b.termsAcceptedAt && <p className="mt-2 text-emerald">You accepted these terms on {dateTime(b.termsAcceptedAt)}.</p>}
        <div className="mt-5"><TermsDocument terms={b.terms} headingLevel="h3" /></div>
      </details>
    </div>
  )
}

export default function BookingView({ booking }: { booking: TrackedBooking }) {
  return (
    <>
      <div className="mb-8 flex flex-wrap items-center gap-x-5 gap-y-3">
        <h1 className="display tabular text-3xl sm:text-5xl">{booking.referenceCode}</h1>
        <StatusPill status={booking.status} />
      </div>
      {booking.access === 'full' ? <Full booking={booking} /> : <Limited booking={booking} />}
      <p className="mt-10"><Link href="/#fleet" className="link font-semibold">See the rest of the fleet</Link></p>
    </>
  )
}
