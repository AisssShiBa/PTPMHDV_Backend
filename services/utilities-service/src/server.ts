import { env } from './config/env'
import { prisma } from './config/prisma'
import { createDefaultAppOptions, createUtilityApp } from './app'
import { startUtilityEventsConsumer } from './services/utilityEventsConsumer'
import { createRecoveryJob } from './services/recoveryService'
import { startUtilityOutboxPublisher } from './services/utilityOutbox'
import { BillProviderService, PrismaBillRepository } from './services/billProviderService'
import { generateNextDaySchedules } from './services/travelScheduleService'

const dependencies = createDefaultAppOptions()
const app = createUtilityApp(dependencies)

async function start() {
  await prisma.$connect()
  const server = app.listen(env.port, () => {
    console.log(`utilities-service listening on ${env.port}`)
  })

  const consumer = startUtilityEventsConsumer({
    paymentClient: dependencies.paymentClient,
    providerClient: dependencies.providerClient
  })
  const publisherStop = new AbortController()
  const publisher = env.rabbitmqUrl ? startUtilityOutboxPublisher(env.rabbitmqUrl, publisherStop.signal) : Promise.resolve()
  const recovery = createRecoveryJob(
    {
      paymentClient: dependencies.paymentClient,
      providerClient: dependencies.providerClient
    },
    {
      enabled: env.recoveryEnabled,
      intervalMs: env.recoveryIntervalMs,
      staleMs: env.recoveryStaleMs
    }
  )

  const billProvider = new BillProviderService(new PrismaBillRepository(prisma))
  const runBillGeneration = async () => {
    try {
      const created = await billProvider.generatePeriodicBills()
      if (created.length > 0) {
        console.log(`[utilities-service] Generated ${created.length} periodic UNPAID bills`)
      }
    } catch (err) {
      console.error('[utilities-service] Periodic bill generation failed:', err)
    }
  }
  let billGenTimer: NodeJS.Timeout | undefined
  if (env.billGenEnabled) {
    void runBillGeneration()
    billGenTimer = setInterval(() => void runBillGeneration(), env.billGenIntervalMs)
  }

  const runTravelScheduleGeneration = async () => {
    try {
      const res = await generateNextDaySchedules()
      if (res.createdCount > 0) {
        console.log(
          `[utilities-service] Generated ${res.createdCount} travel schedules for ${res.datesSeeded.join(', ')}`
        )
      }
    } catch (err) {
      console.error('[utilities-service] Travel schedule generation failed:', err)
    }
  }
  let travelGenTimer: NodeJS.Timeout | undefined
  if (env.travelGenEnabled) {
    void runTravelScheduleGeneration()
    travelGenTimer = setInterval(() => void runTravelScheduleGeneration(), env.travelGenIntervalMs)
  }

  let stopping = false
  const shutdown = () => {
    if (stopping) return
    stopping = true
    if (billGenTimer) clearInterval(billGenTimer)
    if (travelGenTimer) clearInterval(travelGenTimer)
    recovery?.stop()
    publisherStop.abort()
    server.close(async () => {
      await consumer?.stop()
      await publisher
      await prisma.$disconnect()
    })
    setTimeout(() => process.exit(1), 15000).unref()
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}

start().catch(error => {
  console.error(JSON.stringify({ code: 'STARTUP_FAILED', message: String(error?.message ?? '') }))
  process.exitCode = 1
})
