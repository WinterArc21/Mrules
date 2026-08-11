import { rankStandings } from './standings'
import { ROUND_COUNT } from './types'
import type {
  BotAction,
  BotObservation,
  GameState,
  InternalRoundHistory,
  PlayerId,
  PlayerState,
  PrivatePlayerView,
  PublicGameView,
  PublicPlayerView,
  PublicRoundHistory,
  Side,
  ViewerGameView,
} from './types'

function otherSide(side: Side): Side {
  return side === 'A' ? 'B' : 'A'
}

function publicHistory(history: InternalRoundHistory, revealHidden: boolean): PublicRoundHistory {
  const visible = revealHidden || !history.hideUsed
  return {
    round: history.round,
    forecast: history.forecast,
    ...(visible ? { effectiveSide: history.effectiveSide } : {}),
    wager: history.wager,
    ...(visible ? { changedFromForecastToFinal: history.changedFromForecastToFinal } : {}),
    switchUsed: history.switchUsed,
    hideUsed: history.hideUsed,
    scoreEarned: history.scoreEarned,
    tokensAfter: history.tokensAfter,
  }
}

function publicPlayer(
  player: PlayerState,
  forecastsRevealed: boolean,
  revealHidden: boolean,
): PublicPlayerView {
  return {
    id: player.id,
    seat: player.seat,
    score: player.score,
    tokens: player.tokens,
    hideAvailable: player.hideAvailable,
    switchAvailable: player.switchAvailable,
    connected: player.connected,
    ...(forecastsRevealed && player.forecast !== undefined ? { forecast: player.forecast } : {}),
    history: player.history.map((history) => publicHistory(history, revealHidden)),
  }
}

/** Project only data that is legal for every viewer. */
export function projectPublic(state: GameState): PublicGameView {
  const forecastsRevealed = state.phase !== 'forecast'
  const revealHidden = state.phase === 'finished'
  const players = state.players.map((player) => publicPlayer(player, forecastsRevealed, revealHidden))

  return {
    phase: state.phase,
    round: state.round,
    totalRounds: ROUND_COUNT,
    players,
    ...(state.forecastTally === undefined ? {} : { forecastTally: state.forecastTally }),
    ...(state.finalTally === undefined ? {} : { finalTally: state.finalTally }),
    ...(state.lastResolution === undefined ? {} : { lastResolution: state.lastResolution }),
    standings: rankStandings(state.players),
    ...(state.phase === 'finished' ? { finalRankings: rankStandings(state.players) } : {}),
  }
}

function privatePlayer(player: PlayerState): PrivatePlayerView {
  const currentSide =
    player.finalSide === undefined
      ? undefined
      : player.switchDecision === 'switch'
        ? otherSide(player.finalSide)
        : player.finalSide

  return {
    id: player.id,
    seat: player.seat,
    score: player.score,
    tokens: player.tokens,
    hideAvailable: player.hideAvailable,
    switchAvailable: player.switchAvailable,
    connected: player.connected,
    ...(player.forecast === undefined ? {} : { forecast: player.forecast }),
    ...(player.finalSide === undefined ? {} : { finalSide: player.finalSide }),
    ...(currentSide === undefined ? {} : { currentSide }),
    ...(player.wager === undefined ? {} : { wager: player.wager }),
    hideUsedThisRound: player.hideUsedThisRound,
    ...(player.switchDecision === undefined ? {} : { switchDecision: player.switchDecision }),
    history: player.history,
  }
}

export function legalActionsFor(state: GameState, playerId: PlayerId): readonly BotAction[] {
  const player = state.players.find((candidate) => candidate.id === playerId)
  if (player === undefined || !player.connected) {
    return []
  }

  switch (state.phase) {
    case 'forecast':
      return player.forecast === undefined ? ['forecast'] : []
    case 'final':
      return player.finalSide === undefined ? ['final'] : []
    case 'switch':
      return player.switchAvailable && player.switchDecision === undefined ? ['switch'] : []
    case 'finished':
      return []
  }
}

/** Project public data plus the requesting seat's private data. */
export function projectForViewer(state: GameState, viewerId: PlayerId): ViewerGameView {
  const player = state.players.find((candidate) => candidate.id === viewerId)
  if (player === undefined) {
    throw new Error(`Unknown player: ${viewerId}`)
  }

  const publicView = projectPublic(state)
  return {
    ...publicView,
    viewerId,
    own: privatePlayer(player),
    legalActions: legalActionsFor(state, viewerId),
  }
}

/**
 * Produce the exact legal observation for a bot. No GameState reference is
 * included, and other seats never receive a final/effective side from the
 * internal state.
 */
export function observeForBot(state: GameState, playerId: PlayerId): BotObservation {
  const view = projectForViewer(state, playerId)
  const {
    viewerId,
    phase,
    round,
    totalRounds,
    players,
    own,
    forecastTally,
    finalTally,
    lastResolution,
    standings,
    legalActions,
    ...publicGameFields
  } = view

  const publicGame: PublicGameView = {
    ...publicGameFields,
    phase,
    round,
    totalRounds,
    players,
    standings,
    ...(forecastTally === undefined ? {} : { forecastTally }),
    ...(finalTally === undefined ? {} : { finalTally }),
    ...(lastResolution === undefined ? {} : { lastResolution }),
  }

  return {
    viewerId,
    phase,
    round,
    totalRounds,
    players,
    own,
    ...(forecastTally === undefined ? {} : { forecastTally }),
    ...(finalTally === undefined ? {} : { finalTally }),
    ...(lastResolution === undefined ? {} : { lastResolution }),
    standings,
    legalActions,
    publicGame,
  }
}

export const getPublicView = projectPublic
export const getViewerView = projectForViewer
export const getBotObservation = observeForBot
