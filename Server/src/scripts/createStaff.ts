import bcrypt from 'bcryptjs'
import { StaffRole } from '@prisma/client'
import { prisma } from '../lib/prisma'

// npm run create-staff -- "Full Name" email@company.com ROLE
// The password is read from STAFF_PASSWORD so that it stays out of shell history and process lists.
async function main() {
  const [name, rawEmail, rawRole = 'OPERATIONS'] = process.argv.slice(2)
  const role = rawRole.toUpperCase() as StaffRole
  const password = process.env.STAFF_PASSWORD ?? ''
  if (!name || !rawEmail || !(role in StaffRole)) {
    throw new Error(`Usage: STAFF_PASSWORD=... npm run create-staff -- "Full Name" email@company.com [${Object.keys(StaffRole).join('|')}]`)
  }
  if (password.length < 10) throw new Error('Set STAFF_PASSWORD to a password of at least 10 characters.')

  const email = rawEmail.trim().toLowerCase()
  const passwordHash = await bcrypt.hash(password, 12)
  await prisma.staffUser.upsert({
    where: { email },
    update: { name, passwordHash, role, isActive: true },
    create: { name, email, passwordHash, role },
  })
  console.log(`Staff account ready: ${email} (${role})`)
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
