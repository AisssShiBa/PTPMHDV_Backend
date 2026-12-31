import app from './app'
import { env } from './config/env'
import { prisma } from './config/prisma'
import { startAutoSettlementScheduler } from './services/merchant-settlement.service'

async function startServer() {
  await prisma.$connect()
  const stopSettlementScheduler = startAutoSettlementScheduler()
  const server = app.listen(env.port, () => console.log('merchant-service listening on ' + env.port))
  let stopping = false
  const shutdown = () => {
    if (stopping) return
    stopping = true
    stopSettlementScheduler()
    server.close(async () => {
      await prisma.$disconnect()
    })
    setTimeout(() => process.exit(1), 15000).unref()
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}
startServer().catch(() => { console.error(JSON.stringify({ code: 'STARTUP_FAILED' })); process.exitCode = 1 })
