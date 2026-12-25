import type { FleetCategory, Prisma } from '@prisma/client'
import { Router } from 'express'
import { bookingDueBreakdown, itemRevenueDueInRange } from '../lib/billing'
import { PAYABLE_STATUSES, unitLabel } from '../lib/booking-state-machine'
import { addDays, daysBetween, inclusiveDays, nairobiDay, nairobiEndOfDay, parseNairobiDay } from '../lib/dates'
import { badRequest } from '../lib/errors'
import { prisma } from '../lib/prisma'
import { requireAuth, requireRole } from '../middleware/requireAuth'

const router = Router()
router.use(requireAuth, requireRole('ADMIN', 'FINANCE'))

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function defaultMonthRange(now: Date) {
  const [year, month] = nairobiDay(now).split('-').map(Number)
  const pad = (n: number) => String(n).padStart(2, '0')
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return {
    from: `${year}-${pad(month)}-01`,
    to: `${year}-${pad(month)}-${pad(lastDay)}`,
  }
}

function parseReportRange(query: Record<string, unknown>, now: Date) {
  const defaults = defaultMonthRange(now)
  const rawFrom = typeof query.from === 'string' && query.from.trim() ? query.from.trim() : defaults.from
  const rawTo = typeof query.to === 'string' && query.to.trim() ? query.to.trim() : defaults.to
  const fromDate = parseNairobiDay(rawFrom)
  if (!fromDate) throw badRequest('Enter a valid start date (YYYY-MM-DD).', 'INVALID', { from: 'Enter a valid start date (YYYY-MM-DD).' })
  const toDate = parseNairobiDay(rawTo)
  if (!toDate) throw badRequest('Enter a valid end date (YYYY-MM-DD).', 'INVALID', { to: 'Enter a valid end date (YYYY-MM-DD).' })
  if (rawFrom > rawTo) throw badRequest('Start date cannot be after end date.', 'INVALID', { to: 'End date cannot be before start date.' })
  return {
    from: rawFrom,
    to: rawTo,
    fromDate,
    toDate,
    rangeStart: fromDate,
    rangeEnd: nairobiEndOfDay(toDate),
    daysInRange: inclusiveDays(fromDate, toDate),
  }
}

/** Unique Nairobi calendar days in `[fromDate, fromDate + daysInRange - 1]` covered by any `[start, end]` interval. */
function mergedOverlapDays(intervals: [Date, Date][], fromDate: Date, daysInRange: number): number {
  const spans: [number, number][] = []
  for (const [start, end] of intervals) {
    const s = Math.max(0, daysBetween(fromDate, start))
    const e = Math.min(daysInRange - 1, daysBetween(fromDate, end))
    if (s <= e) spans.push([s, e])
  }
  if (spans.length === 0) return 0
  spans.sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]))
  let total = 0
  let [curStart, curEnd] = spans[0]
  for (let i = 1; i < spans.length; i++) {
    const [nextStart, nextEnd] = spans[i]
    if (nextStart <= curEnd + 1) {
      if (nextEnd > curEnd) curEnd = nextEnd
    } else {
      total += curEnd - curStart + 1
      curStart = nextStart
      curEnd = nextEnd
    }
  }
  return total + (curEnd - curStart + 1)
}

