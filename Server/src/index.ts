import type { Server } from 'node:http'
import { createApp } from './app'
import { config } from './config'
import { AgreementError, liveAgreement } from './lib/agreements'
import { startLeaseExpiryWorker } from './lib/lease-expiry'
import { flushNotifications } from './lib/notifications'
import { prisma } from './lib/prisma'
import { disagreements } from './lib/rule-check'
import { describeError } from './middleware/errors'
import { business, rules, showcase } from './settings'

/** Nothing starts while the agreement files disagree with what clients have accepted. */
async function checkAgreement() {
  try {
    const agreement = await liveAgreement()
    for (const text of disagreements(agreement, rules)) console.warn(`[rules] ${text}`)
  } catch (error) {
    if (!(error instanceof AgreementError)) return // The database is not answering. It may come back, and checkDatabase() says what to fix.
    console.error(`\nThe server cannot start. ${error.message}\n`)
    process.exit(1)
  }
}

async function checkDatabase() {
  try {
    await prisma.booking.findFirst()
    const staff = await prisma.staffUser.count({ where: { isActive: true } })
    const plates = new Set((await prisma.fleetItem.findMany({ select: { registrationOrAssetCode: true } })).map((u) => u.registrationOrAssetCode))
    for (const plate of Object.keys(showcase.machines).filter((p) => !plates.has(p))) console.warn(`[showcase] content/showcase.ts describes ${plate}, but no machine in the fleet has that code.`)
    console.log(staff ? 'Database ready.' : 'Database ready, but there are no staff accounts. Run `npm run db:seed`.')
  } catch (error) {
    console.error(`\nDATABASE PROBLEM: ${describeError(error).body.error}\n`)
  }
}

let server: Server | undefined
let stopWorker = () => {}
let closing = false
async function shutdown() {
  if (closing) return
  closing = true
  stopWorker()
  server?.close()
  await flushNotifications()
  await prisma.$disconnect()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

// Texts are cut to fit one segment with a company name and web address of 35 characters together. Longer ones need two, and cost double.
const branding = business.name.length + config.publicSiteUrl.length
if (branding > 35) console.warn(`[sms] The company name and PUBLIC_SITE_URL have ${branding} characters together. Above 35, SMS with a booking link cost double.`)

if (business.demo) console.warn('[settings] Running with made-up contact and payment details. A real company sets its own in content/business.ts.')
else if (!business.payments.paybill && !business.payments.bankAccountNumber) console.warn('[settings] No payment details set: quotes will ask clients to wait until you send them.')

void checkAgreement().then(() => {
 if (closing) return
  server = createApp().listen(config.port, '0.0.0.0', (error?: Error) => {
    // Express 5 also calls this when listening FAILS. Ignoring `error` would print "running" for a dead server.
    if (error) {
      const inUse = (error as NodeJS.ErrnoException).code === 'EADDRINUSE'
      console.error(inUse ? `\nPort ${config.port} is already in use. Stop the other process (lsof -i :${config.port}) or set PORT in Server/.env.\n` : error)
      process.exit(1)
    }
    console.log(`API listening on http://0.0.0.0:${config.port}`)
    void checkDatabase()
  })
  stopWorker = startLeaseExpiryWorker()
})
