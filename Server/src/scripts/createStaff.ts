import 'dotenv/config'
import bcrypt from 'bcryptjs'
import { prisma } from '../lib/prisma'

// Usage: npm run create-staff -- "Full Name" email@company.com 'a-long-password'
async function main() {
  const [name, email, password] = process.argv.slice(2)
  if (!name || !email || !password) {
    console.error('Usage: npm run create-staff -- "Full Name" email@company.com "password"')
    process.exit(1)
  }
  if (password.length < 10) {
    console.error('Password must be at least 10 characters.')
    process.exit(1)
  }
  const passwordHash = await bcrypt.hash(password, 12)
  await prisma.staffUser.upsert({
    where: { email },
    update: { name, passwordHash },
    create: { name, email, passwordHash, role: 'admin' },
  })
  console.log(`Staff account ready: ${email}`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