function buildCashFlowSeries(
  from: string,
  to: string,
  fromDate: Date,
  daysInRange: number,
  payments: { amountKes: number; paidAt: Date }[],
  refunds: { amountKes: number; refundedAt: Date }[],
) {
  const daily = daysInRange <= 31
  const buckets = new Map<string, { bucket: string; label: string; grossCollectionsKes: number; refundsKes: number; netCollectionsKes: number }>()

  if (daily) {
    const crossYear = from.slice(0, 4) !== to.slice(0, 4)
    for (let d = 0; d < daysInRange; d++) {
      const dayStr = nairobiDay(addDays(fromDate, d))
      const [y, m, day] = dayStr.split('-').map(Number)
      const label = crossYear ? `${day} ${SHORT_MONTHS[m - 1]} ${String(y).slice(2)}` : `${day} ${SHORT_MONTHS[m - 1]}`
      buckets.set(dayStr, { bucket: dayStr, label, grossCollectionsKes: 0, refundsKes: 0, netCollectionsKes: 0 })
    }
  } else {
    const [startY, startM] = from.split('-').map(Number)
    const [endY, endM] = to.split('-').map(Number)
    let y = startY
    let m = startM
    while (y < endY || (y === endY && m <= endM)) {
      const key = `${y}-${String(m).padStart(2, '0')}`
      buckets.set(key, { bucket: key, label: `${SHORT_MONTHS[m - 1]} ${y}`, grossCollectionsKes: 0, refundsKes: 0, netCollectionsKes: 0 })
      m++
      if (m > 12) {
        m = 1
        y++
      }
    }
  }

  for (const p of payments) {
    const day = nairobiDay(p.paidAt)
    const key = daily ? day : day.slice(0, 7)
    const entry = buckets.get(key)
    if (entry) entry.grossCollectionsKes += p.amountKes
  }
  for (const r of refunds) {
    const day = nairobiDay(r.refundedAt)
    const key = daily ? day : day.slice(0, 7)
    const entry = buckets.get(key)
    if (entry) entry.refundsKes += r.amountKes
  }

  const series = [...buckets.values()]
  for (const entry of series) {
    entry.netCollectionsKes = entry.grossCollectionsKes - entry.refundsKes
  }
  return series
}

const eligibleBookingsWhere: Prisma.BookingWhereInput = {
  OR: [
    { status: { in: PAYABLE_STATUSES } },
    {
      status: 'CANCELLED',
      items: {
        some: {
          removedAt: null,
          OR: [
            { activatedAt: { not: null } },
            { holdoverFeeKes: { gt: 0 } },
            { breakdowns: { some: { transportKes: { gt: 0 }, resolvedAt: { not: null } } } },
          ],
        },
      },
    },
  ],
}

const bookingReportSelect = {
  id: true,
  referenceCode: true,
  status: true,
  clientName: true,
  companyName: true,
  clientPhone: true,
  vatRate: true,
  totalQuoteAmount: true,
  amountPaid: true,
  holdExpiresAt: true,
  declinedByClientAt: true,
  approvedAt: true,
  paidAt: true,
  createdAt: true,
  etimsInvoiceRef: true,
  refunds: { select: { amountKes: true, refundedAt: true } },
  payments: { select: { paidAt: true } },
  items: {
    where: { removedAt: null },
    select: {
      id: true,
      fleetItemId: true,
      leaseUnit: true,
      duration: true,
      durationMonths: true,
      monthlyRateSnapshot: true,
      dailyRateSnapshot: true,
      mobilizationFee: true,
      holdoverFeeKes: true,
      removedAt: true,
      activatedAt: true,
      endDate: true,
      returnedAt: true,
      fleetItem: { select: { id: true, name: true, registrationOrAssetCode: true, category: true } },
      breakdowns: { select: { creditKes: true, transportKes: true, daysAdded: true, resolvedAt: true } },
      swaps: { orderBy: { onSiteTo: 'asc' }, select: { fleetItemId: true, onSiteFrom: true, onSiteTo: true } },
    },
  },
} satisfies Prisma.BookingSelect

