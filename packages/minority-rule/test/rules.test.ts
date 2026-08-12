import { describe, expect, it } from 'vitest'
import {
  BOT_ARCHETYPES,
  ROUND_COUNT,
  STARTING_TOKENS,
  applyCommand,
  chooseBotCommand,
  createGame,
  getStandings,
  observeForBot,
  projectForViewer,
  projectPublic,
  rankStandings,
  reduce,
  type BotCommand,
  type GameState,
  type PlayerCommand,
  type Side,
} from '../src/index'

const PLAYER_IDS = Array.from({ length: 9 }, (_, index) => `player-${index + 1}`)

function send(state: GameState, command: PlayerCommand | Parameters<typeof reduce>[1]): GameState {
  const result = reduce(state, command)
  if (result.error !== undefined) {
    throw new Error(`${result.error.code}: ${result.error.message}`)
  }

  return result.state
}

function player(state: GameState, id: string) {
  return state.players.find((candidate) => candidate.id === id) as GameState['players'][number]
}

function playRound(
  initial: GameState,
  forecasts: readonly Side[],
  finals: readonly { side: Side; wager: number; hide?: boolean }[],
  switches: Readonly<Record<string, 'stay' | 'switch'>> = {},
  switchOrder: readonly string[] = PLAYER_IDS,
): GameState {
  let state = initial
  PLAYER_IDS.forEach((id, index) => {
    state = send(state, { type: 'forecast', playerId: id, side: forecasts[index] as Side })
  })
  PLAYER_IDS.forEach((id, index) => {
    const finalChoice = finals[index] as { side: Side; wager: number; hide?: boolean }
    state = send(state, { type: 'final', playerId: id, ...finalChoice })
  })
  expect(state.phase).toBe('switch')
  switchOrder.forEach((id) => {
    state = send(state, {
      type: 'switch',
      playerId: id,
      decision: switches[id] ?? 'stay',
    })
  })
  return state
}

function timeoutCurrentPhase(state: GameState): GameState {
  if (state.phase === 'finished') {
    return state
  }

  return send(state, { type: 'timeout', round: state.round, phase: state.phase })
}

function finishByTimeouts(state: GameState): GameState {
  let current = state
  while (current.phase !== 'finished') {
    current = timeoutCurrentPhase(current)
  }
  return current
}

