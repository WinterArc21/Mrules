import { rankStandings } from './standings'
import type {
  ConnectionCommand,
  DomainEvent,
  FinalCommand,
  GameCommand,
  GameConfig,
  GameState,
  InternalRoundHistory,
  PlayerCommand,
  PlayerId,
  PlayerState,
  ReduceResult,
  RuleErrorCode,
  Side,
  SwitchCommand,
  Tally,
  TimeoutCommand,
} from './types'
import {
  MAX_WAGER,
  PLAYER_COUNT,
  ROUND_COUNT,
  STARTING_TOKENS,
} from './types'

export const TIMEOUT_DEFAULTS = {
  forecast: 'A' as Side,
  finalWager: 0,
  finalHide: false,
  switchDecision: 'stay' as const,
}

const DEFAULT_PLAYER_IDS = Array.from(
  { length: PLAYER_COUNT },
  (_, index) => `player-${index + 1}`,
)

function isSide(value: unknown): value is Side {
  return value === 'A' || value === 'B'
}

function otherSide(side: Side): Side {
  return side === 'A' ? 'B' : 'A'
}

function tallySides(sides: readonly Side[]): Tally {
  return sides.reduce<Tally>(
    (tally, side) => ({ ...tally, [side]: tally[side] + 1 }),
    { A: 0, B: 0 },
  )
}

function playerAt(state: GameState, playerId: PlayerId): PlayerState | undefined {
  return state.players.find((player) => player.id === playerId)
}

function replacePlayer(
  players: readonly PlayerState[],
  playerId: PlayerId,
  update: (player: PlayerState) => PlayerState,
): readonly PlayerState[] {
  return players.map((player) => (player.id === playerId ? update(player) : player))
}

function initialPlayer(id: PlayerId, seat: number): PlayerState {
  return {
    id,
    seat,
    score: 0,
    tokens: STARTING_TOKENS,
    hideAvailable: true,
    switchAvailable: true,
    connected: true,
    hideUsedThisRound: false,
    history: [],
  }
}

export function createGame(config: GameConfig = {}): GameState {
  const playerIds = config.playerIds ?? DEFAULT_PLAYER_IDS
  const uniqueIds = new Set(playerIds)

  if (playerIds.length !== PLAYER_COUNT) {
    throw new Error(`Minority Rule requires exactly ${PLAYER_COUNT} players`)
  }

  if (uniqueIds.size !== playerIds.length || playerIds.some((id) => id.length === 0)) {
    throw new Error('player IDs must be non-empty and unique')
  }

  return {
    phase: 'forecast',
    round: 1,
    seed: config.seed ?? 0,
    players: playerIds.map((id, index) => initialPlayer(id, index + 1)),
  }
}

function failure(state: GameState, code: RuleErrorCode, message: string, playerId?: PlayerId): ReduceResult {
  return {
    state,
    events: [],
    error: { code, message, ...(playerId === undefined ? {} : { playerId }) },
  }
}

function success(state: GameState, events: readonly DomainEvent[] = []): ReduceResult {
  return { state, events }
}

function requirePlayer(state: GameState, playerId: PlayerId): PlayerState | ReduceResult {
  const player = playerAt(state, playerId)
  return player ?? failure(state, 'UNKNOWN_PLAYER', `Unknown player: ${playerId}`, playerId)
}

function playerCommandGuard(
  state: GameState,
  playerId: PlayerId,
  expectedPhase: GameState['phase'],
): PlayerState | ReduceResult {
  if (state.phase === 'finished') {
    return failure(state, 'MATCH_FINISHED', 'The match has finished', playerId)
  }

  if (state.phase !== expectedPhase) {
    return failure(state, 'WRONG_PHASE', `The command is only legal during ${expectedPhase}`, playerId)
  }

  const playerOrError = requirePlayer(state, playerId)
  if ('state' in playerOrError) {
    return playerOrError
  }

  if (!playerOrError.connected) {
    return failure(state, 'DISCONNECTED', 'Disconnected seats cannot submit player commands', playerId)
  }

  return playerOrError
}

function isPending(state: GameState, player: PlayerState): boolean {
  switch (state.phase) {
    case 'forecast':
      return player.forecast === undefined
    case 'final':
      return player.finalSide === undefined
    case 'switch':
      return player.switchAvailable && player.switchDecision === undefined
    case 'finished':
      return false
  }
}

function phaseReady(state: GameState): boolean {
  return state.players.every((player) => !isPending(state, player))
}

