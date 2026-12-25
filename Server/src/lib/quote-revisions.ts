import type { DeliveryBasis, QuoteRevision } from '@prisma/client'
import { deliveryOf } from './delivery'
import { formatDate } from './dates'
import { calculateQuote, formatKes, lineDuration, lineHire, lineUnit, percent, upfrontDue, type LeaseUnit, type Line } from './pricing'

/** Everything a quote said on the day it was sent. Saved with each version and never changed. */
export interface SnapshotMachine {
  itemId: string
  name: string
  plate: string
  startDate: string | null
  durationMonths: number
  leaseUnit?: LeaseUnit
  duration?: number
  monthlyRate: number
  dailyRate?: number | null
  monthlyCapApplied?: boolean
  mobilizationFee: number
  deliveryLabel: string
}

export interface Snapshot {
  machines: SnapshotMachine[]
  rental: number
  mobilization: number
  vatRate: number | null
  vatAmount: number | null
  total: number
  upfrontDue: number
  deliveryBasis: DeliveryBasis | null
  breakdownCreditDivisor: number | null
}

type QuotedLine = Line & { id: string; removedAt: Date | null; startDate: Date | null; deliveryLabel: string | null; fleetItem: { name: string; registrationOrAssetCode: string } }
export function snapshotOf(lines: QuotedLine[], terms: Pick<Snapshot, 'vatRate' | 'deliveryBasis' | 'breakdownCreditDivisor'>): Snapshot {
  const { rental, mobilization, vatAmount, total } = calculateQuote(lines, terms.vatRate)
  return {
    machines: lines.map((l): SnapshotMachine => {
      const base: SnapshotMachine = {
        itemId: l.id,
        name: l.fleetItem.name,
        plate: l.fleetItem.registrationOrAssetCode,
        startDate: l.startDate?.toISOString() ?? null,
        durationMonths: l.durationMonths,
        monthlyRate: l.monthlyRateSnapshot,
        mobilizationFee: l.mobilizationFee ?? 0,
        deliveryLabel: l.deliveryLabel ?? 'Delivery',
      }
      if (lineUnit(l) === 'DAYS') {
        const { monthlyCapApplied } = lineHire(l)
        return {
          ...base,
          leaseUnit: 'DAYS',
          duration: lineDuration(l),
          dailyRate: l.dailyRateSnapshot ?? null,
          monthlyCapApplied,
        }
      }
      return base
    }),
    rental, mobilization, vatAmount, total, upfrontDue: upfrontDue({ vatRate: terms.vatRate, items: lines }), ...terms,
  }
}

const months = (n: number) => `${n} ${n === 1 ? 'month' : 'months'}`
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`
const term = (m: SnapshotMachine) => ((m.leaseUnit ?? 'MONTHS') === 'DAYS' ? days(m.duration ?? m.durationMonths) : months(m.duration ?? m.durationMonths))
const start = (iso: string | null) => (iso ? formatDate(new Date(iso)) : 'a date to be agreed')

/** What is different between two versions, in sentences that client and staff both read. Empty if nothing is. */
export function whatChanged(before: Snapshot, after: Snapshot): string[] {
  const changes: string[] = []
  const say = (label: string, from: string, to: string) => void (from !== to && changes.push(`${label}: ${to}, was ${from}.`))
  for (const old of before.machines) {
    const now = after.machines.find((m) => m.itemId === old.itemId)
    if (!now) changes.push(`${old.name} (${old.plate}) is no longer in the quote.`)
    else if (now.plate !== old.plate) changes.push(`${now.name} (${now.plate}) takes the place of ${old.name} (${old.plate}).`)
  }
  for (const now of after.machines) {
    const old = before.machines.find((m) => m.itemId === now.itemId)
    if (!old) {
      changes.push(`${now.name} (${now.plate}) has been added.`)
      continue
    }
    const about = after.machines.length > 1 || before.machines.length > 1 ? `${now.plate}, ` : ''
    const line = (label: string, from: string, to: string) => say(about ? about + label : label.charAt(0).toUpperCase() + label.slice(1), from, to)
    const isCapped = (m: SnapshotMachine) =>
      m.monthlyCapApplied ?? ((m.dailyRate ?? 0) * (m.duration ?? m.durationMonths) > m.monthlyRate)
    if ((now.leaseUnit ?? 'MONTHS') === 'DAYS' && (old.leaseUnit ?? 'MONTHS') === 'DAYS') {
      line('daily rate', formatKes(old.dailyRate ?? 0), formatKes(now.dailyRate ?? 0))
      if (isCapped(old) || isCapped(now)) {
        line('monthly cap', formatKes(old.monthlyRate), formatKes(now.monthlyRate))
      }
    } else {
      line('monthly rate', formatKes(old.monthlyRate), formatKes(now.monthlyRate))
    }
    line('start date', start(old.startDate), start(now.startDate))
    line('length of hire', term(old), term(now))
    line('delivery price', formatKes(old.mobilizationFee), formatKes(now.mobilizationFee))
    line('type of delivery', old.deliveryLabel.toLowerCase(), now.deliveryLabel.toLowerCase())
  }
  if (before.vatRate !== after.vatRate) {
    if (after.vatRate === null) changes.push('VAT has been taken off.')
    else if (before.vatRate === null) changes.push(`VAT of ${percent(after.vatRate)} has been added.`)
    else say('VAT', percent(before.vatRate), percent(after.vatRate))
  }
  // Quotes from before the delivery basis was recorded have nothing to compare with.
  if (before.deliveryBasis) say('Delivery covers', deliveryOf(before).term, deliveryOf(after).term)
  if (before.breakdownCreditDivisor !== after.breakdownCreditDivisor) say('Credit for a day lost to our breakdowns', `1/${before.breakdownCreditDivisor} of the monthly rate`, `1/${after.breakdownCreditDivisor}`)
  say('Total', formatKes(before.total), formatKes(after.total))
  return changes
}

type WithRevisions = { revisions: QuoteRevision[] }
/** The version the client should be looking at. Undefined before the first quote. */
export const currentRevision = <T>(booking: { revisions: T[] }): T | undefined => booking.revisions.at(-1)
/** The client has said yes to the newest version, and nothing has changed since. */
export const isAccepted = (booking: { revisions: Pick<QuoteRevision, 'acceptedAt' | 'acceptanceEndedAt'>[] }) => {
  const revision = currentRevision(booking)
  return Boolean(revision?.acceptedAt && !revision.acceptanceEndedAt)
}

/** For the client. Who on our side sent it or took the call, and what they noted, stays with staff. */
export const publicRevisions = (booking: WithRevisions) =>
  booking.revisions.map(({ number, sentAt, snapshot, changes, note, acceptedAt, acceptedVia, acceptanceEndedAt }) => ({
    number, sentAt, note, changes: changes as string[], snapshot: snapshot as unknown as Snapshot,
    accepted: acceptedAt && { at: acceptedAt, online: acceptedVia === 'ONLINE', endedAt: acceptanceEndedAt },
  }))
