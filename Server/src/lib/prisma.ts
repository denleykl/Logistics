import { PrismaClient } from '@prisma/client'

// Reuse a single Prisma instance across hot reloads in development
// so we don't open a new DB connection pool on every file save.
const globalForPrisma = global as unknown as { prisma?: PrismaClient }

export const prisma = globalForPrisma.prisma ?? new PrismaClient({
  transactionOptions: { maxWait: 10000, timeout: 20000 },
})

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma
}