function forecastMap(state: GameState): Readonly<Record<PlayerId, Side>> {
  return Object.fromEntries(
    state.players.map((player) => [player.id, player.forecast as Side]),
  ) as Readonly<Record<PlayerId, Side>>
}

function completedForecastTally(state: GameState): Tally {
  return tallySides(state.players.map((player) => player.forecast as Side))
}

function completedFinalTally(state: GameState): Tally {
  return tallySides(
    state.players
      .filter((player) => !player.hideUsedThisRound)
      .map((player) => player.finalSide as Side),
  )
}

function resolvedSide(player: PlayerState): Side {
  const submittedSide = player.finalSide ?? player.forecast ?? TIMEOUT_DEFAULTS.forecast
  return player.switchDecision === 'switch' ? otherSide(submittedSide) : submittedSide
}

function finalWager(player: PlayerState): number {
  return player.wager ?? TIMEOUT_DEFAULTS.finalWager
}

function resolveRound(state: GameState): { state: GameState; events: readonly DomainEvent[] } {
  const effectiveSides = state.players.map(resolvedSide)
  const effectiveTally = tallySides(effectiveSides)
  const minoritySide: Side = effectiveTally.A < effectiveTally.B ? 'A' : 'B'
  const majoritySide = otherSide(minoritySide)

  const resolvedPlayers = state.players.map((player, index) => {
    const forecast = player.forecast ?? TIMEOUT_DEFAULTS.forecast
    const finalSide = player.finalSide ?? forecast
    const effectiveSide = effectiveSides[index] as Side
    const wager = finalWager(player)
    const switchUsed = player.switchDecision === 'switch'
    const hideUsed = player.hideUsedThisRound
    const scoreEarned = effectiveSide === minoritySide ? 2 * wager : 0
    const history: InternalRoundHistory = {
      round: state.round,
      forecast,
      finalSide,
      effectiveSide,
      actualSide: effectiveSide,
      wager,
      changedFromForecastToFinal: effectiveSide !== forecast,
      changedFromForecastToSubmittedFinal: finalSide !== forecast,
      switchUsed,
      hideUsed,
      scoreEarned,
      tokensAfter: player.tokens - wager,
    }

    return {
      ...player,
      score: player.score + scoreEarned,
      tokens: player.tokens - wager,
      hideAvailable: player.hideAvailable && !hideUsed,
      switchAvailable: player.switchAvailable && !switchUsed,
      forecast: undefined,
      finalSide: undefined,
      wager: undefined,
      hideUsedThisRound: false,
      switchDecision: undefined,
      history: [...player.history, history],
    }
  })

  const resolution = {
    round: state.round,
    effectiveTally,
    minoritySide,
    majoritySide,
  }
  const results = resolvedPlayers.map((player) => {
    const history = player.history[player.history.length - 1] as InternalRoundHistory
    return {
      playerId: player.id,
      wager: history.wager,
      switchUsed: history.switchUsed,
      hideUsed: history.hideUsed,
      ...(history.hideUsed && state.round !== ROUND_COUNT
        ? {}
        : { changedFromForecastToFinal: history.changedFromForecastToFinal }),
      scoreEarned: history.scoreEarned,
      tokensAfter: history.tokensAfter,
    }
  })
  const events: DomainEvent[] = [
    {
      type: 'round-resolved',
      round: state.round,
      effectiveTally,
      minoritySide,
      majoritySide,
      results,
    },
  ]

  if (state.round === ROUND_COUNT) {
    events.push({ type: 'match-finished', round: state.round })
    return {
      state: {
        ...state,
        phase: 'finished',
        players: resolvedPlayers,
        lastResolution: resolution,
      },
      events,
    }
  }

  return {
    state: {
      ...state,
      phase: 'forecast',
      round: state.round + 1,
      players: resolvedPlayers,
      forecastTally: undefined,
      finalTally: undefined,
      lastResolution: resolution,
    },
    events,
  }
}

function advanceReady(state: GameState): { state: GameState; events: readonly DomainEvent[] } {
  let current = state
  const events: DomainEvent[] = []

  while (current.phase !== 'finished' && phaseReady(current)) {
    if (current.phase === 'forecast') {
      const tally = completedForecastTally(current)
      current = {
        ...current,
        phase: 'final',
        forecastTally: tally,
      }
      events.push({
        type: 'forecast-revealed',
        round: current.round,
        forecasts: forecastMap(current),
        tally,
      })
      continue
    }

    if (current.phase === 'final') {
      const tally = completedFinalTally(current)
      current = {
        ...current,
        phase: 'switch',
        finalTally: tally,
      }
      events.push({ type: 'final-tally-revealed', round: current.round, tally })
      continue
    }

    const resolved = resolveRound(current)
    current = resolved.state
    events.push(...resolved.events)
  }

  return { state: current, events }
}

