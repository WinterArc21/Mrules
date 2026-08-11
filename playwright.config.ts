import { existsSync } from 'node:fs'

import { defineConfig } from '@playwright/test'

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:4173'
const useExternalServer = process.env.PLAYWRIGHT_BASE_URL !== undefined
const hasE2eDirectory = existsSync('apps/e2e')

export default defineConfig({
  testDir: './apps/e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  ...(process.env.CI ? { workers: 1 } : {}),
  use: {
    baseURL,
    screenshot: 'only-on-failure',
    trace: 'on-first-retry',
    video: 'retain-on-failure',
  },
  ...(useExternalServer || !hasE2eDirectory
    ? {}
    : {
        webServer: {
          command: 'PORT=4173 pnpm --filter @minority/web dev',
          url: baseURL,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
      }),
})
