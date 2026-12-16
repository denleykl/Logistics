import 'dotenv/config'
import { prisma } from '../lib/prisma'

async function time(label: string, fn: () => Promise<unknown>) {
  const t = Date.now()
  await fn()
  console.log(`${label}: ${Date.now() - t} ms`)
}

async function main() {
  await time('connect + SELECT 1 (first)', () => prisma.$queryRaw`SELECT 1`)
  await time('SELECT 1 (second)', () => prisma.$queryRaw`SELECT 1`)
  await time('staffUser.findUnique', () =>
    prisma.staffUser.findUnique({ where: { email: 'denleykl@test.com' } }),
  )
}

main().catch(console.error).finally(() => prisma.$disconnect())