function defaultMissing(
  state: GameState,
  playerIds: readonly PlayerId[] | undefined,
  reason: 'timeout' | 'disconnected',
): { state: GameState; events: readonly DomainEvent[] } {
  if (state.phase === 'finished') {
    return { state, events: [] }
  }

  const phase = state.phase
  const targetIds = playerIds === undefined ? undefined : new Set(playerIds)
  const events: DomainEvent[] = []
  const players = state.players.map((player) => {
    if (targetIds !== undefined && !targetIds.has(player.id)) {
      return player
    }

    if (!isPending(state, player)) {
      return player
    }

    events.push({
      type: 'seat-defaulted',
      round: state.round,
      phase,
      playerId: player.id,
      reason,
    })

    switch (phase) {
      case 'forecast':
        return { ...player, forecast: TIMEOUT_DEFAULTS.forecast }
      case 'final':
        return {
          ...player,
          finalSide: player.forecast ?? TIMEOUT_DEFAULTS.forecast,
          wager: TIMEOUT_DEFAULTS.finalWager,
          hideUsedThisRound: TIMEOUT_DEFAULTS.finalHide,
        }
      case 'switch':
        return { ...player, switchDecision: TIMEOUT_DEFAULTS.switchDecision }
      default:
        return player
    }
  })

  return { state: { ...state, players }, events }
}

/** Fill missing commands for disconnected seats, then drain any ready phases. */
function drainDisconnected(state: GameState): { state: GameState; events: readonly DomainEvent[] } {
  let current = state
  const events: DomainEvent[] = []

  // A disconnected seat may be carried through several phases in one call.
  // The bound is defensive; a valid match has at most three phases per round.
  for (let pass = 0; pass < ROUND_COUNT * 4 + 4; pass += 1) {
    const ready = advanceReady(current)
    current = ready.state
    events.push(...ready.events)
    if (current.phase === 'finished') {
      break
    }

    const disconnectedPending = current.players
      .filter((player) => !player.connected && isPending(current, player))
      .map((player) => player.id)
    if (disconnectedPending.length === 0) {
      break
    }

    const defaults = defaultMissing(current, disconnectedPending, 'disconnected')
    current = defaults.state
    events.push(...defaults.events)
  }

  return { state: current, events }
}

function handleForecast(state: GameState, command: Extract<PlayerCommand, { type: 'forecast' }>): ReduceResult {
  const playerOrError = playerCommandGuard(state, command.playerId, 'forecast')
  if ('state' in playerOrError) {
    return playerOrError
  }

  if (!isSide(command.side)) {
    return failure(state, 'INVALID_SIDE', 'Forecast side must be A or B', command.playerId)
  }

  if (playerOrError.forecast !== undefined) {
    return failure(state, 'ALREADY_SUBMITTED', 'Forecast was already submitted', command.playerId)
  }

  const next = {
    ...state,
    players: replacePlayer(state.players, command.playerId, (player) => ({
      ...player,
      forecast: command.side,
    })),
  }
  const advanced = drainDisconnected(next)
  return success(advanced.state, advanced.events)
}

function handleFinal(state: GameState, command: FinalCommand): ReduceResult {
  const playerOrError = playerCommandGuard(state, command.playerId, 'final')
  if ('state' in playerOrError) {
    return playerOrError
  }

  if (!isSide(command.side)) {
    return failure(state, 'INVALID_SIDE', 'Final side must be A or B', command.playerId)
  }

  if (playerOrError.finalSide !== undefined) {
    return failure(state, 'ALREADY_SUBMITTED', 'Final choice was already submitted', command.playerId)
  }

  if (!Number.isInteger(command.wager) || command.wager < 0 || command.wager > MAX_WAGER) {
    return failure(
      state,
      'INVALID_WAGER',
      `Wager must be an integer from 0 to ${MAX_WAGER}`,
      command.playerId,
    )
  }

  if (command.wager > playerOrError.tokens) {
    return failure(state, 'INVALID_WAGER', 'Wager cannot exceed current tokens', command.playerId)
  }

  const hide = command.hide ?? false
  if (typeof hide !== 'boolean') {
    return failure(state, 'HIDE_UNAVAILABLE', 'Hide must be a boolean when supplied', command.playerId)
  }

  if (hide && !playerOrError.hideAvailable) {
    return failure(state, 'HIDE_UNAVAILABLE', 'Hide has already been used', command.playerId)
  }

  const next = {
    ...state,
    players: replacePlayer(state.players, command.playerId, (player) => ({
      ...player,
      finalSide: command.side,
      wager: command.wager,
      hideUsedThisRound: hide,
    })),
  }
  const advanced = drainDisconnected(next)
  return success(advanced.state, advanced.events)
}

