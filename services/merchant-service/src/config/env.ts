import { getGatewayPublicKey, loadSecretEnvironment } from 'finvault-internal-auth'
import 'dotenv/config'
import { z } from 'zod'
loadSecretEnvironment(['INTERNAL_KEY', 'MERCHANT_QR_SECRET'])

const schema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3003),
  DATABASE_URL: z.string().min(1),
  INTERNAL_KEY: z.string().min(32),
  MERCHANT_QR_SECRET: z.string().min(32),
  MERCHANT_QR_TTL_MS: z.coerce.number().int().positive().optional(),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  CLIENT_URL: z.string().url().default('http://localhost:5173'),
  WALLET_SERVICE_URL: z.string().url().default('http://wallet-service:3004'),
  AUTH_SERVICE_URL: z.string().url().default('http://auth-service:3001'),
  PAYMENT_SERVICE_URL: z.string().url().default('http://payment-service:3005'),
  RABBITMQ_URL: z.string().url().optional(),
  EVENT_EXCHANGE: z.string().min(1).default('finvault.events'),
  EVENT_MAX_RETRIES: z.coerce.number().int().min(1).max(10).default(5),
  EVENT_RETRY_MS: z.coerce.number().int().min(100).max(60000).default(2000),
  OUTBOX_POLL_MS: z.coerce.number().int().min(100).default(1000),
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().min(1).optional(),
  S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  S3_FORCE_PATH_STYLE: z.enum(['true', 'false']).default('true')
})
const parsed = schema.safeParse(process.env)
if (!parsed.success) {
  throw new Error('Invalid environment: ' + parsed.error.issues.map(issue => issue.path.join('.')).join(', '))
}
getGatewayPublicKey() // Fail startup if verification keys are misconfigured.
const config = parsed.data
export const env = {
  port: config.PORT, databaseUrl: config.DATABASE_URL,
  internalKey: config.INTERNAL_KEY,
  merchantQrSecret: config.MERCHANT_QR_SECRET,
  merchantQrTtlMs: config.MERCHANT_QR_TTL_MS ?? null,
  nodeEnv: config.NODE_ENV, clientUrl: config.CLIENT_URL,
  walletServiceUrl: config.WALLET_SERVICE_URL,
  authServiceUrl: config.AUTH_SERVICE_URL,
  paymentServiceUrl: config.PAYMENT_SERVICE_URL,
  rabbitmqUrl: config.RABBITMQ_URL, eventExchange: config.EVENT_EXCHANGE,
  eventMaxRetries: config.EVENT_MAX_RETRIES, eventRetryMs: config.EVENT_RETRY_MS,
  outboxPollMs: config.OUTBOX_POLL_MS,
  s3: { endpoint: config.S3_ENDPOINT, region: config.S3_REGION, bucket: config.S3_BUCKET,
    accessKeyId: config.S3_ACCESS_KEY_ID, secretAccessKey: config.S3_SECRET_ACCESS_KEY,
    forcePathStyle: config.S3_FORCE_PATH_STYLE === 'true' }
}
