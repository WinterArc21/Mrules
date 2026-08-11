import {
  fromWireSide,
  type CurrentRoundProjection,
  type DisplaySide,
  type PhaseKind,
  type PublicPlayer,
  type ResolvedPlayerResult,
  type ResolvedRoundHistory,
  type SafeState,
  type Standing,
  type SubmissionCount,
  type Tally,
  type WireSide,
} from './protocol'

export const TOTAL_ROUNDS = 8
export const PLAYER_TOTAL = 9

export const PHASE_LABELS: Record<PhaseKind, string> = {
  lobby: 'LOBBY',
  forecast: 'FORECAST DESK',
  final: 'WAR ROOM',
  switch: 'THE TALLY',
  replay: 'FRONT PAGE',
  finished: 'FINALE',
}

export const PHASE_BANNERS: Record<PhaseKind, { readonly title: string; readonly subline: string }> = {
  lobby: { title: 'SEAT CLAIM PHASE', subline: 'HOLD FOR HOST LOCK' },
  forecast: { title: 'FORECAST DESK PHASE', subline: 'PUBLIC CALL SEALED ON SUBMIT' },
  final: { title: 'FINAL VOTE LOCK PHASE', subline: 'PRIVATE SIDE · WAGER CARRIED' },
  switch: { title: 'PRE-SWITCH TALLY PHASE', subline: 'COUNTS ONLY · NO NAMES' },
  replay: { title: 'ROUND RESOLUTION PHASE', subline: 'PRESS ROOM EXTRA' },
  finished: { title: 'MATCH ARCHIVE PHASE', subline: 'FULL REPLAY UNSEALED' },
}

export function displayNameFor(players: readonly PublicPlayer[], playerId: string): string {
  return players.find((player) => player.playerId === playerId)?.displayName ?? playerId.slice(0, 8).toUpperCase()
}

export function currentRound(state: SafeState): CurrentRoundProjection | null {
  return state.public.currentRound
}

function boundedInteger(value: number | undefined, maximum: number, fallback: number): number {
  const candidate = value === undefined || !Number.isFinite(value) ? fallback : Math.trunc(value)
  return Math.max(0, Math.min(maximum, candidate))
}

export function completedRoundsFor(state: SafeState): number {
  if (state.phase.kind === 'lobby') {
    return 0
  }
  if (state.phase.kind === 'finished') {
    return TOTAL_ROUNDS
  }
  return boundedInteger(
    state.public.currentRound?.round ?? state.public.resolvedHistory.length + 1,
    TOTAL_ROUNDS,
    0,
  )
}

export function paddedRound(value: number): string {
  return String(value).padStart(2, '0')
}

export function countsFor(state: SafeState, phase: 'forecast' | 'final' | 'switch'): SubmissionCount {
  const raw = currentRound(state)?.submissionCounts[phase]
  const eligible = boundedInteger(raw?.eligible, PLAYER_TOTAL, state.public.players.length || PLAYER_TOTAL)
  return {
    submitted: boundedInteger(raw?.submitted, eligible, 0),
    eligible,
  }
}

export function optionalTally(state: SafeState, key: 'forecast' | 'final'): Tally | undefined {
  const current = currentRound(state)
  if (key === 'forecast') {
    return current?.forecastTally ?? state.public.forecastTally
  }
  return current?.finalTally ?? current?.tally ?? state.public.finalTally ?? state.public.tally
}

export function forecastTallyFor(state: SafeState): Tally | undefined {
  const explicit = optionalTally(state, 'forecast')
  if (explicit !== undefined) {
    return explicit
  }

  const forecasts = state.public.players
    .map((player) => player.forecast)
    .filter((forecast): forecast is NonNullable<PublicPlayer['forecast']> => forecast !== undefined)
  if (forecasts.length === 0) {
    return undefined
  }
  return {
    A: forecasts.filter((forecast) => forecast === 'yes').length,
    B: forecasts.filter((forecast) => forecast === 'no').length,
  }
}

export function finalTallyFor(state: SafeState): Tally | undefined {
  return optionalTally(state, 'final')
}

export function resolvedTallyFor(state: SafeState): Tally | undefined {
  const explicit = finalTallyFor(state)
  if (explicit !== undefined) {
    return explicit
  }
  const history = latestHistory(state)
  if (history === undefined || history.results.length !== PLAYER_TOTAL || history.results.some((result) => result.effectiveSide === 'hidden')) {
    return undefined
  }
  return {
    A: history.results.filter((result) => result.effectiveSide === 'yes').length,
    B: history.results.filter((result) => result.effectiveSide === 'no').length,
  }
}

