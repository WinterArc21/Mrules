import { mkdirSync } from 'node:fs'

import { expect, test, type Page } from '@playwright/test'

const ARTIFACT_DIR = '.amp/in/artifacts'
const DESKTOP_SCREENSHOT = `${ARTIFACT_DIR}/chamber-desktop-1440.png`
const MOBILE_SCREENSHOT = `${ARTIFACT_DIR}/chamber-mobile-390.png`
const INTERACTION_VIDEO = `${ARTIFACT_DIR}/chamber-interaction.webm`

interface E2ESnapshot {
  readonly sessionId: string
  readonly phase: {
    readonly kind: 'lobby' | 'forecast' | 'final' | 'switch' | 'finished'
    readonly deadline?: number
    readonly durationMs?: number
  }
  readonly public: {
    readonly players: readonly {
      readonly playerId: string
      readonly displayName: string
      readonly forecast?: 'yes' | 'no'
    }[]
    readonly standings?: readonly {
      readonly rank: number
      readonly playerId: string
      readonly seat: number
      readonly score: number
      readonly tokens: number
    }[]
    readonly finalRankings?: readonly {
      readonly rank: number
      readonly playerId: string
      readonly seat: number
      readonly score: number
      readonly tokens: number
    }[]
    readonly currentRound: {
      readonly round: number
      readonly finalTally?: { readonly A: number; readonly B: number }
    } | null
    readonly resolvedHistory: readonly {
      readonly round: number
      readonly results: readonly {
        readonly playerId: string
        readonly forecast: { readonly side: 'yes' | 'no'; readonly wager: number }
        readonly effectiveSide: 'yes' | 'no' | 'hidden'
        readonly abilities: {
          readonly hide: { readonly used: boolean }
          readonly switch: { readonly used: boolean }
        }
      }[]
    }[]
  }
  readonly self: {
    readonly playerId: string
    readonly pending: {
      readonly forecast: object | null
      readonly final: object | null
      readonly switch: object | null
    }
  }
}

async function readSnapshot(page: Page): Promise<E2ESnapshot> {
  return page.evaluate(async () => {
    const raw = window.localStorage.getItem('minority-rule.credentials.v1')
    if (raw === null) {
      throw new Error('The browser did not retain session credentials')
    }
    const credentials = JSON.parse(raw) as { readonly sessionId: string; readonly token: string }
    const response = await fetch(`/api/sessions/${encodeURIComponent(credentials.sessionId)}/snapshot`, {
      headers: { authorization: `Bearer ${credentials.token}` },
    })
    if (!response.ok) {
      throw new Error(`Snapshot request failed with ${response.status}`)
    }
    return await response.json() as E2ESnapshot
  })
}

async function waitForPhase(page: Page, phase: string): Promise<void> {
  await expect(page.locator('.phase-word')).toHaveText(phase, { timeout: 15_000 })
}

async function dismissVerdictIfOpen(page: Page): Promise<void> {
  const overlay = page.locator('.verdict-overlay')
  if (await overlay.isVisible().catch(() => false)) {
    await overlay.getByRole('button', { name: 'CONTINUE' }).click()
    await expect(overlay).toHaveCount(0)
  }
}

async function sealForecast(page: Page): Promise<void> {
  await dismissVerdictIfOpen(page)
  const button = page.getByRole('button', { name: /DECLARE YOUR LEAN/ })
  await expect(button).toBeVisible()
  await expect(button).toBeEnabled()
  await button.click()
}

async function sealFinal(page: Page): Promise<void> {
  await dismissVerdictIfOpen(page)
  const button = page.getByRole('button', { name: /SEAL FINAL VOTE/ })
  await expect(button).toBeVisible()
  await expect(button).toBeEnabled()
  await button.click()
}

async function sealSwitch(page: Page, useSwitch: boolean): Promise<boolean> {
  const group = page.getByRole('group', { name: 'Switch decision' })
  try {
    if (useSwitch) {
      const switchButton = group.getByRole('button', { name: /SWITCH/ })
      await expect(switchButton).toBeEnabled({ timeout: 1_000 })
      await switchButton.click({ timeout: 1_000 })
    }
    const button = page.getByRole('button', { name: /SEAL DECISION/ })
    await expect(button).toBeVisible({ timeout: 1_000 })
    await expect(button).toBeEnabled({ timeout: 1_000 })
    await button.click({ timeout: 1_000 })
    return true
  } catch {
    return false
  }
}

