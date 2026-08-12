import type {
  AbilityStatus,
  CurrentRoundProjection,
  PhaseKind,
  ResolvedAbilities,
  ResolvedPlayerResult,
  ResolvedRoundHistory,
  SafeState,
  Side as ProtocolSide,
  ViewerPending,
} from '@minority-rule/protocol'
import type {
  GameState,
  InternalRoundHistory,
  PlayerState,
  Side as RuleSide,
} from '@minority-rule/rules'
import { rankStandings } from '@minority-rule/rules'

import type { SessionProjectionSource, SessionSeat } from './types.js'

function protocolSide(side: RuleSide): ProtocolSide {
  return side === 'A' ? 'yes' : 'no'
}

function abilityStatus(available: boolean): AbilityStatus {
  return available ? 'available' : 'exhausted'
}

function statusAfterHistory(
  player: PlayerState,
  historyIndex: number,
  ability: 'hideUsed' | 'switchUsed',
): AbilityStatus {
  const used = player.history
    .slice(0, historyIndex + 1)
    .some((history) => history[ability])
  return used ? 'exhausted' : 'available'
}

function resolvedAbilities(
  player: PlayerState,
  history: InternalRoundHistory,
  historyIndex: number,
): ResolvedAbilities {
  return {
    hide: {
      status: statusAfterHistory(player, historyIndex, 'hideUsed'),
      used: history.hideUsed,
    },
    switch: {
      status: statusAfterHistory(player, historyIndex, 'switchUsed'),
      used: history.switchUsed,
    },
  }
}

function resolvedResult(
  player: PlayerState,
  history: InternalRoundHistory,
  historyIndex: number,
  replayFinished: boolean,
): ResolvedPlayerResult {
  const abilities = resolvedAbilities(player, history, historyIndex)
  return {
    playerId: player.id,
    forecast: {
      side: protocolSide(history.forecast),
      // The protocol keeps the secret round wager beside the forecast. It is
      // still private until the round is resolved, then becomes public here.
      wager: history.wager,
    },
    scoreGain: history.scoreEarned,
    tokens: history.tokensAfter,
    abilities,
    effectiveSide: history.hideUsed && !replayFinished
      ? 'hidden'
      : protocolSide(history.effectiveSide),
  }
}

function resolvedHistory(game: GameState, sessionId: string): ResolvedRoundHistory[] {
  const replayFinished = game.phase === 'finished'
  const byRound = new Map<number, ResolvedPlayerResult[]>()

  for (const player of game.players) {
    player.history.forEach((history, historyIndex) => {
      const result = resolvedResult(player, history, historyIndex, replayFinished)
      const results = byRound.get(history.round) ?? []
      results.push(result)
      byRound.set(history.round, results)
    })
  }

  return [...byRound.entries()]
    .sort(([left], [right]) => left - right)
    .map(([round, results]) => ({
      round,
      phaseId: `resolved-${sessionId}-${round}`,
      replayStatus: replayFinished ? 'finished' : 'in-progress',
      results: results.sort((left, right) => {
        const leftSeat = game.players.findIndex((player) => player.id === left.playerId)
        const rightSeat = game.players.findIndex((player) => player.id === right.playerId)
        return leftSeat - rightSeat
      }),
    }))
}

function submissionCounts(game: GameState): CurrentRoundProjection['submissionCounts'] {
  const switchEligible = game.players.filter((player) => player.switchAvailable).length
  return {
    forecast: {
      submitted: game.players.filter((player) => player.forecast !== undefined).length,
      eligible: game.players.length,
    },
    final: {
      submitted: game.players.filter((player) => player.finalSide !== undefined).length,
      eligible: game.players.length,
    },
    switch: {
      submitted: game.players.filter((player) => player.switchDecision !== undefined).length,
      eligible: switchEligible,
    },
  }
}

function pendingFor(
  game: GameState | undefined,
  seat: SessionSeat,
  pendingWagers: ReadonlyMap<string, number>,
  phaseKind: PhaseKind,
): ViewerPending {
  const player = game?.players.find((candidate) => candidate.id === seat.playerId)
  if (player === undefined || phaseKind === 'lobby' || phaseKind === 'finished') {
    return { forecast: null, final: null, switch: null }
  }

  return {
    forecast: phaseKind === 'forecast' && player.forecast !== undefined
      ? {
          side: protocolSide(player.forecast),
          wager: pendingWagers.get(seat.playerId) ?? 0,
        }
      : null,
    final: phaseKind === 'final' && player.finalSide !== undefined
      ? {
          side: protocolSide(player.finalSide),
          useHide: player.hideUsedThisRound,
        }
      : null,
    switch: phaseKind === 'switch' && player.switchDecision !== undefined
      ? { useSwitch: player.switchDecision === 'switch' }
      : null,
  }
}

function publicPlayers(
  seats: readonly SessionSeat[],
  game: GameState | undefined,
) {
  const forecastsPublic = game !== undefined && game.phase !== 'forecast'
  return seats
    .slice()
    .sort((left, right) => left.seat - right.seat)
    .map((seat) => {
      const player = game?.players.find((candidate) => candidate.id === seat.playerId)
      return {
        playerId: seat.playerId,
        displayName: seat.displayName,
        ...(forecastsPublic && player?.forecast !== undefined
          ? { forecast: protocolSide(player.forecast) }
          : {}),
      }
    })
}

export function buildSafeState(
  source: SessionProjectionSource,
  viewerId: string,
): SafeState {
  const seat = source.seats.find((candidate) => candidate.playerId === viewerId)
  if (seat === undefined) {
    throw new Error('Unknown viewer seat')
  }

  const player = source.game?.players.find((candidate) => candidate.id === viewerId)
  const phaseKind = source.phaseKind
  const currentRound = source.game === undefined || phaseKind === 'lobby' || phaseKind === 'finished'
    ? null
    : {
        round: source.game.round,
        submissionCounts: submissionCounts(source.game),
        ...(source.game.finalTally === undefined ? {} : { finalTally: source.game.finalTally }),
      }
  const rankings = source.game === undefined ? undefined : [...rankStandings(source.game.players)]
  const publicRankings = rankings === undefined
    ? {}
    : phaseKind === 'finished'
      ? { finalRankings: rankings }
      : { standings: rankings }

  return {
    sessionId: source.sessionId,
    revision: source.revision,
    phase: {
      phaseId: source.phaseId,
      kind: phaseKind,
      ...(source.phaseDeadline === undefined ? {} : { deadline: source.phaseDeadline }),
      ...(source.phaseDurationMs === undefined ? {} : { durationMs: source.phaseDurationMs }),
    },
    public: {
      players: publicPlayers(source.seats, source.game),
      currentRound,
      resolvedHistory: source.game === undefined
        ? []
        : resolvedHistory(source.game, source.sessionId),
      ...publicRankings,
    },
    self: {
      playerId: seat.playerId,
      score: player?.score ?? 0,
      tokens: player?.tokens ?? 10,
      abilities: {
        hide: { status: abilityStatus(player?.hideAvailable ?? true) },
        switch: { status: abilityStatus(player?.switchAvailable ?? true) },
      },
      pending: pendingFor(source.game, seat, source.pendingWagers, phaseKind),
    },
  }
}
