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

/**
 * Corrects one unit that was saved with its name misspelt, under Cargo trucks, at a pickup's rate.
 * It only touches the record while the misspelt name is still there, so it runs once and never
 * overwrites a later edit. The rate is the middle of the usual range for a 20-tonne excavator.
 */
const MISFILED_EXCAVATOR = { registrationOrAssetCode: 'KVF 20345', name: 'Ecavator' }
const EXCAVATOR_FIX = {
  name: 'Hydraulic Excavator',
  category: 'HEAVY_EXCAVATION',
  meterUnit: 'HOURS',
  monthlyRateKes: 1_250_000,
  estimatedMobilizationKes: 75_000,
} as const

async function fixMisfiledExcavator() {
  const unit = await prisma.fleetItem.findFirst({ where: MISFILED_EXCAVATOR })
  if (!unit) return
  const before = Object.fromEntries(Object.keys(EXCAVATOR_FIX).map((key) => [key, unit[key as keyof typeof EXCAVATOR_FIX]]))
  await prisma.$transaction([
    prisma.fleetItem.update({ where: { id: unit.id }, data: EXCAVATOR_FIX }),
    prisma.auditLog.create({ data: { fleetItemId: unit.id, action: 'UNIT_UPDATED', metadata: { source: 'seed', before, after: EXCAVATOR_FIX } } }),
  ])
  console.log(`Fleet: corrected ${unit.registrationOrAssetCode} to ${EXCAVATOR_FIX.name}. Check its rate and specs in /staff/fleet.`)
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
  await fixMisfiledExcavator()
  await seedStaff()
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
