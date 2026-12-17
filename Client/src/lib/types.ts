export type BookingStatus = 'PENDING_REVIEW' | 'QUOTED' | 'APPROVED' | 'PAID' | 'ACTIVE' | 'OVERDUE' | 'COMPLETED' | 'REJECTED' | 'CANCELLED'
/** One machine's place in its booking. */
export type ItemStatus = 'PENDING' | 'RESERVED' | 'ON_SITE' | 'RETURNED' | 'CANCELLED'
export type FleetCategory = 'LIGHT_COMMERCIAL' | 'MEDIUM_CARGO' | 'HEAVY_HAULAGE' | 'EARTHMOVING' | 'HEAVY_EXCAVATION'
export type MeterUnit = 'HOURS' | 'KM'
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
  estimatedMobilizationKes: number
  imageUrl: string | null
  availability: 'AVAILABLE' | 'LEASED'
}

export interface PaymentInstructions {
  accountReference: string
  mpesa: { paybill: string; limitNote: string } | null
  bank: { bankName: string | null; branch: string | null; accountName: string; accountNumber: string; swift: string | null } | null
  contact: { phone: string | null; email: string | null }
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
export interface TrackedMachine {
  id: string
  name: string
  category: FleetCategory
  registrationOrAssetCode: string
  meterUnit: MeterUnit
  itemStatus: ItemStatus
  startDate: string | null
  durationMonths: number
  activatedAt: string | null
  endDate: string | null
  /** Still on site after its end date. */
  overdue: boolean
  returnedAt: string | null
  monthlyRate: number
  mobilizationFee: number | null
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
  quote: { rental: number; mobilization: number; vatAmount: number | null; total: number; upfrontDue: number } | null
  amountPaid: number
  payments: { reference: string; amountKes: number; date: string }[]
  paymentInstructions: PaymentInstructions | null
  terms: Terms
  termsAcceptedAt: string | null
}
export type TrackedBooking = LimitedBooking | FullBooking

// --- Staff ------------------------------------------------------------------

export interface FleetItem {
  id: string
  name: string
  category: FleetCategory
  registrationOrAssetCode: string
  specs: Record<string, string>
  monthlyRateKes: number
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
export interface FleetListItem extends FleetItem {
  lockedBy: { id: string; referenceCode: string; companyName: string; itemStatus: ItemStatus; endDate: string | null } | null
  /** Requests and quotes still waiting for this unit. */
  openRequests: number
}

export interface InquiryList {
  items: { id: string; name: string; phone: string; message: string; createdAt: string; handledAt: string | null; handledBy: { name: string } | null }[]
  /** How many are still waiting, whichever view is listed. */
  open: number
}

interface BookingItemBase {
  id: string
  itemStatus: ItemStatus
  startDate: string | null
  durationMonths: number
  activatedAt: string | null
  endDate: string | null
  returnedAt: string | null
  monthlyRateSnapshot: number
  mobilizationFee: number | null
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
  createdAt: string
  items: (BookingItemBase & { fleetItem: Pick<FleetItem, 'id' | 'name' | 'registrationOrAssetCode' | 'category'> })[]
}
export interface BookingList {
  items: BookingRow[]
  total: number
  page: number
  pageSize: number
  counts: Partial<Record<BookingStatus, number>>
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
  /** Another booking that has this machine, while this one is still waiting for approval. */
  lockedBy: { id: string; referenceCode: string; status: BookingStatus } | null
}
export interface BookingDetail extends Omit<BookingRow, 'items'> {
  items: BookingItem[]
  kraPin: string | null
  clientEmail: string
  clientPhone: string | null
  vatEnabled: boolean
  vatAmount: number | null
  termsAcceptedAt: string | null
  termsVersion: string | null
  staffNotes: string | null
  closureReason: string | null
  payments: { id: string; method: string; mpesaOrBankRef: string; amountKes: number; createdAt: string; verifiedBy: { name: string } | null }[]
  auditLogs: AuditEntry[]
  upfrontDue: number
  /** Machines were swapped or removed after the quote went out. */
  changedSinceQuote: boolean
  trackingKey: string
  nextStatuses: BookingStatus[]
}
