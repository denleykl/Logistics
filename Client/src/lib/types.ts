export type BookingStatus = 'PENDING_REVIEW' | 'QUOTED' | 'APPROVED' | 'PAID' | 'ACTIVE' | 'OVERDUE' | 'COMPLETED' | 'REJECTED' | 'CANCELLED'
/** One machine's place in its booking. */
export type ItemStatus = 'PENDING' | 'RESERVED' | 'ON_SITE' | 'RETURNED' | 'CANCELLED'
export type BreakdownCategory = 'MECHANICAL_HYDRAULIC' | 'ELECTRICAL' | 'OPERATOR_SITE_DAMAGE' | 'ROUTINE_SERVICE'
export type FleetCategory = 'LIGHT_COMMERCIAL' | 'MEDIUM_CARGO' | 'HEAVY_HAULAGE' | 'EARTHMOVING' | 'HEAVY_EXCAVATION'
export type MeterUnit = 'HOURS' | 'KM'
export type LeaseUnit = 'MONTHS' | 'DAYS'
export type ClientType = 'KENYAN' | 'FOREIGN' | 'TAX_EXEMPT'
export type StaffRole = 'ADMIN' | 'OPERATIONS' | 'FINANCE'

export interface Terms {
  version: string
  effectiveDate: string
  summary: { title: string; text: string }[]
  sections: { heading: string; clauses: string[] }[]
}

// --- Public -----------------------------------------------------------------

export interface CatalogItem {
  id: string
  name: string
  category: FleetCategory
  registrationOrAssetCode: string
  specs: Record<string, string>
  monthlyRateKes: number
  dailyRateKes: number | null
  estimatedMobilizationKes: number
  /** What the delivery price covers: "One-way low-bed delivery". */
  deliveryLabel: string
  imageUrl: string | null
  /** From Server/content/showcase.ts, if it has them: what comes with the machine, and its data sheet. */
  attachments?: string | null
  specSheet?: string | null
  availability: 'AVAILABLE' | 'LEASED'
}

export interface PaymentInstructions {
  accountReference: string
  mpesa: { paybill: string; limitNote: string } | null
  bank: { bankName: string | null; branch: string | null; accountName: string; accountNumber: string; swift: string | null } | null
  contact: { phone: string | null; email: string | null }
  /** Set while these details are made up. Show it wherever they are shown. */
  demoNote: string | null
}

/** What a quote said on the day it was sent. It never changes. */
export interface QuoteSnapshot {
  machines: {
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
  }[]
  rental: number
  mobilization: number
  vatRate: number | null
  vatAmount: number | null
  total: number
  upfrontDue: number
}
interface QuoteVersion {
  number: number
  sentAt: string
  /** What is different from the version before, worked out by the server. Empty for the first one. */
  changes: string[]
  /** Our explanation, written by staff for the client. */
  note: string | null
  snapshot: QuoteSnapshot
}
export interface PublicRevision extends QuoteVersion {
  accepted: { at: string; online: boolean; endedAt: string | null } | null
}

/** One line of the conversation on a booking. The client can read all of it. */
export interface ThreadEntry {
  id: string
  /** SYSTEM entries are steps the booking went through. */
  author: 'CLIENT' | 'STAFF' | 'SYSTEM'
  body: string
  createdAt: string
  /** The quote version it is about, if any. */
  revision: number | null
}

