export type BookingStatus = 'PENDING_REVIEW' | 'QUOTED' | 'APPROVED' | 'PAID' | 'ACTIVE' | 'OVERDUE' | 'COMPLETED' | 'REJECTED' | 'CANCELLED'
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
  machine: { name: string; category: FleetCategory }
}
export interface FullBooking extends TrackedBase {
  access: 'full'
  machine: { name: string; category: FleetCategory; registrationOrAssetCode: string; meterUnit: MeterUnit }
  clientName: string
  companyName: string
  siteLocation: string
  durationMonths: number
  startDate: string | null
  activatedAt: string | null
  endDate: string | null
  holdExpiresAt: string | null
  closureReason: string | null
  startMeterReading: number | null
  endMeterReading: number | null
  monthlyRate: number
  quote: { rental: number; mobilizationFee: number; vatAmount: number | null; total: number; upfrontDue: number } | null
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
  lockedBy: { id: string; referenceCode: string; status: BookingStatus; companyName: string; endDate: string | null } | null
  /** Requests and quotes still waiting for this unit. */
  openRequests: number
}

export interface InquiryList {
  items: { id: string; name: string; phone: string; message: string; createdAt: string; handledAt: string | null; handledBy: { name: string } | null }[]
  /** How many are still waiting, whichever view is listed. */
  open: number
}

export interface BookingRow {
  id: string
  referenceCode: string
  status: BookingStatus
  clientName: string
  companyName: string
  siteLocation: string
  durationMonths: number
  startDate: string | null
  endDate: string | null
  holdExpiresAt: string | null
  monthlyRateSnapshot: number
  totalQuoteAmount: number | null
  amountPaid: number | null
  createdAt: string
  fleetItem: Pick<FleetItem, 'id' | 'name' | 'registrationOrAssetCode' | 'category'>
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
export interface BookingDetail extends Omit<BookingRow, 'fleetItem'> {
  fleetItem: FleetItem
  kraPin: string | null
  clientEmail: string
  clientPhone: string | null
  mobilizationFee: number | null
  vatAmount: number | null
  termsAccepted: boolean
  termsAcceptedAt: string | null
  termsVersion: string | null
  startMeterReading: number | null
  endMeterReading: number | null
  handoverNotes: string | null
  staffNotes: string | null
  closureReason: string | null
  activatedAt: string | null
  completedAt: string | null
  payments: { id: string; method: string; mpesaOrBankRef: string; amountKes: number; createdAt: string; verifiedBy: { name: string } | null }[]
  auditLogs: AuditEntry[]
  upfrontDue: number
  lockedBy: { id: string; referenceCode: string; status: BookingStatus } | null
  nextStatuses: BookingStatus[]
}