function handleSwitch(state: GameState, command: SwitchCommand): ReduceResult {
  const playerOrError = playerCommandGuard(state, command.playerId, 'switch')
  if ('state' in playerOrError) {
    return playerOrError
  }

  if (playerOrError.switchDecision !== undefined) {
    return failure(state, 'ALREADY_DECIDED', 'Switch decision was already submitted', command.playerId)
  }

  if (!playerOrError.switchAvailable) {
    return failure(state, 'SWITCH_UNAVAILABLE', 'Switch has already been used', command.playerId)
  }

  if (command.decision !== 'stay' && command.decision !== 'switch') {
    return failure(state, 'SWITCH_UNAVAILABLE', 'Decision must be stay or switch', command.playerId)
  }

  const next = {
    ...state,
    players: replacePlayer(state.players, command.playerId, (player) => ({
      ...player,
      switchDecision: command.decision,
    })),
  }
  const advanced = drainDisconnected(next)
  return success(advanced.state, advanced.events)
}

function handleTimeout(state: GameState, command: TimeoutCommand): ReduceResult {
  if (state.phase === 'finished') {
    return failure(state, 'MATCH_FINISHED', 'The match has finished')
  }

  if (command.round !== state.round || command.phase !== state.phase) {
    return failure(state, 'STALE_TIMEOUT', 'Timeout does not match the current round and phase')
  }

  if (command.playerId !== undefined && playerAt(state, command.playerId) === undefined) {
    return failure(state, 'UNKNOWN_PLAYER', `Unknown player: ${command.playerId}`, command.playerId)
  }

  const defaults = defaultMissing(
    state,
    command.playerId === undefined ? undefined : [command.playerId],
    'timeout',
  )
  const advanced = drainDisconnected(defaults.state)
  return success(advanced.state, [...defaults.events, ...advanced.events])
}

function handleConnection(state: GameState, command: ConnectionCommand): ReduceResult {
  const player = playerAt(state, command.playerId)
  if (player === undefined) {
    return failure(state, 'UNKNOWN_PLAYER', `Unknown player: ${command.playerId}`, command.playerId)
  }

  if (typeof command.connected !== 'boolean') {
    return failure(state, 'INVALID_TIMEOUT', 'connected must be a boolean', command.playerId)
  }

  const next = {
    ...state,
    players: replacePlayer(state.players, command.playerId, (currentPlayer) => ({
      ...currentPlayer,
      connected: command.connected,
    })),
  }
  const connectionEvent: DomainEvent = {
    type: 'seat-connection-changed',
    playerId: command.playerId,
    connected: command.connected,
  }

  if (command.connected) {
    return success(next, [connectionEvent])
  }

  const drained = drainDisconnected(next)
  return success(drained.state, [connectionEvent, ...drained.events])
}

/**
 * Apply one command without mutating the input. Invalid commands return the
 * original state and a typed error, which lets a coordinator reject bad
 * clients without stopping the match.
 */
export function reduce(state: GameState, command: GameCommand): ReduceResult {
  switch (command.type) {
    case 'forecast':
      return handleForecast(state, command)
    case 'final':
      return handleFinal(state, command)
    case 'switch':
      return handleSwitch(state, command)
    case 'timeout':
      return handleTimeout(state, command)
    case 'connection':
      return handleConnection(state, command)
    default:
      return failure(state, 'INVALID_TIMEOUT', 'Unknown command')
  }
}

/** Strict convenience wrapper for callers that prefer exceptions. */
export function applyCommand(state: GameState, command: GameCommand): GameState {
  const result = reduce(state, command)
  if (result.error !== undefined) {
    throw new Error(`${result.error.code}: ${result.error.message}`)
  }

  return result.state
}

export const reduceGame = reduce
export const dispatch = applyCommand

export function getStandings(state: GameState) {
  return rankStandings(state.players)
}
