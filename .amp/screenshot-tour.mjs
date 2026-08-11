import { chromium } from 'playwright'

const ORIGIN = 'http://localhost:5173'
const OUT = '.amp/in/artifacts'

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1560, height: 1000 } })
const page = await context.newPage()

async function shot(name, opts = {}) {
  await page.waitForTimeout(opts.settle ?? 400)
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true })
  console.log(`captured ${name}`)
}

// 1. Landing (real transport, no session)
await page.goto(`${ORIGIN}/`)
await page.waitForSelector('.landing-title', { timeout: 15000 })
await page.getByRole('button', { name: 'JOIN', exact: true }).click()
await shot('journey-01-landing')

// 2. Primer opened from the landing link
await page.getByRole('button', { name: /How it works/i }).click()
await page.waitForSelector('.primer-card', { timeout: 5000 })
await shot('journey-02-primer')
await page.getByTestId('primer-next').click() // card 2: smaller side wins
await shot('journey-02b-primer-minority', { settle: 200 })
await page.getByRole('button', { name: 'SKIP' }).click()

// 3. Demo lobby (primer auto-show is consumed already in this context)
await page.goto(`${ORIGIN}/?demo=1`)
await page.waitForSelector('.seat-grid', { timeout: 15000 })
await shot('journey-03-lobby')

// 4. Round 1 READ
await page.getByTestId('start-match').click()
await page.waitForSelector('[data-testid="lock-read"]', { timeout: 10000 })
await page.getByRole('button', { name: 'B', exact: true }).click()
await page.getByRole('button', { name: '2', exact: true }).click()
await shot('journey-04-read')

// 5. Forecast flip theater, then COMMIT
await page.getByTestId('lock-read').click()
await page.waitForSelector('.flip-reveal', { timeout: 5000 })
await shot('journey-05-flip', { settle: 250 })
await page.waitForSelector('[data-testid="lock-commit"]', { timeout: 10000 })
await shot('journey-06-commit')

// 6. Arm HIDE, seal, TWIST
await page.getByRole('button', { name: /^HIDE/ }).click()
await page.getByTestId('lock-commit').click()
await page.waitForSelector('[data-testid="lock-twist"]', { timeout: 10000 })
await shot('journey-07-twist')

// 7. Lock, the front page prints (REVEAL)
await page.getByTestId('lock-twist').click()
await page.waitForSelector('.print-page', { timeout: 10000 })
await shot('journey-08-reveal')

// 8. Continue to the BREATHER
await page.getByTestId('reveal-continue').click()
await page.waitForSelector('.breather-screen', { timeout: 5000 })
await shot('journey-09-breather')

// 9. Match record drawer
await page.getByRole('button', { name: 'RECORD', exact: true }).click()
await page.waitForSelector('.match-record', { timeout: 5000 })
await shot('journey-10-record')
await page.getByRole('button', { name: /Close match record/i }).first().click()

// 10. Fast-forward rounds 2..8
for (let round = 2; round <= 8; round += 1) {
  await page.getByTestId('next-round').click()
  await page.waitForSelector('[data-testid="lock-read"]', { timeout: 15000 })
  if (round === 8) {
    await shot('journey-11-final-round-read')
  }
  await page.getByTestId('lock-read').click()
  await page.waitForSelector('[data-testid="lock-commit"]', { timeout: 15000 })
  await page.getByTestId('lock-commit').click()
  await page.waitForSelector('[data-testid="lock-twist"]', { timeout: 15000 })
  await page.getByTestId('lock-twist').click()
  await page.waitForSelector('.print-page', { timeout: 15000 })
  await page.getByTestId('reveal-continue').click()
  await page.waitForSelector('.breather-screen', { timeout: 15000 })
}

// 11. Finale
await page.getByTestId('next-round').click()
await page.waitForSelector('.finale-screen', { timeout: 15000 })
await shot('journey-12-finale')

// 12. Mobile viewport: READ screen
const mobile = await context.newPage()
await mobile.setViewportSize({ width: 390, height: 844 })
await mobile.goto(`${ORIGIN}/?demo=1`)
await mobile.waitForSelector('.seat-grid', { timeout: 15000 })
await mobile.getByTestId('start-match').click()
await mobile.waitForSelector('[data-testid="lock-read"]', { timeout: 10000 })
await mobile.waitForTimeout(400)
await mobile.screenshot({ path: `${OUT}/journey-13-mobile-read.png`, fullPage: true })
console.log('captured journey-13-mobile-read')

await browser.close()
console.log('tour complete')