interface TrackedBase {
  referenceCode: string
  status: BookingStatus
  createdAt: string
}
export interface LimitedBooking extends TrackedBase {
  access: 'limited'
  machines: { name: string; category: FleetCategory }[]
}
export interface NextPayment {
  amountKes: number
  dueDate: string
  late: boolean
}
interface Breakdown {
  id: string
  category: BreakdownCategory
  reportedAt: string
  /** Null while it is open. */
  resolvedAt: string | null
  downtimeDays: number | null
  daysAdded: number
  creditKes: number
  transportKes: number
}
export interface TrackedMachine {
  id: string
  name: string
  category: FleetCategory
  registrationOrAssetCode: string
  meterUnit: MeterUnit
  itemStatus: ItemStatus
  leaseUnit: LeaseUnit
  startDate: string | null
  duration: number
  durationMonths: number
  activatedAt: string | null
  endDate: string | null
  /** Still on site after its end date. */
  overdue: boolean
  returnedAt: string | null
  /** The day the next unpaid month starts. Only while it is on site. */
  paidThroughDate: string | null
  paidMonths: number
  breakdowns: Breakdown[]
  /** Machines it replaced during this lease, first one first. */
  earlierUnits: { name: string; registrationOrAssetCode: string; from: string; to: string }[]
  monthlyRate: number
  dailyRate: number | null
  hireSubtotal: number
  monthlyCapApplied: boolean
  mobilizationFee: number | null
  /** What that fee was quoted to cover: "One-way low-bed delivery". */
  deliveryLabel: string
  startMeterReading: number | null
  endMeterReading: number | null
}
export interface FullBooking extends TrackedBase {
  access: 'full'
  machines: TrackedMachine[]
  clientName: string
  companyName: string
  siteLocation: string
  quotedAt: string | null
  holdExpiresAt: string | null
  closureReason: string | null
  /** The client turned the quote down. Otherwise a cancellation was ours. */
  declinedByClient: boolean
  /** Every quote sent, oldest first. */
  revisions: PublicRevision[]
  /** Oldest first. */
  messages: ThreadEntry[]
  /** Machines were swapped or removed after the newest quote, and the next one is not out yet. */
  quoteOutdated: boolean
  /** The client has said yes to the newest quote, and it still stands. */
  accepted: boolean
  hasKraPin: boolean
  /** False for numbers outside Kenya. Those clients hear from us by email only. */
  smsUpdates: boolean
  quote: { rental: number; mobilization: number; credits: number; replacementTransport: number; holdoverFees?: number; vatRate: number | null; vatAmount: number | null; total: number; upfrontDue: number; monthlyCapApplied?: boolean } | null
  amountPaid: number
  payments: { reference: string; amountKes: number; date: string }[]
  nextPayment: NextPayment | null
  paymentInstructions: PaymentInstructions | null
  /** What delivery covers on this booking, as quoted, and what it does not. */
  delivery: { term: string; note: string | null }
  termsVersion: string | null
  /** Null when the version this client accepted is not on record. Never show another one instead. */
  terms: Terms | null
  termsAcceptedAt: string | null
}
export type TrackedBooking = LimitedBooking | FullBooking

// --- The business -----------------------------------------------------------

/** From Server/content/business.ts. Anything the company left out is '' or null, and is then not shown. */
export interface Business {
  name: string
  phone: string
  email: string
  yard: string
  hours: string
  mapUrl: string
  heroPhoto: string
  phoneLink: string | null
  whatsappLink: string | null
  /** Set while the details are made up, to show next to them. */
  demoNote: string | null
  exampleReference: string
}
interface Entry {
  title: string
  text: string
}
/** From Server/content/copy.ts, with every {word} filled in. */
interface Copy {
  tagline: string
  home: {
    searchTitle: string; searchDescription: string; headline: string; introduction: string[]; photoDescription: string; ratesNote: string
    reasonsTitle: string; reasons: Entry[]; stepsTitle: string; steps: Entry[]
    costsTitle: string; costs: { title: string; items: Entry[] }[]; shortestHire: string
    callbackTitle: string; callbackText: string
  }
  fleet: { searchTitle: string; searchDescription: string; title: string; introduction: string; ratesNote: string }
}
/** From Server/content/brand.ts. */
interface Brand {
  colours: Record<'accent' | 'accentPress' | 'accentText' | 'accentInk' | 'accentWash' | 'ink' | 'charcoal' | 'muted' | 'faint' | 'line' | 'fog' | 'paper' | 'good' | 'goodWash' | 'bad' | 'badWash', string>
  mark: { size: number; path: string }
}
export interface ShowcasePart<T> {
  title: string
  items: T[]
}
/** Photos and documents are '' when there is none. */
export interface Deployment { title: string; place: string; period: string; machine: string; photo: string }
export interface Testimonial { quote: string; name: string; role: string; company: string }
export interface YardProof { title: string; text: string; photo: string; document: string }

export interface Site {
  business: Business
  rules: { minHireMonths: number; maxHireMonths: number; minHireDays: number; maxHireDays: number }
  /** What delivery covers on a new quote, and what it does not. A booking brings its own. */
  delivery: { term: string; note: string | null }
  copy: Copy
  labels: { machineTypes: Record<FleetCategory, string>; statuses: Record<BookingStatus, string>; progress: string[] }
  brand: Brand
  /** Each part is null until there is something in it. Missing altogether from an older API. */
  showcase?: { deployments: ShowcasePart<Deployment> | null; testimonials: ShowcasePart<Testimonial> | null; yard: ShowcasePart<YardProof> | null }
}

// --- Staff ------------------------------------------------------------------

