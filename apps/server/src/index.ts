import { buildServer } from './server.js'

const host = process.env.HOST ?? '127.0.0.1'
const port = Number.parseInt(process.env.PORT ?? '3000', 10)
const phaseTimeoutMs = Number.parseInt(process.env.PHASE_TIMEOUT_MS ?? '8000', 10)
const botDelayMs = Number.parseInt(process.env.BOT_DELAY_MS ?? '120', 10)

const app = buildServer({
  logger: process.env.LOG_LEVEL !== undefined,
  sessionOptions: {
    phaseTimeoutMs: Number.isFinite(phaseTimeoutMs) && phaseTimeoutMs > 0 ? phaseTimeoutMs : 8_000,
    botDelayMs: Number.isFinite(botDelayMs) && botDelayMs >= 0 ? botDelayMs : 120,
  },
})

try {
  await app.listen({ host, port })
} catch (error) {
  app.log.error(error)
  process.exitCode = 1
}