describe('Minority Rule pure domain', () => {
  it('starts nine seats with ten tokens and eight rounds', () => {
    const state = createGame({ seed: 'rules-test' })

    expect(state.phase).toBe('forecast')
    expect(state.round).toBe(1)
    expect(state.players).toHaveLength(9)
    expect(state.players.every((candidate) => candidate.tokens === STARTING_TOKENS)).toBe(true)
    expect(state.players.every((candidate) => candidate.hideAvailable && candidate.switchAvailable)).toBe(true)
  })

  it('scores the minority, spends every wager, and records full internal history', () => {
    const forecasts = PLAYER_IDS.map(() => 'A' as Side)
    const finals = [
      { side: 'A' as Side, wager: 3 },
      { side: 'A' as Side, wager: 1 },
      { side: 'A' as Side, wager: 0 },
      { side: 'A' as Side, wager: 2 },
      { side: 'A' as Side, wager: 3 },
      { side: 'A' as Side, wager: 1 },
      { side: 'B' as Side, wager: 3 },
      { side: 'B' as Side, wager: 2 },
      { side: 'B' as Side, wager: 1 },
    ]
    const state = playRound(createGame(), forecasts, finals)

    expect(state.round).toBe(2)
    expect(player(state, 'player-1')).toMatchObject({ score: 0, tokens: 7 })
    expect(player(state, 'player-7')).toMatchObject({ score: 6, tokens: 7 })
    expect(player(state, 'player-8')).toMatchObject({ score: 4, tokens: 8 })
    expect(player(state, 'player-9')).toMatchObject({ score: 2, tokens: 9 })

    const history = player(state, 'player-7').history[0]
    expect(history).toMatchObject({
      forecast: 'A',
      finalSide: 'B',
      effectiveSide: 'B',
      actualSide: 'B',
      wager: 3,
      changedFromForecastToFinal: true,
      changedFromForecastToSubmittedFinal: true,
      switchUsed: false,
      hideUsed: false,
      scoreEarned: 6,
      tokensAfter: 7,
    })
    expect(state.players.every((candidate) => candidate.history[0] !== undefined)).toBe(true)
  })

  it('rejects wagers outside zero to three and above current tokens', () => {
    let state = createGame()
    PLAYER_IDS.forEach((id) => {
      state = send(state, { type: 'forecast', playerId: id, side: 'A' })
    })

    const tooLarge = reduce(state, { type: 'final', playerId: 'player-1', side: 'A', wager: 4 })
    expect(tooLarge.error?.code).toBe('INVALID_WAGER')
    expect(tooLarge.state).toBe(state)

    const negative = reduce(state, { type: 'final', playerId: 'player-1', side: 'A', wager: -1 })
    expect(negative.error?.code).toBe('INVALID_WAGER')

    state = send(state, { type: 'final', playerId: 'player-1', side: 'A', wager: 3 })
    PLAYER_IDS.slice(1).forEach((id) => {
      state = send(state, { type: 'final', playerId: id, side: 'B', wager: 0 })
    })
    PLAYER_IDS.forEach((id) => {
      state = send(state, { type: 'switch', playerId: id, decision: 'stay' })
    })
    expect(player(state, 'player-1').tokens).toBe(7)

    // Round two: current token balance, not the starting balance, is the limit.
    PLAYER_IDS.forEach((id) => {
      state = send(state, { type: 'forecast', playerId: id, side: 'A' })
    })
    const overBalance = reduce(state, { type: 'final', playerId: 'player-1', side: 'A', wager: 8 })
    expect(overBalance.error?.code).toBe('INVALID_WAGER')
  })

  it('resolves simultaneous switches independently of command order', () => {
    const forecasts = PLAYER_IDS.map(() => 'A' as Side)
    const finals = PLAYER_IDS.map((_, index) => ({ side: index < 6 ? ('A' as Side) : ('B' as Side), wager: 1 }))
    const switches = { 'player-1': 'switch' as const, 'player-2': 'switch' as const }

    const forward = playRound(createGame(), forecasts, finals, switches)
    const reverse = playRound(createGame(), forecasts, finals, switches, [...PLAYER_IDS].reverse())

    expect(forward.players).toEqual(reverse.players)
    expect(forward.lastResolution).toEqual(reverse.lastResolution)
    expect(forward.players[0]?.history[0]?.effectiveSide).toBe('B')
    expect(forward.players[1]?.history[0]?.effectiveSide).toBe('B')
  })

  it('consumes Hide and Switch once, while Stay keeps Switch available', () => {
    const forecasts = PLAYER_IDS.map(() => 'A' as Side)
    const finals = PLAYER_IDS.map((_, index) => ({
      side: index === 0 ? ('B' as Side) : ('A' as Side),
      wager: 0,
      ...(index === 0 ? { hide: true } : {}),
    }))
    let state = playRound(createGame(), forecasts, finals, { 'player-1': 'switch' })

    expect(player(state, 'player-1')).toMatchObject({ hideAvailable: false, switchAvailable: false })
    expect(player(state, 'player-2')).toMatchObject({ hideAvailable: true, switchAvailable: true })

    PLAYER_IDS.forEach((id) => {
      state = send(state, { type: 'forecast', playerId: id, side: 'A' })
    })
    const hideAgain = reduce(state, { type: 'final', playerId: 'player-1', side: 'B', wager: 0, hide: true })
    expect(hideAgain.error?.code).toBe('HIDE_UNAVAILABLE')
    state = send(state, { type: 'final', playerId: 'player-1', side: 'B', wager: 0 })
    PLAYER_IDS.slice(1).forEach((id) => {
      state = send(state, { type: 'final', playerId: id, side: 'A', wager: 0 })
    })
    const switchAgain = reduce(state, { type: 'switch', playerId: 'player-1', decision: 'switch' })
    expect(switchAgain.error?.code).toBe('SWITCH_UNAVAILABLE')

    PLAYER_IDS.slice(1).forEach((id) => {
      state = send(state, { type: 'switch', playerId: id, decision: 'stay' })
    })
    expect(state.phase).toBe('forecast')
    // A player who stayed in the first round still has a usable Switch.
    expect(player(state, 'player-2').switchAvailable).toBe(true)
  })

  it('redacts Hide side after a post-switch change, but reveals it at match end', () => {
    const forecasts = PLAYER_IDS.map(() => 'A' as Side)
    const finals = PLAYER_IDS.map((_, index) => ({
      side: index === 0 || index >= 6 ? ('B' as Side) : ('A' as Side),
      wager: index === 0 ? 2 : 0,
      ...(index === 0 ? { hide: true } : {}),
    }))
    let state = playRound(createGame(), forecasts, finals, { 'player-1': 'switch' })

    const internal = player(state, 'player-1').history[0]
    expect(internal).toMatchObject({ finalSide: 'B', effectiveSide: 'A', switchUsed: true, hideUsed: true })

    const publicView = projectPublic(state)
    const hiddenPublicHistory = publicView.players[0]?.history[0]
    expect(hiddenPublicHistory).not.toHaveProperty('effectiveSide')
    expect(hiddenPublicHistory).not.toHaveProperty('changedFromForecastToFinal')
    expect(hiddenPublicHistory).toMatchObject({ wager: 2, scoreEarned: 0, hideUsed: true, switchUsed: true })
    expect(projectForViewer(state, 'player-2').players[0]?.history[0]).not.toHaveProperty('effectiveSide')
    expect(projectForViewer(state, 'player-1').own.history[0]?.effectiveSide).toBe('A')

    state = finishByTimeouts(state)
    const finishedHistory = projectPublic(state).players[0]?.history[0]
    expect(finishedHistory?.effectiveSide).toBe('A')
    expect(projectPublic(state).phase).toBe('finished')
  })

  it('removes a seat that used Hide from the pre-Switch tally', () => {
    const forecasts = PLAYER_IDS.map(() => 'A' as Side)
    const finals = PLAYER_IDS.map((_, index) => ({
      side: index < 6 ? ('A' as Side) : ('B' as Side),
      wager: 0,
      ...(index === 0 ? { hide: true } : {}),
    }))
    let state = createGame()
    PLAYER_IDS.forEach((id, index) => {
      state = send(state, { type: 'forecast', playerId: id, side: forecasts[index] as Side })
    })
    PLAYER_IDS.forEach((id, index) => {
      state = send(state, { type: 'final', playerId: id, ...(finals[index] as { side: Side; wager: number; hide?: boolean }) })
    })
    expect(state.phase).toBe('switch')
    // Seat 1 voted A with Hide: the tally shows 5 A instead of 6.
    expect(state.finalTally).toEqual({ A: 5, B: 3 })
    // Resolution still counts the hidden seat.
    PLAYER_IDS.forEach((id) => {
      state = send(state, { type: 'switch', playerId: id, decision: 'stay' })
    })
    expect(state.lastResolution?.effectiveTally).toEqual({ A: 6, B: 3 })
  })

  it('finishes exactly after eight rounds and exposes final rankings', () => {
    const state = finishByTimeouts(createGame({ seed: 1234 }))
    const view = projectPublic(state)

    expect(state.phase).toBe('finished')
    expect(state.round).toBe(ROUND_COUNT)
    expect(state.players.every((candidate) => candidate.history).valueOf()).toBe(true)
    expect(state.players.every((candidate) => candidate.history.length === ROUND_COUNT)).toBe(true)
    expect(view.finalRankings).toHaveLength(9)
    expect(view.finalRankings?.map((standing) => standing.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(getStandings(state)).toEqual(view.finalRankings)
  })

  it('ranks by score, then tokens, with deterministic seat tie-breaks', () => {
    const state = createGame()
    const modified = state.players.map((candidate, index) => ({
      ...candidate,
      score: index === 0 ? 10 : index === 1 ? 10 : 0,
      tokens: index === 0 ? 4 : index === 1 ? 8 : 10,
    }))
    const standings = rankStandings(modified)

    expect(standings.slice(0, 3)).toEqual([
      { rank: 1, playerId: 'player-2', seat: 2, score: 10, tokens: 8 },
      { rank: 2, playerId: 'player-1', seat: 1, score: 10, tokens: 4 },
      { rank: 3, playerId: 'player-3', seat: 3, score: 0, tokens: 10 },
    ])
  })

  it('uses safe timeout defaults and drains a disconnected seat', () => {
    let state = createGame()
    state = send(state, { type: 'connection', playerId: 'player-1', connected: false })
    expect(player(state, 'player-1')).toMatchObject({ connected: false, forecast: 'A' })

    const stale = reduce(state, { type: 'timeout', round: 0, phase: 'forecast' })
    expect(stale.error?.code).toBe('STALE_TIMEOUT')

    state = timeoutCurrentPhase(state)
    expect(state.phase).toBe('final')
    expect(player(state, 'player-1').finalSide).toBe('A')
    state = timeoutCurrentPhase(state)
    expect(state.phase).toBe('switch')
    expect(player(state, 'player-1').switchDecision).toBe('stay')
    state = timeoutCurrentPhase(state)
    expect(state.round).toBe(2)
    expect(player(state, 'player-1').history[0]).toMatchObject({ wager: 0, scoreEarned: 0 })
  })

  it('does not stall when a disconnected seat reaches later phases', () => {
    let state = createGame()
    state = send(state, { type: 'connection', playerId: 'player-1', connected: false })

    PLAYER_IDS.slice(1).forEach((id) => {
      state = send(state, { type: 'forecast', playerId: id, side: 'A' })
    })
    expect(state.phase).toBe('final')
    expect(player(state, 'player-1').finalSide).toBe('A')

    PLAYER_IDS.slice(1).forEach((id) => {
      state = send(state, { type: 'final', playerId: id, side: 'B', wager: 0 })
    })
    expect(state.phase).toBe('switch')
    expect(player(state, 'player-1').switchDecision).toBe('stay')

    PLAYER_IDS.slice(1).forEach((id) => {
      state = send(state, { type: 'switch', playerId: id, decision: 'stay' })
    })
    expect(state.round).toBe(2)
    expect(player(state, 'player-1').history).toHaveLength(1)
  })

  it('gives bots only public data plus their own private seat and deterministic commands', () => {
    const forecasts = PLAYER_IDS.map(() => 'A' as Side)
    const finals = PLAYER_IDS.map((_, index) => ({ side: index === 0 ? ('B' as Side) : ('A' as Side), wager: 1 }))
    let state = createGame({ seed: 'bot-seed' })
    PLAYER_IDS.forEach((id, index) => {
      state = send(state, { type: 'forecast', playerId: id, side: forecasts[index] as Side })
    })
    PLAYER_IDS.forEach((id, index) => {
      state = send(state, { type: 'final', playerId: id, ...finals[index] })
    })
    expect(state.phase).toBe('switch')

    const observation = observeForBot(state, 'player-2')
    expect(observation.players[0]).not.toHaveProperty('finalSide')
    expect(observation.players[0]).not.toHaveProperty('currentSide')
    expect(observation.own.finalSide).toBe('A')
    expect(observation.publicGame).not.toHaveProperty('seed')
    expect(observation.publicGame).not.toHaveProperty('own')

    for (const archetype of BOT_ARCHETYPES) {
      const first = chooseBotCommand(observation, archetype, 'stable-seed')
      const second = chooseBotCommand(observation, archetype, 'stable-seed')
      expect(first).toEqual(second)
      expect(first?.type).toBe('switch')
      expect((first as BotCommand | null)?.type).not.toBe('timeout')
      expect((first as BotCommand | null)?.type).not.toBe('connection')
    }
  })

  it('keeps the reducer immutable on rejected commands', () => {
    const state = createGame()
    const rejected = reduce(state, { type: 'final', playerId: 'player-1', side: 'A', wager: 0 })

    expect(rejected.error?.code).toBe('WRONG_PHASE')
    expect(rejected.state).toBe(state)
    expect(applyCommand).toBeTypeOf('function')
  })
})
