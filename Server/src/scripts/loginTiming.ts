import 'dotenv/config'
import bcrypt from 'bcryptjs'
import { prisma } from '../lib/prisma'

async function main() {
  const staff = await prisma.staffUser.findUnique({ where: { email: 'denleykl@test.com' } })
  if (!staff) return console.log('No such staff user in THIS database')
  const t = Date.now()
  const ok = await bcrypt.compare('1234567890', staff.passwordHash)
  console.log(`bcrypt.compare: ${Date.now() - t} ms (match: ${ok})`)
}
main().catch(console.error).finally(() => prisma.$disconnect())
