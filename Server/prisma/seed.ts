import { randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import type { Prisma } from '@prisma/client'
import { prisma } from '../src/lib/prisma'

/**
 * Safe to run repeatedly. Units that already exist are left exactly as they are, so re-seeding never
 * undoes a rate, meter reading or maintenance flag that staff have changed.
 */
const FLEET: Prisma.FleetItemCreateInput[] = [
  {
    name: 'Toyota Hilux Double Cab 4x4',
    category: 'LIGHT_COMMERCIAL',
    registrationOrAssetCode: 'KDL 417M',
    monthlyRateKes: 220_000,
    estimatedMobilizationKes: 5_000,
    meterUnit: 'KM',
    currentMeterReading: 48_200,
    specs: { Year: '2022', Payload: '1,000 kg', Engine: '2.4 L diesel', Drive: '4x4', Seats: '5' },
  },
  {
    name: 'Isuzu D-Max Double Cab 4x4',
    category: 'LIGHT_COMMERCIAL',
    registrationOrAssetCode: 'KDJ 082T',
    monthlyRateKes: 190_000,
    estimatedMobilizationKes: 5_000,
    meterUnit: 'KM',
    currentMeterReading: 71_650,
    specs: { Year: '2021', Payload: '1,050 kg', Engine: '2.5 L diesel', Drive: '4x4', Seats: '5' },
  },
  {
    name: 'Mitsubishi Fuso Canter',
    category: 'MEDIUM_CARGO',
    registrationOrAssetCode: 'KDH 655P',
    monthlyRateKes: 330_000,
    estimatedMobilizationKes: 10_000,
    meterUnit: 'KM',
    currentMeterReading: 96_400,
    specs: { Year: '2020', Payload: '7 tonnes', Body: 'Dropside, 18 ft', Engine: '4.2 L diesel' },
  },
  {
    name: 'Isuzu FRR',
    category: 'MEDIUM_CARGO',
    registrationOrAssetCode: 'KDG 230B',
    monthlyRateKes: 390_000,
    estimatedMobilizationKes: 12_000,
    meterUnit: 'KM',
    currentMeterReading: 88_120,
    specs: { Year: '2021', Payload: '10 tonnes', Body: 'High-sided, 21 ft', Engine: '5.2 L diesel' },
  },
  {
    name: 'Sinotruk Howo Tipper',
    category: 'HEAVY_HAULAGE',
    registrationOrAssetCode: 'KDK 904H',
    monthlyRateKes: 620_000,
    estimatedMobilizationKes: 25_000,
    meterUnit: 'KM',
    currentMeterReading: 62_900,
    specs: { Year: '2021', Payload: '30 tonnes', 'Body volume': '20 m³', Axles: '6x4', Engine: '371 hp diesel' },
  },
  {
    name: 'Sinotruk Howo Tipper',
    category: 'HEAVY_HAULAGE',
    registrationOrAssetCode: 'KDN 412J',
    monthlyRateKes: 620_000,
    estimatedMobilizationKes: 25_000,
    meterUnit: 'KM',
    currentMeterReading: 41_300,
    specs: { Year: '2022', Payload: '30 tonnes', 'Body volume': '20 m³', Axles: '6x4', Engine: '371 hp diesel' },
  },
  {
    name: 'JCB 3CX Backhoe Loader',
    category: 'EARTHMOVING',
    registrationOrAssetCode: 'KHMA 318C',
    monthlyRateKes: 720_000,
    estimatedMobilizationKes: 40_000,
    meterUnit: 'HOURS',
    currentMeterReading: 3_420,
    specs: { Year: '2021', 'Operating weight': '8,070 kg', 'Loader bucket': '1.0 m³', 'Dig depth': '4.3 m', Engine: '92 hp diesel' },
  },
  {
    name: 'CAT 320 Hydraulic Excavator',
    category: 'HEAVY_EXCAVATION',
    registrationOrAssetCode: 'KHMA 552E',
    monthlyRateKes: 1_250_000,
    estimatedMobilizationKes: 75_000,
    meterUnit: 'HOURS',
    currentMeterReading: 5_185,
    specs: { Year: '2020', 'Operating weight': '20 tonnes', Bucket: '1.0 m³', 'Dig depth': '6.7 m', Engine: '158 hp diesel' },
  },
]

/** Removes the test unit KVF 20345. If a booking refers to it, the history is kept and the unit is hidden instead. */
async function removeTestUnit() {
  const unit = await prisma.fleetItem.findUnique({ where: { registrationOrAssetCode: 'KVF 20345' }, include: { _count: { select: { bookingItems: true, swaps: true, breakdowns: true } } } })
  if (!unit) return
  if (Object.values(unit._count).every((n) => n === 0)) {
    await prisma.fleetItem.delete({ where: { id: unit.id } })
    console.log('Fleet: removed the test unit KVF 20345.')
  } else if (!unit.isBlacklisted) {
    await prisma.fleetItem.update({ where: { id: unit.id }, data: { isBlacklisted: true, blacklistReason: 'Test unit, kept only for its booking history.', blacklistedAt: new Date() } })
    console.log('Fleet: KVF 20345 has bookings, so it was taken off the catalog instead of removed.')
  }
}

const STAFF = { email: 'denleykl@test.com', name: 'Denley', role: 'ADMIN' } as const

async function seedStaff() {
  const chosen = process.env.SEED_STAFF_PASSWORD
  if (chosen && chosen.length < 10) throw new Error('SEED_STAFF_PASSWORD must be at least 10 characters.')
  const existing = await prisma.staffUser.findUnique({ where: { email: STAFF.email } })
  if (existing && !chosen) return console.log(`Staff: ${STAFF.email} already exists, password unchanged.`)

  const password = chosen ?? randomBytes(12).toString('base64url')
  const passwordHash = await bcrypt.hash(password, 12)
  await prisma.staffUser.upsert({ where: { email: STAFF.email }, update: { passwordHash, isActive: true }, create: { ...STAFF, passwordHash } })
  console.log(chosen ? `Staff: ${STAFF.email} ready, using SEED_STAFF_PASSWORD.` : `Staff: ${STAFF.email} created. Password (shown once): ${password}`)
}

async function main() {
  for (const item of FLEET) {
    await prisma.fleetItem.upsert({ where: { registrationOrAssetCode: item.registrationOrAssetCode }, update: {}, create: item })
  }
  console.log(`Fleet: ${FLEET.length} units present.`)
  await removeTestUnit()
  await seedStaff()
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
