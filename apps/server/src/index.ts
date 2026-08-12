import { buildServer } from './server.js'

const host = process.env.HOST ?? '127.0.0.1'
const port = Number.parseInt(process.env.PORT ?? '3000', 10)
const botDelayMs = Number.parseInt(process.env.BOT_DELAY_MS ?? '120', 10)

function positiveMs(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? '', 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

const phaseTimeoutMs = positiveMs('PHASE_TIMEOUT_MS', 60_000)

const app = buildServer({
  logger: process.env.LOG_LEVEL !== undefined,
  sessionOptions: {
    phaseTimeoutMs,
    phaseDurationsMs: {
      forecast: positiveMs('FORECAST_TIMEOUT_MS', phaseTimeoutMs),
      final: positiveMs('FINAL_TIMEOUT_MS', phaseTimeoutMs),
      switch: positiveMs('SWITCH_TIMEOUT_MS', 20_000),
    },
    botDelayMs: Number.isFinite(botDelayMs) && botDelayMs >= 0 ? botDelayMs : 120,
  },
})

try {
  await app.listen({ host, port })
} catch (error) {
  app.log.error(error)
  process.exitCode = 1
}
