import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { config } from '../config'
import { poolConfig } from './prisma-config'

export const prisma = new PrismaClient({
  adapter: new PrismaPg(poolConfig(config.databaseUrl, config.databaseCaCert)),
  transactionOptions: { maxWait: 10_000, timeout: 20_000 },
})