async function recordInteractionVideo(page: Page): Promise<void> {
  const browser = page.context().browser()
  if (browser === null) {
    return
  }

  const context = await browser.newContext({
    storageState: await page.context().storageState(),
    viewport: { width: 390, height: 844 },
    recordVideo: { dir: ARTIFACT_DIR, size: { width: 390, height: 844 } },
  })
  const videoPage = await context.newPage()
  await videoPage.goto('/')
  await expect(videoPage.locator('.game-shell')).toBeVisible({ timeout: 15_000 })
  await expect(videoPage.locator('.phase-word')).toHaveText('ADJOURNED', { timeout: 15_000 })
  await videoPage.getByRole('button', { name: 'LEDGER' }).click()
  await expect(videoPage.locator('.mobile-tabs button.is-active')).toHaveText('LEDGER')
  await videoPage.waitForTimeout(700)
  await videoPage.getByRole('button', { name: 'CHRONICLE' }).click()
  await expect(videoPage.locator('.mobile-tabs button.is-active')).toHaveText('CHRONICLE')
  await videoPage.waitForTimeout(900)
  await videoPage.getByRole('button', { name: 'FLOOR' }).click()
  await expect(videoPage.locator('.mobile-tabs button.is-active')).toHaveText('FLOOR')
  await videoPage.waitForTimeout(700)
  const video = videoPage.video()
  await context.close()
  if (video !== null) {
    await video.saveAs(INTERACTION_VIDEO)
  }
}