export interface FleetItem {
  id: string
  name: string
  category: FleetCategory
  registrationOrAssetCode: string
  specs: Record<string, string>
  monthlyRateKes: number
  dailyRateKes: number | null
  estimatedMobilizationKes: number
  meterUnit: MeterUnit
  currentMeterReading: number | null
  isBlacklisted: boolean
  blacklistReason: string | null
  blacklistedAt: string | null
  inspectionExpiry: string | null
  insuranceExpiry: string | null
  imageUrl: string | null
}
export type ComplianceStatus = 'EXPIRED' | 'EXPIRING_SOON' | 'OK'
export type FleetOutageSource = 'MANUAL_BLACKLIST' | 'RETURN_MAINTENANCE' | 'BREAKDOWN_SWAP'
export interface OpenFleetOutage {
  startedAt: string
  source: FleetOutageSource
  reason: string
}

export interface FleetListItem extends FleetItem {
  lockedBy: { id: string; referenceCode: string; companyName: string; itemStatus: ItemStatus; endDate: string | null } | null
  /** Requests and quotes still waiting for this unit. */
  openRequests: number
  complianceStatus?: ComplianceStatus
  openOutage?: OpenFleetOutage | null
}

export interface InquiryList {
  items: { id: string; name: string; phone: string; message: string; createdAt: string; handledAt: string | null; handledBy: { name: string } | null }[]
  /** How many are still waiting, whichever view is listed. */
  open: number
}

interface BookingItemBase {
  id: string
  itemStatus: ItemStatus
  leaseUnit: LeaseUnit
  startDate: string | null
  duration: number
  durationMonths: number
  activatedAt: string | null
  endDate: string | null
  returnedAt: string | null
  paidThroughDate: string | null
  monthlyRateSnapshot: number
  dailyRateSnapshot: number | null
  mobilizationFee: number | null
  holdoverDays?: number
  holdoverFeeKes?: number
  holdoverWaiveReason?: string | null
}
export interface BreakdownLog extends Breakdown {
  lessorFault: boolean
  notes: string
  etimsCreditNoteRef?: string | null
}
export interface RefundEntry {
  id: string
  method: string
  mpesaOrBankRef: string
  amountKes: number
  refundedAt: string
  reason: string
  etimsCreditNoteRef: string | null
  createdAt: string
  recordedBy: { name: string }
}
export interface BookingRow {
  id: string
  referenceCode: string
  status: BookingStatus
  clientName: string
  companyName: string
  siteLocation: string
  holdExpiresAt: string | null
  totalQuoteAmount: number | null
  amountPaid: number | null
  totalRefunded?: number
  netPaid?: number
  dueNowKes?: number
  createdAt: string
  /** Still QUOTED, and the client has said yes to the newest version. */
  quoteAccepted: boolean
  /** The client wrote last. */
  awaitingReply: boolean
  items: (BookingItemBase & { fleetItem: Pick<FleetItem, 'id' | 'name' | 'registrationOrAssetCode' | 'category'>; breakdowns: Pick<BreakdownLog, 'reportedAt' | 'lessorFault'>[] })[]
}
export interface BookingAttentionCounts {
  overdueBookings: number
  expiredHolds: number
  dueNowBalances: number
}
export interface BookingList {
  items: BookingRow[]
  total: number
  page: number
  pageSize: number
  counts: Partial<Record<BookingStatus, number>>
  attention?: BookingAttentionCounts
}

