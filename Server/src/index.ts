import { createApp } from './app'
import { config } from './config'
import { startLeaseExpiryWorker } from './lib/lease-expiry'
import { flushNotifications } from './lib/notifications'
import { prisma } from './lib/prisma'
import { describeError } from './middleware/errors'

const server = createApp().listen(config.port, (error?: Error) => {
  // Express 5 also calls this when listening FAILS. Ignoring `error` would print "running" for a dead server.
  if (error) {
    const inUse = (error as NodeJS.ErrnoException).code === 'EADDRINUSE'
    console.error(inUse ? `\nPort ${config.port} is already in use. Stop the other process (lsof -i :${config.port}) or set PORT in Server/.env.\n` : error)
    process.exit(1)
  }
  console.log(`API listening on http://localhost:${config.port}`)
  void checkDatabase()
})
const stopWorker = startLeaseExpiryWorker()

async function checkDatabase() {
  try {
    await prisma.booking.findFirst()
    const staff = await prisma.staffUser.count({ where: { isActive: true } })
    console.log(staff ? 'Database ready.' : 'Database ready, but there are no staff accounts. Run `npm run db:seed`.')
  } catch (error) {
    console.error(`\nDATABASE PROBLEM: ${describeError(error).body.error}\n`)
  }
}

let closing = false
async function shutdown() {
  if (closing) return
  closing = true
  stopWorker()
  server.close()
  await flushNotifications()
  await prisma.$disconnect()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
