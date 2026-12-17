import type { Prisma } from '@prisma/client'
import { business } from '../settings'
import { nairobiYear } from './dates'

/** Issues the next PREFIX-YYYY-NNNN. The upsert locks the year's row, so two requests never share a number. */
export async function nextReferenceCode(tx: Prisma.TransactionClient): Promise<string> {
  const year = nairobiYear()
  const [row] = await tx.$queryRaw<{ lastValue: number }[]>`
    INSERT INTO "ReferenceCounter" ("year", "lastValue") VALUES (${year}, 1)
    ON CONFLICT ("year") DO UPDATE SET "lastValue" = "ReferenceCounter"."lastValue" + 1
    RETURNING "lastValue"`
  return `${business.referencePrefix}-${year}-${String(row.lastValue).padStart(4, '0')}`
}
