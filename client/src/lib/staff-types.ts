export type BookingStatus = 'PENDING_REVIEW' | 'QUOTED' | 'APPROVED' | 'PAID' | 'ACTIVE' | 'COMPLETED' | 'REJECTED' | 'CANCELLED' | 'ON_HOLD'
export type VehicleStatus = 'AVAILABLE' | 'BOOKED' | 'MAINTENANCE' | 'INACTIVE'
export type DriverStatus = 'AVAILABLE' | 'ON_DUTY' | 'OFF_DUTY'

export interface Vehicle {
  id: string
  plate: string
  type: string
  category: 'TRUCK' | 'HEAVY_MACHINERY' | 'PICKUP' | 'TRAILER'
  status: VehicleStatus
  monthlyRate: number | string
  capacitySpecs: string | null
  requiredLicenseClass: string | null
  lastService: string | null
  nextService: string | null
  inspectionExpiry: string | null
  insuranceExpiry: string | null
}

export interface Driver {
  id: string
  name: string
  phone: string
  licenseClass: string | null
  licenseExpiry: string | null
  medicalExpiry: string | null
  status: DriverStatus
}

export interface Booking {
  id: string
  referenceCode: string
  customerName: string
  customerEmail: string
  customerPhone: string | null
  company: string | null
  companyName: string
  kraPin: string | null
  cargoType: string | null
  origin: string | null
  destination: string | null
  message: string
  workDescription: string
  status: BookingStatus
  vehicleId: string | null
  driverId: string | null
  leaseMonths: number
  baseMonthlyRate: number | string
  finalMonthlyRate: number | string | null
  mobilizationFee: number | string
  finalQuotedAmount: number | string | null
  isWetLease: boolean
  paymentStatus: 'UNPAID' | 'PARTIAL' | 'PAID' | 'OVERDUE'
  expectedStartDate: string | null
  startDate: string | null
  endDate: string | null
  driver: Driver | null
  vehicle: Vehicle | null
  createdAt: string
}

export const STATUSES: { key: BookingStatus; label: string }[] = [
  { key: 'PENDING_REVIEW', label: 'Pending review' },
  { key: 'QUOTED', label: 'Quoted' },
  { key: 'APPROVED', label: 'Approved / awaiting payment' },
  { key: 'PAID', label: 'Paid / ready to start' },
  { key: 'ACTIVE', label: 'Active leases' },
  { key: 'COMPLETED', label: 'Completed' },
  { key: 'ON_HOLD', label: 'On hold' },
  { key: 'CANCELLED', label: 'Cancelled' },
  { key: 'REJECTED', label: 'Rejected' },
]