export interface AuditEntry {
  id: string
  action: string
  previousStatus: BookingStatus | null
  newStatus: BookingStatus | null
  metadata: Record<string, unknown> | null
  createdAt: string
  staffUser: { name: string } | null
}
/** What both sides saw when a machine changed hands. Older bookings have notes only. */
export interface Condition {
  fuel?: string
  tyresOrTracks?: string
  hydraulics?: string
  notes?: string
}
export interface BookingItem extends BookingItemBase {
  fleetItem: FleetItem
  startMeterReading: number | null
  endMeterReading: number | null
  dispatchCondition: Condition | null
  returnCondition: Condition | null
  overdue: boolean
  overdueDays?: number
  suggestedHoldoverFeeKes?: number
  hireSubtotal?: number
  monthlyCapApplied?: boolean
  paidMonths: number
  breakdowns: BreakdownLog[]
  swaps: { id: string; onSiteFrom: string; onSiteTo: string; fleetItem: FleetItem }[]
  /** Another booking that has this machine, while this one is still waiting for approval. */
  lockedBy: { id: string; referenceCode: string; status: BookingStatus } | null
}
export interface StaffRevision extends QuoteVersion {
  id: string
  /** Null for quotes from before versions were kept. */
  sentBy: { name: string } | null
  acceptedAt: string | null
  acceptedVia: 'ONLINE' | 'PHONE' | 'LPO' | null
  acceptedBy: { name: string } | null
  /** Who called, or the LPO number. Only staff see this. */
  acceptanceNote: string | null
  /** Set when a newer quote, a swap or a removal made this acceptance void. */
  acceptanceEndedAt: string | null
}
export interface BookingDetail extends Omit<BookingRow, 'items'> {
  items: BookingItem[]
  /** Asked when the quote is accepted. Older bookings have the PIN only. */
  clientType: ClientType | null
  kraPin: string | null
  taxReference: string | null
  revisions: StaffRevision[]
  /** Staff see who wrote. */
  messages: (ThreadEntry & { staffUser: { name: string } | null })[]
  declinedByClientAt: string | null
  clientEmail: string
  clientPhone: string | null
  vatEnabled: boolean
  /** The rules this booking was quoted under. They stay as they were when the quote was sent. */
  vatRate: number | null
  deliveryBasis: 'ONE_WAY' | 'ROUND_TRIP' | null
  breakdownCreditDivisor: number | null
  vatAmount: number | null
  termsAcceptedAt: string | null
  termsVersion: string | null
  staffNotes: string | null
  closureReason: string | null
  etimsInvoiceRef: string | null
  payments: { id: string; method: string; mpesaOrBankRef: string; amountKes: number; paidAt: string; createdAt: string; verifiedBy: { name: string } | null }[]
  refunds: RefundEntry[]
  totalRefunded: number
  netPaid: number
  auditLogs: AuditEntry[]
  upfrontDue: number
  adjustments: { credits: number; replacementTransport: number; holdoverFees?: number }
  nextPayment: NextPayment | null
  /** Machines were swapped or removed after the quote went out. */
  changedSinceQuote: boolean
  trackingKey: string
  /** Today's rules: what sending the quote now would fix on this booking, and the limits these forms work within. */
  currentRules: { vatRate: number; deliveryBasis: 'ONE_WAY' | 'ROUND_TRIP'; deliveryTerm: string; breakdownCreditDivisor: number; minHireMonths: number; maxHireMonths: number; minHireDays: number; maxHireDays: number; reminderDays: number }
  nextStatuses: BookingStatus[]
}

export interface Agreement {
  /** The version new clients accept now. */
  live: string
  newest: Terms
  isDraft: boolean
  questions: string[]
}

export interface ApprovalResult {
  warnings?: string[]
}

export interface CashFlowPoint {
  bucket: string
  label: string
  grossCollectionsKes: number
  refundsKes: number
  netCollectionsKes: number
}

export interface UnpaidBalanceRow {
  rank: number
  bookingId: string
  referenceCode: string
  clientName: string
  companyName: string
  clientPhone: string | null
  status: BookingStatus
  dueNowKes: number
  notYetDueKes: number
  daysLate: number
  holdoverFeeKes: number
  etimsInvoiceRef: string | null
}

export interface UnitUtilisationRow {
  fleetItemId: string
  unitLabel: string
  name: string
  registrationOrAssetCode: string
  category: FleetCategory
  daysInRange: number
  outageDays: number
  availableDays: number
  daysOnSite: number
  utilisationPct: number | null
  openOutage: boolean
  openOutageReason: string | null
}

export interface DowntimeRow {
  rank: number
  fleetItemId: string
  unitLabel: string
  category: FleetCategory
  outageDays: number
  breakdownCount: number
  openOutage: boolean
  openOutageReason: string | null
}

export interface CategoryRankingRow {
  rank: number
  category: FleetCategory
  revenueKes: number
  revenueSharePct: number
  bookingCount: number
  unitCount: number
  outageDays: number
}

export interface TopUnitRow {
  rank: number
  fleetItemId: string
  unitLabel: string
  category: FleetCategory
  revenueKes: number
  bookingCount: number
}

export interface FinanceReport {
  range: { from: string; to: string; daysInRange: number; granularity: 'daily' | 'monthly' }
  totals: {
    grossCollectionsKes: number
    refundsKes: number
    netCollectionsKes: number
    dueNowKes: number
    notYetDueKes: number
  }
  cashFlowSeries: CashFlowPoint[]
  unpaidBalances: UnpaidBalanceRow[]
  unitUtilisation: UnitUtilisationRow[]
  downtimeRanking: DowntimeRow[]
  categoryRanking: CategoryRankingRow[]
  topUnits: TopUnitRow[]
}

export interface StaffMember {
  id: string
  name: string
  email: string
  role: StaffRole
  active: boolean
  createdAt: string
  updatedAt: string
}

export interface StaffAuditEntry {
  id: string
  action: string
  metadata: Record<string, unknown> | null
  createdAt: string
  staffUser: { id: string; name: string } | null
}

export interface StaffListResponse {
  items: StaffMember[]
  summary: {
    total: number
    activeCount: number
    adminCount: number
  }
  recentActivity: StaffAuditEntry[]
}