/** Escapes RFC-4180 CSV fields and neutralizes spreadsheet formula injection on text cells. */
export function csvCell(value: string | number | null | undefined, options?: { numeric?: boolean }): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number' || options?.numeric) return String(value)
  let s = String(value)
  if (/^(?:[=+\-@\t\r\n]|\s+[=+\-@])/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

const csvRow = (cells: (string | number | null | undefined)[], numericIndices: Set<number>) =>
  cells.map((v, idx) => csvCell(v, { numeric: numericIndices.has(idx) })).join(',')

/** GET /api/reports/finance?from=YYYY-MM-DD&to=YYYY-MM-DD */
router.get('/finance', async (req, res) => {
  const now = new Date()
  const { from, to, fromDate, toDate, rangeStart, rangeEnd, daysInRange } = parseReportRange(req.query as Record<string, unknown>, now)
  const todayDate = parseNairobiDay(nairobiDay(now))!
  const ongoingSiteEnd = toDate < todayDate ? toDate : todayDate

  const [payments, refunds, bookings, fleetItems, rangeOutages, openOutages, breakdownGroups] = await Promise.all([
    prisma.payment.findMany({
      where: { paidAt: { gte: rangeStart, lte: rangeEnd } },
      select: { amountKes: true, paidAt: true },
    }),
    prisma.refund.findMany({
      where: { refundedAt: { gte: rangeStart, lte: rangeEnd } },
      select: { amountKes: true, refundedAt: true },
    }),
    prisma.booking.findMany({
      where: eligibleBookingsWhere,
      select: bookingReportSelect,
    }),
    prisma.fleetItem.findMany({
      select: { id: true, name: true, registrationOrAssetCode: true, category: true },
      orderBy: [{ category: 'asc' }, { name: 'asc' }, { registrationOrAssetCode: 'asc' }],
    }),
    prisma.fleetOutage.findMany({
      where: { startedAt: { lte: rangeEnd }, OR: [{ endedAt: null }, { endedAt: { gte: rangeStart } }] },
      select: { fleetItemId: true, startedAt: true, endedAt: true },
    }),
    prisma.fleetOutage.findMany({
      where: { endedAt: null },
      select: { fleetItemId: true, reason: true, startedAt: true },
      orderBy: { startedAt: 'desc' },
    }),
    prisma.breakdownLog.groupBy({
      by: ['fleetItemId'],
      where: { reportedAt: { gte: rangeStart, lte: rangeEnd } },
      _count: { _all: true },
    }),
  ])

  // 1. Collections totals & single Cash Flow Over Time series
  const grossCollectionsKes = payments.reduce((sum, p) => sum + p.amountKes, 0)
  const refundsKes = refunds.reduce((sum, r) => sum + r.amountKes, 0)
  const netCollectionsKes = grossCollectionsKes - refundsKes
  const cashFlowSeries = buildCashFlowSeries(from, to, fromDate, daysInRange, payments, refunds)

  // 2. Unpaid balance totals, Priority #1 table, on-site intervals, and ex-VAT revenue attribution
  let dueNowKes = 0
  let notYetDueKes = 0
  const unpaidRows: {
    bookingId: string
    referenceCode: string
    clientName: string
    companyName: string
    clientPhone: string | null
    status: string
    dueNowKes: number
    notYetDueKes: number
    daysLate: number
    holdoverFeeKes: number
    etimsInvoiceRef: string | null
  }[] = []

  const onSiteByUnit = new Map<string, [Date, Date][]>()
  const pushOnSite = (fleetItemId: string, start: Date, end: Date) => {
    const list = onSiteByUnit.get(fleetItemId) ?? []
    list.push([start, end])
    onSiteByUnit.set(fleetItemId, list)
  }

  const unitRevenue = new Map<string, { revenueKes: number; bookingIds: Set<string> }>()
  const categoryRevenue = new Map<FleetCategory, { revenueKes: number; bookingIds: Set<string> }>()

  for (const booking of bookings) {
    const breakdown = bookingDueBreakdown(booking, now)
    if (breakdown.eligible) {
      dueNowKes += breakdown.dueNowKes
      notYetDueKes += breakdown.notYetDueKes
      if (breakdown.dueNowKes > 0 || breakdown.notYetDueKes > 0) {
        unpaidRows.push({
          bookingId: booking.id,
          referenceCode: booking.referenceCode,
          clientName: booking.clientName,
          companyName: booking.companyName,
          clientPhone: booking.clientPhone,
          status: booking.status,
          dueNowKes: breakdown.dueNowKes,
          notYetDueKes: breakdown.notYetDueKes,
          daysLate: breakdown.daysLate,
          holdoverFeeKes: breakdown.holdoverFeeKes,
          etimsInvoiceRef: booking.etimsInvoiceRef,
        })
      }
    }

    for (const item of booking.items) {
      // On-site periods for utilisation (historical SwappedUnit periods + current unit's period)
      for (const swap of item.swaps) {
        pushOnSite(swap.fleetItemId, swap.onSiteFrom, swap.onSiteTo)
      }
      if (item.activatedAt !== null) {
        const currentStart = item.swaps.at(-1)?.onSiteTo ?? item.activatedAt
        const currentEnd = item.returnedAt ?? ongoingSiteEnd
        if (nairobiDay(currentStart) <= nairobiDay(currentEnd)) {
          pushOnSite(item.fleetItemId, currentStart, currentEnd)
        }
      }

      // Management revenue (ex-VAT hire + mobilization + holdover due in [from, to])
      const rev = itemRevenueDueInRange(booking, item, from, to)
      if (rev > 0) {
        const u = unitRevenue.get(item.fleetItemId) ?? { revenueKes: 0, bookingIds: new Set<string>() }
        u.revenueKes += rev
        u.bookingIds.add(booking.id)
        unitRevenue.set(item.fleetItemId, u)

        const cat = categoryRevenue.get(item.fleetItem.category) ?? { revenueKes: 0, bookingIds: new Set<string>() }
        cat.revenueKes += rev
        cat.bookingIds.add(booking.id)
        categoryRevenue.set(item.fleetItem.category, cat)
      }
    }
  }

  unpaidRows.sort(
    (a, b) =>
      b.dueNowKes - a.dueNowKes ||
      b.daysLate - a.daysLate ||
      b.notYetDueKes - a.notYetDueKes ||
      a.referenceCode.localeCompare(b.referenceCode),
  )
  const unpaidBalances = unpaidRows.map((row, idx) => ({ rank: idx + 1, ...row }))

  // 3. Fleet outages, utilisation, downtime ranking, and category/unit revenue rankings
  const outagesByUnit = new Map<string, [Date, Date][]>()
  for (const o of rangeOutages) {
    const list = outagesByUnit.get(o.fleetItemId) ?? []
    list.push([o.startedAt, o.endedAt ?? toDate])
    outagesByUnit.set(o.fleetItemId, list)
  }

  const openOutageByUnit = new Map<string, { reason: string; startedAt: Date }>()
  for (const o of openOutages) {
    if (!openOutageByUnit.has(o.fleetItemId)) openOutageByUnit.set(o.fleetItemId, { reason: o.reason, startedAt: o.startedAt })
  }

  const breakdownsByUnit = new Map<string, number>(breakdownGroups.map((g) => [g.fleetItemId, g._count._all]))

  const unitUtilisation = fleetItems.map((unit) => {
    const outageDays = mergedOverlapDays(outagesByUnit.get(unit.id) ?? [], fromDate, daysInRange)
    const availableDays = Math.max(0, daysInRange - outageDays)
    const daysOnSite = mergedOverlapDays(onSiteByUnit.get(unit.id) ?? [], fromDate, daysInRange)
    const utilisationPct = availableDays > 0 ? Math.min(100, Math.round((daysOnSite / availableDays) * 100)) : null
    const open = openOutageByUnit.get(unit.id) ?? null
    return {
      fleetItemId: unit.id,
      unitLabel: unitLabel(unit),
      name: unit.name,
      registrationOrAssetCode: unit.registrationOrAssetCode,
      category: unit.category,
      daysInRange,
      outageDays,
      availableDays,
      daysOnSite,
      utilisationPct,
      openOutage: open !== null,
      openOutageReason: open?.reason ?? null,
    }
  })

  // Lowest utilisation first (0% idle available machines at the top), then ascending %, with null/fully-in-outage units clearly grouped after.
  unitUtilisation.sort((a, b) => {
    const aNull = a.utilisationPct === null ? 1 : 0
    const bNull = b.utilisationPct === null ? 1 : 0
    if (aNull !== bNull) return aNull - bNull
    if (a.utilisationPct !== null && b.utilisationPct !== null && a.utilisationPct !== b.utilisationPct) {
      return a.utilisationPct - b.utilisationPct
    }
    if (a.utilisationPct === null && b.outageDays !== a.outageDays) return b.outageDays - a.outageDays
    if (b.availableDays !== a.availableDays) return b.availableDays - a.availableDays
    return a.unitLabel.localeCompare(b.unitLabel)
  })

  const downtimeRanking = unitUtilisation
    .map((u) => ({
      fleetItemId: u.fleetItemId,
      unitLabel: u.unitLabel,
      category: u.category,
      outageDays: u.outageDays,
      breakdownCount: breakdownsByUnit.get(u.fleetItemId) ?? 0,
      openOutage: u.openOutage,
      openOutageReason: u.openOutageReason,
    }))
    .filter((u) => u.outageDays > 0 || u.breakdownCount > 0 || u.openOutage)
    .sort(
      (a, b) =>
        b.outageDays - a.outageDays ||
        b.breakdownCount - a.breakdownCount ||
        Number(b.openOutage) - Number(a.openOutage) ||
        a.unitLabel.localeCompare(b.unitLabel),
    )
    .map((row, idx) => ({ rank: idx + 1, ...row }))

  const fleetByCategory = new Map<FleetCategory, { unitCount: number; outageDays: number }>()
  for (const u of unitUtilisation) {
    const entry = fleetByCategory.get(u.category) ?? { unitCount: 0, outageDays: 0 }
    entry.unitCount += 1
    entry.outageDays += u.outageDays
    fleetByCategory.set(u.category, entry)
  }

  const totalRevenueKes = [...categoryRevenue.values()].reduce((sum, c) => sum + c.revenueKes, 0)
  const allCategories = new Set<FleetCategory>([...fleetByCategory.keys(), ...categoryRevenue.keys()])
  const categoryRanking = [...allCategories]
    .map((category) => {
      const rev = categoryRevenue.get(category)
      const fleet = fleetByCategory.get(category) ?? { unitCount: 0, outageDays: 0 }
      const revenueKes = rev?.revenueKes ?? 0
      return {
        category,
        revenueKes,
        revenueSharePct: totalRevenueKes > 0 ? Math.round((revenueKes / totalRevenueKes) * 100) : 0,
        bookingCount: rev?.bookingIds.size ?? 0,
        unitCount: fleet.unitCount,
        outageDays: fleet.outageDays,
      }
    })
    .sort((a, b) => b.revenueKes - a.revenueKes || b.unitCount - a.unitCount || a.category.localeCompare(b.category))
    .map((row, idx) => ({ rank: idx + 1, ...row }))

  const fleetMap = new Map(fleetItems.map((u) => [u.id, u]))
  const topUnits = [...unitRevenue.entries()]
    .map(([fleetItemId, stats]) => {
      const unit = fleetMap.get(fleetItemId)
      return {
        fleetItemId,
        unitLabel: unit ? unitLabel(unit) : fleetItemId,
        category: unit?.category ?? ('EARTHMOVING' as FleetCategory),
        revenueKes: stats.revenueKes,
        bookingCount: stats.bookingIds.size,
      }
    })
    .sort((a, b) => b.revenueKes - a.revenueKes || b.bookingCount - a.bookingCount || a.unitLabel.localeCompare(b.unitLabel))
    .map((row, idx) => ({ rank: idx + 1, ...row }))

  res.set('Cache-Control', 'no-store').json({
    range: { from, to, daysInRange, granularity: daysInRange <= 31 ? 'daily' : 'monthly' },
    totals: {
      grossCollectionsKes,
      refundsKes,
      netCollectionsKes,
      dueNowKes,
      notYetDueKes,
    },
    cashFlowSeries,
    unpaidBalances,
    unitUtilisation,
    downtimeRanking,
    categoryRanking,
    topUnits,
  })
})

/** GET /api/reports/finance/export.csv?type=ledger|balances&from=YYYY-MM-DD&to=YYYY-MM-DD */
router.get('/finance/export.csv', async (req, res) => {
  const type = typeof req.query.type === 'string' ? req.query.type.trim() : ''
  if (type !== 'ledger' && type !== 'balances') {
    throw badRequest('Choose type=ledger or type=balances.', 'INVALID', { type: 'Choose ledger or balances.' })
  }
  const now = new Date()
  const { from, to, rangeStart, rangeEnd } = parseReportRange(req.query as Record<string, unknown>, now)
  const lines: string[] = []

  if (type === 'ledger') {
    const [payments, refunds] = await Promise.all([
      prisma.payment.findMany({
        where: { paidAt: { gte: rangeStart, lte: rangeEnd } },
        select: {
          id: true,
          paidAt: true,
          method: true,
          mpesaOrBankRef: true,
          amountKes: true,
          booking: { select: { referenceCode: true, clientName: true, companyName: true, etimsInvoiceRef: true } },
        },
        orderBy: [{ paidAt: 'asc' }, { id: 'asc' }],
      }),
      prisma.refund.findMany({
        where: { refundedAt: { gte: rangeStart, lte: rangeEnd } },
        select: {
          id: true,
          refundedAt: true,
          method: true,
          mpesaOrBankRef: true,
          amountKes: true,
          etimsCreditNoteRef: true,
          booking: { select: { referenceCode: true, clientName: true, companyName: true, etimsInvoiceRef: true } },
        },
        orderBy: [{ refundedAt: 'asc' }, { id: 'asc' }],
      }),
    ])

    const entries = [
      ...payments.map((p) => ({
        at: p.paidAt,
        order: 0,
        id: p.id,
        date: nairobiDay(p.paidAt),
        type: 'PAYMENT',
        referenceCode: p.booking.referenceCode,
        clientName: p.booking.clientName,
        companyName: p.booking.companyName,
        method: p.method,
        mpesaOrBankRef: p.mpesaOrBankRef,
        amountKes: p.amountKes,
        etimsRef: p.booking.etimsInvoiceRef ?? '',
      })),
      ...refunds.map((r) => ({
        at: r.refundedAt,
        order: 1,
        id: r.id,
        date: nairobiDay(r.refundedAt),
        type: 'REFUND',
        referenceCode: r.booking.referenceCode,
        clientName: r.booking.clientName,
        companyName: r.booking.companyName,
        method: r.method,
        mpesaOrBankRef: r.mpesaOrBankRef,
        amountKes: -r.amountKes,
        etimsRef: r.etimsCreditNoteRef ?? r.booking.etimsInvoiceRef ?? '',
      })),
    ].sort((a, b) => a.at.getTime() - b.at.getTime() || a.order - b.order || a.id.localeCompare(b.id))

    const numericCols = new Set([8])
    lines.push('Date,Type,Booking Ref,Client,Company,Method,Reference,eTIMS Ref,Amount (KES)')
    for (const row of entries) {
      lines.push(
        csvRow(
          [row.date, row.type, row.referenceCode, row.clientName, row.companyName, row.method, row.mpesaOrBankRef, row.etimsRef, row.amountKes],
          numericCols,
        ),
      )
    }
  } else {
    const bookings = await prisma.booking.findMany({
      where: eligibleBookingsWhere,
      select: bookingReportSelect,
    })

    const rows = bookings
      .map((booking) => {
        const b = bookingDueBreakdown(booking, now)
        if (!b.eligible) return null
        const hasRangeActivity =
          booking.payments.some((p) => p.paidAt >= rangeStart && p.paidAt <= rangeEnd) ||
          booking.refunds.some((r) => r.refundedAt >= rangeStart && r.refundedAt <= rangeEnd) ||
          booking.items.some((item) => itemRevenueDueInRange(booking, item, from, to) > 0)
        if (b.dueNowKes === 0 && b.notYetDueKes === 0 && !hasRangeActivity) return null
        return {
          referenceCode: booking.referenceCode,
          clientName: booking.clientName,
          companyName: booking.companyName,
          clientPhone: booking.clientPhone ?? '',
          status: booking.status,
          totalQuotedKes: b.totalChargesKes,
          grossPaidKes: b.grossPaidKes,
          refundedKes: b.refundedKes,
          netPaidKes: b.netPaidKes,
          dueNowKes: b.dueNowKes,
          notYetDueKes: b.notYetDueKes,
          daysLate: b.daysLate,
          holdoverFeeKes: b.holdoverFeeKes,
          etimsInvoiceRef: booking.etimsInvoiceRef ?? '',
        }
      })
      .filter((row): row is NonNullable<typeof row> => row !== null)
      .sort(
        (a, b) =>
          b.dueNowKes - a.dueNowKes ||
          b.daysLate - a.daysLate ||
          b.notYetDueKes - a.notYetDueKes ||
          a.referenceCode.localeCompare(b.referenceCode),
      )

    const numericCols = new Set([5, 6, 7, 8, 9, 10, 11, 12])
    lines.push(
      'Booking Ref,Client,Company,Client Phone,Status,Total Quoted (KES),Gross Paid (KES),Refunded (KES),Net Paid (KES),Due Now (KES),Not Yet Due (KES),Days Late,Holdover Fee (KES),eTIMS Invoice Ref',
    )
    for (const r of rows) {
      lines.push(
        csvRow(
          [
            r.referenceCode,
            r.clientName,
            r.companyName,
            r.clientPhone,
            r.status,
            r.totalQuotedKes,
            r.grossPaidKes,
            r.refundedKes,
            r.netPaidKes,
            r.dueNowKes,
            r.notYetDueKes,
            r.daysLate,
            r.holdoverFeeKes,
            r.etimsInvoiceRef,
          ],
          numericCols,
        ),
      )
    }
  }

  res
    .set('Content-Type', 'text/csv; charset=utf-8')
    .set('Content-Disposition', `attachment; filename="logistics-${type}-${from}-to-${to}.csv"`)
    .set('Cache-Control', 'no-store')
    .send(`${lines.join('\r\n')}\r\n`)
})

export default router
