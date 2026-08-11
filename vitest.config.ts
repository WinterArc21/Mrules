import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    globals: false,
    include: [
      'apps/**/src/**/*.{test,spec}.{ts,tsx}',
      'packages/**/src/**/*.{test,spec}.{ts,tsx}',
      '**/test/**/*.{test,spec}.{ts,tsx}',
    ],
    passWithNoTests: true,
    testTimeout: 10_000,
    hookTimeout: 10_000,
  },
})