export function resolvedMinorityFor(state: SafeState): DisplaySide | null {
  const explicit = minorityFor(finalTallyFor(state))
  if (explicit !== null) {
    return explicit
  }
  const history = latestHistory(state)
  if (history === undefined || history.results.length !== PLAYER_TOTAL) {
    return null
  }
  const visible = history.results.filter((result): result is typeof result & { readonly effectiveSide: WireSide } => result.effectiveSide !== 'hidden')
  if (visible.length === history.results.length) {
    return minorityFor({
      A: visible.filter((result) => result.effectiveSide === 'yes').length,
      B: visible.filter((result) => result.effectiveSide === 'no').length,
    })
  }

  const scoringSides = new Set(
    visible
      .filter((result) => result.scoreGain > 0)
      .map((result) => fromWireSide(result.effectiveSide)),
  )
  if (scoringSides.size === 1) {
    return [...scoringSides][0] ?? null
  }

  const visibleSides = new Set(visible.map((result) => fromWireSide(result.effectiveSide)))
  if (visibleSides.size === 1) {
    return visibleSides.has('A') ? 'B' : 'A'
  }
  return null
}

export function minorityFor(tally: Tally | undefined): DisplaySide | null {
  if (tally === undefined || tally.A === tally.B) {
    return null
  }
  return tally.A < tally.B ? 'A' : 'B'
}

export function latestHistory(state: SafeState): ResolvedRoundHistory | undefined {
  return state.public.resolvedHistory[state.public.resolvedHistory.length - 1]
}

export function resultForPlayer(
  history: ResolvedRoundHistory | undefined,
  playerId: string,
): ResolvedPlayerResult | undefined {
  return history?.results.find((result) => result.playerId === playerId)
}

export function visibleResultSide(result: ResolvedPlayerResult | undefined): DisplaySide | 'HIDDEN' | null {
  if (result === undefined) {
    return null
  }
  return result.effectiveSide === 'hidden' ? 'HIDDEN' : fromWireSide(result.effectiveSide)
}

export function standingsFor(state: SafeState): readonly Standing[] | null {
  const ranking = state.phase.kind === 'finished'
    ? state.public.finalRankings
    : state.public.standings

  if (ranking === undefined || ranking.length !== PLAYER_TOTAL) {
    return state.phase.kind === 'finished' ? null : state.public.players.map((player, index) => ({
      rank: index + 1,
      playerId: player.playerId,
      seat: index + 1,
      score: player.playerId === state.self.playerId ? state.self.score : 0,
      tokens: player.playerId === state.self.playerId ? state.self.tokens : 0,
    }))
  }

  const playerIds = new Set(state.public.players.map((player) => player.playerId))
  const rankingIds = new Set<string>()
  const valid = ranking.every((standing, index) => {
    if (
      standing.rank !== index + 1 ||
      standing.score < 0 ||
      standing.tokens < 0 ||
      rankingIds.has(standing.playerId) ||
      !playerIds.has(standing.playerId)
    ) {
      return false
    }
    const previous = ranking[index - 1]
    if (previous !== undefined && (
      previous.score < standing.score ||
      (previous.score === standing.score && previous.tokens < standing.tokens)
    )) {
      return false
    }
    rankingIds.add(standing.playerId)
    return true
  })

  return valid && rankingIds.size === PLAYER_TOTAL ? ranking : null
}

export function orderedPlayersFor(state: SafeState): readonly PublicPlayer[] {
  const ranking = standingsFor(state)
  if (ranking === null) {
    return state.public.players
  }
  return ranking
    .map((standing) => state.public.players.find((player) => player.playerId === standing.playerId))
    .filter((player): player is PublicPlayer => player !== undefined)
}

export function abilityLabel(status: SafeState['self']['abilities']['hide']['status']): string {
  switch (status) {
    case 'available':
      return 'AVAILABLE'
    case 'exhausted':
      return 'SPENT'
    case 'unavailable':
      return 'UNAVAILABLE'
  }
}

export function phaseAnnouncement(state: SafeState | null): string {
  if (state === null) {
    return 'Waiting for a session.'
  }
  const round = state.phase.kind === 'lobby' ? 'lobby' : `${completedRoundsFor(state)} of ${TOTAL_ROUNDS}`
  return `${PHASE_LABELS[state.phase.kind]}. Round ${round}.`
}