test.describe('real server and web session', () => {
  test('plays all eight rounds with public/private visibility and reconnect coverage', async ({ page }) => {
    test.setTimeout(120_000)
    mkdirSync(ARTIFACT_DIR, { recursive: true })
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto('/')

    await page.getByLabel('Your name on the floor').fill('ALPHA')
    await page.getByRole('button', { name: /TAKE THE FIRST SEAT/ }).click()
    await expect(page.locator('.game-shell')).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('.readiness-line strong')).toHaveText('01 / 09', { timeout: 15_000 })
    await expect(page.locator('.board-row:not(.is-empty)')).toHaveCount(1)

    await page.getByRole('button', { name: /OPEN THE FLOOR/ }).click()
    await waitForPhase(page, 'FORECAST')
    await expect(page.locator('.board-row:not(.is-empty)')).toHaveCount(9)

    const forecastState = await readSnapshot(page)
    expect(forecastState.phase.kind).toBe('forecast')
    expect(forecastState.phase.deadline).toBeGreaterThan(Date.now() - 1_000)
    expect(forecastState.phase.durationMs).toBeGreaterThan(0)
    expect(forecastState.public.players.every((player) => player.forecast === undefined)).toBe(true)
    await expect(page.locator('.top-timer')).toBeVisible()

    await sealForecast(page)
    await waitForPhase(page, 'FINAL VOTE')

    const finalState = await readSnapshot(page)
    expect(finalState.public.players).toHaveLength(9)
    expect(finalState.public.players.every((player) => player.forecast === 'yes' || player.forecast === 'no')).toBe(true)
    expect(finalState.public.standings).toHaveLength(9)
    await expect(page.locator('.board-status').filter({ hasText: /^LEAN [AB]$/ })).toHaveCount(9)

    const publicBeforeFinal = JSON.stringify(finalState.public)
    expect(publicBeforeFinal).not.toContain('finalSide')
    expect(publicBeforeFinal).not.toContain('wager')
    expect(publicBeforeFinal).not.toContain('useHide')
    expect(publicBeforeFinal).not.toContain('switchDecision')

    const hideButton = page.getByRole('button', { name: /HIDE · LEAVE THE TALLY/ })
    await expect(hideButton).toBeEnabled()
    await hideButton.click()
    await expect(hideButton).toHaveAttribute('aria-pressed', 'true')
    await sealFinal(page)
    await waitForPhase(page, 'SWITCH WINDOW')

    const switchState = await readSnapshot(page)
    expect(switchState.public.currentRound?.finalTally).toBeDefined()
    const finalTally = switchState.public.currentRound?.finalTally
    // Hide bites: veiled players are excluded from the public pre-Switch tally.
    // ALPHA used Hide this round, so the tally counts at most 8 seats.
    const talliedSeats = (finalTally?.A ?? 0) + (finalTally?.B ?? 0)
    expect(talliedSeats).toBeLessThanOrEqual(8)
    expect(talliedSeats).toBeGreaterThan(0)
    const veiledSeats = 9 - talliedSeats
    await expect(page.getByText(`+${veiledSeats} VEILED`).first()).toBeVisible()
    const publicAtTally = JSON.stringify(switchState.public)
    expect(publicAtTally).not.toContain('finalSide')
    expect(publicAtTally).not.toContain('wager')
    await expect(page.getByLabel(/Pre-switch tally/).first()).toBeVisible()

    await expect.poll(() => sealSwitch(page, true), { timeout: 10_000 }).toBe(true)
    await waitForPhase(page, 'FORECAST')
    const firstResolution = await readSnapshot(page)
    expect(firstResolution.public.resolvedHistory).toHaveLength(1)
    const ownFirstResult = firstResolution.public.resolvedHistory[0]?.results.find(
      (result) => result.playerId === firstResolution.self.playerId,
    )
    expect(ownFirstResult?.abilities.hide.used).toBe(true)
    expect(ownFirstResult?.abilities.switch.used).toBe(true)
    expect(ownFirstResult?.effectiveSide).toBe('hidden')

    await expect(page.locator('.verdict-overlay')).toBeVisible()
    await expect(page.locator('.verdict-title')).toContainText('The minority is')
    await dismissVerdictIfOpen(page)
    await expect(page.getByText('THE CHRONICLE')).toBeVisible()

    await page.reload()
    await expect(page.locator('.game-shell')).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('.status-online')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText(/ALPHA · YOU/)).toBeVisible()

    for (let guard = 0; guard < 40; guard += 1) {
      const state = await readSnapshot(page)
      if (state.phase.kind === 'finished') {
        break
      }

      if (state.phase.kind === 'forecast' && state.self.pending.forecast === null) {
        await sealForecast(page)
      } else if (state.phase.kind === 'final' && state.self.pending.final === null) {
        await sealFinal(page)
      } else if (state.phase.kind === 'switch' && state.self.pending.switch === null) {
        if (await page.locator('.phase-word').innerText() !== 'SWITCH WINDOW') {
          await page.waitForTimeout(120)
          continue
        }
        await sealSwitch(page, false)
      } else {
        await page.waitForTimeout(120)
      }
    }

    await waitForPhase(page, 'ADJOURNED')
    await dismissVerdictIfOpen(page)
    const finishedState = await readSnapshot(page)
    expect(finishedState.public.resolvedHistory).toHaveLength(8)
    expect(finishedState.public.resolvedHistory.every((round) => round.results)).toBe(true)
    expect(finishedState.public.resolvedHistory.every((round) => round.results.length === 9)).toBe(true)
    const finalRankings = finishedState.public.finalRankings ?? []
    expect(finalRankings).toHaveLength(9)
    expect(new Set(finalRankings.map((standing) => standing.playerId)).size).toBe(9)
    expect(finalRankings.map((standing) => standing.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(new Set(finishedState.public.players.map((player) => player.playerId))).toEqual(new Set(finalRankings.map((standing) => standing.playerId)))
    for (let index = 1; index < finalRankings.length; index += 1) {
      const previous = finalRankings[index - 1]
      const current = finalRankings[index]
      expect(previous).toBeDefined()
      expect(current).toBeDefined()
      expect(previous!.score > current!.score || (previous!.score === current!.score && previous!.tokens >= current!.tokens)).toBe(true)
    }

    await expect(page.locator('.round-counter')).toHaveText('08 / 08')
    await expect(page.locator('.round-counter')).toHaveAttribute('aria-label', 'ROUND 08 / 08')
    await expect(page.getByTestId('finished-round-counter')).toHaveText('08 / 08')
    await expect(page.getByTestId('finished-round-counter')).toHaveAttribute('aria-label', 'ROUND 08 / 08')
    await expect(page.locator('.stage-title')).toContainText('adjourns')
    await expect(page.locator('.finished-action .dossier-title')).toContainText('adjourned')

    const standingRows = page.locator('[data-testid="standing-row"]')
    await expect(standingRows).toHaveCount(9)
    const standingDom = await standingRows.evaluateAll((rows) => rows.map((row) => ({
      rank: Number(row.getAttribute('data-rank')),
      playerId: row.getAttribute('data-player-id'),
      text: row.textContent ?? '',
    })))
    expect(standingDom.map((row) => row.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(standingDom.map((row) => row.playerId)).toEqual(finalRankings.map((standing) => standing.playerId))
    for (const row of standingDom) {
      const player = finishedState.public.players.find((candidate) => candidate.playerId === row.playerId)
      expect(player).toBeDefined()
      expect(row.text).toContain(player!.displayName)
      expect(row.text).not.toContain('...')
      expect(row.text).not.toContain('…')
    }

    const replayRows = page.locator('[data-testid="replay-row"]')
    await expect(replayRows).toHaveCount(9)
    const replayDom = await replayRows.evaluateAll((rows) => rows.map((row) => ({
      rank: Number(row.getAttribute('data-rank')),
      playerId: row.getAttribute('data-player-id'),
      text: row.textContent ?? '',
    })))
    expect(new Set(replayDom.map((row) => row.playerId)).size).toBe(9)
    expect(replayDom.map((row) => row.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(replayDom.map((row) => row.playerId)).toEqual(finalRankings.map((standing) => standing.playerId))
    for (const row of replayDom) {
      const player = finishedState.public.players.find((candidate) => candidate.playerId === row.playerId)
      expect(player).toBeDefined()
      expect(row.text).toContain(player!.displayName)
      expect(row.text).not.toContain('...')
      expect(row.text).not.toContain('…')
    }
    await expect(page.getByText('FINAL RANKING')).toBeVisible()
    await expect(page.locator('.finished-stamp')).toContainText('MATCH')

    await page.screenshot({ path: DESKTOP_SCREENSHOT, fullPage: true })
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.locator('.game-shell')).toBeVisible()
    await page.getByRole('button', { name: 'FLOOR' }).click()
    await expect(page.locator('.board-row:not(.is-empty)')).toHaveCount(9)
    await expect(page.locator('.board-name').filter({ hasText: 'BOT 2' })).toHaveCount(1)
    await page.getByRole('button', { name: 'CHRONICLE' }).click()
    await expect(page.locator('.chronicle-table')).toBeVisible()
    await page.screenshot({ path: MOBILE_SCREENSHOT })
    await recordInteractionVideo(page)
  })
})
