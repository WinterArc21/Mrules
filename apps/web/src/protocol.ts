export const PROTOCOL_VERSION = 1 as const

export type WireSide = 'yes' | 'no'
export type DisplaySide = 'A' | 'B'
export type PhaseKind = 'lobby' | 'forecast' | 'final' | 'switch' | 'replay' | 'finished'
export type AbilityStatus = 'available' | 'unavailable' | 'exhausted'
export type ReplayStatus = 'in-progress' | 'finished'

export interface SessionCredentials {
  readonly sessionId: string
  readonly playerId: string
  readonly token: string
}

export interface SubmissionCount {
  readonly submitted: number
  readonly eligible: number
}

export interface Tally {
  readonly A: number
  readonly B: number
}

export interface PublicPlayer {
  readonly playerId: string
  readonly displayName: string
  /** Forecast is public only after the forecast phase closes. */
  readonly forecast?: WireSide
}

export interface Standing {
  readonly rank: number
  readonly playerId: string
  readonly seat: number
  readonly score: number
  readonly tokens: number
}

export interface ForecastSubmission {
  readonly side: WireSide
  readonly wager: number
}

export interface FinalSubmission {
  readonly side: WireSide
  readonly useHide: boolean
}

export interface SwitchSubmission {
  readonly useSwitch: boolean
}

export interface AbilityProjection {
  readonly status: AbilityStatus
}

export interface ViewerAbilities {
  readonly hide: AbilityProjection
  readonly switch: AbilityProjection
}

export interface ViewerPending {
  readonly forecast: ForecastSubmission | null
  readonly final: FinalSubmission | null
  readonly switch: SwitchSubmission | null
}

export interface ViewerSelfProjection {
  readonly playerId: string
  readonly score: number
  readonly tokens: number
  readonly abilities: ViewerAbilities
  readonly pending: ViewerPending
}

export interface ResolvedAbilityProjection {
  readonly status: AbilityStatus
  readonly used: boolean
}

export interface ResolvedAbilities {
  readonly hide: ResolvedAbilityProjection
  readonly switch: ResolvedAbilityProjection
}

export interface ResolvedPlayerResult {
  readonly playerId: string
  readonly forecast: ForecastSubmission
  readonly scoreGain: number
  readonly tokens: number
  readonly abilities: ResolvedAbilities
  readonly effectiveSide: WireSide | 'hidden'
}

export interface ResolvedRoundHistory {
  readonly round: number
  readonly phaseId: string
  readonly replayStatus: ReplayStatus
  readonly results: readonly ResolvedPlayerResult[]
}

export interface CurrentRoundProjection {
  readonly round: number
  readonly submissionCounts: {
    readonly forecast: SubmissionCount
    readonly final: SubmissionCount
    readonly switch: SubmissionCount
  }
  /** Optional extensions are accepted for servers that publish live tallies. */
  readonly forecastTally?: Tally
  readonly finalTally?: Tally
  readonly tally?: Tally
}

export interface PublicProjection {
  readonly players: readonly PublicPlayer[]
  readonly currentRound: CurrentRoundProjection | null
  readonly resolvedHistory: readonly ResolvedRoundHistory[]
  /** Server-owned live ordering during an active match. */
  readonly standings?: readonly Standing[]
  /** Server-owned complete ordering after the final round. */
  readonly finalRankings?: readonly Standing[]
  /** Optional extensions keep the client useful with richer server builds. */
  readonly forecastTally?: Tally
  readonly finalTally?: Tally
  readonly tally?: Tally
}

export interface SafeState {
  readonly sessionId: string
  readonly revision: number
  readonly phase: {
    readonly phaseId: string
    readonly kind: PhaseKind
    /** Epoch milliseconds when the server closes this phase, if it is timed. */
    readonly deadline?: number
    /** Full duration of this phase in milliseconds, if it is timed. */
    readonly durationMs?: number
  }
  readonly public: PublicProjection
  readonly self: ViewerSelfProjection
}

export interface HttpSuccessResponse {
  readonly version: typeof PROTOCOL_VERSION
  readonly credentials: SessionCredentials
  readonly snapshot: SafeState
}

export interface ProtocolError {
  readonly code: string
  readonly message: string
  readonly commandId?: string
  readonly phaseId?: string
}

export interface HttpErrorResponse {
  readonly version: typeof PROTOCOL_VERSION
  readonly error: ProtocolError
}

export interface WsHelloFrame {
  readonly version: typeof PROTOCOL_VERSION
  readonly type: 'hello'
  readonly body: { readonly token: string }
}

export interface LobbyStartCommand {
  readonly version: typeof PROTOCOL_VERSION
  readonly type: 'command'
  readonly commandId: string
  readonly phaseId: string
  readonly name: 'lobby.start'
  readonly payload: Record<string, never>
}

export interface ForecastSubmitCommand {
  readonly version: typeof PROTOCOL_VERSION
  readonly type: 'command'
  readonly commandId: string
  readonly phaseId: string
  readonly name: 'forecast.submit'
  readonly payload: ForecastSubmission
}

export interface FinalSubmitCommand {
  readonly version: typeof PROTOCOL_VERSION
  readonly type: 'command'
  readonly commandId: string
  readonly phaseId: string
  readonly name: 'final.submit'
  readonly payload: FinalSubmission
}

export interface SwitchSubmitCommand {
  readonly version: typeof PROTOCOL_VERSION
  readonly type: 'command'
  readonly commandId: string
  readonly phaseId: string
  readonly name: 'switch.submit'
  readonly payload: SwitchSubmission
}

export type WsCommand =
  | LobbyStartCommand
  | ForecastSubmitCommand
  | FinalSubmitCommand
  | SwitchSubmitCommand

export type WsServerFrame =
  | { readonly version: typeof PROTOCOL_VERSION; readonly type: 'state'; readonly body: SafeState }
  | { readonly version: typeof PROTOCOL_VERSION; readonly type: 'error'; readonly body: ProtocolError }

export type SessionCommand =
  | { readonly name: 'lobby.start'; readonly payload: Record<string, never> }
  | { readonly name: 'forecast.submit'; readonly payload: ForecastSubmission }
  | { readonly name: 'final.submit'; readonly payload: FinalSubmission }
  | { readonly name: 'switch.submit'; readonly payload: SwitchSubmission }

export function toWireSide(side: DisplaySide): WireSide {
  return side === 'A' ? 'yes' : 'no'
}

export function fromWireSide(side: WireSide): DisplaySide {
  return side === 'yes' ? 'A' : 'B'
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isPhaseKind(value: unknown): value is PhaseKind {
  return value === 'lobby' || value === 'forecast' || value === 'final' || value === 'switch' || value === 'replay' || value === 'finished'
}

function isTally(value: unknown): value is Tally {
  return isObject(value) && typeof value.A === 'number' && typeof value.B === 'number' && Number.isInteger(value.A) && Number.isInteger(value.B) && value.A >= 0 && value.B >= 0
}

function isSubmissionCount(value: unknown): value is SubmissionCount {
  return isObject(value) && typeof value.submitted === 'number' && typeof value.eligible === 'number' && Number.isInteger(value.submitted) && Number.isInteger(value.eligible) && value.submitted >= 0 && value.eligible >= value.submitted
}

function isAbilityStatus(value: unknown): value is AbilityStatus {
  return value === 'available' || value === 'unavailable' || value === 'exhausted'
}

function isStanding(value: unknown): value is Standing {
  return isObject(value)
    && typeof value.rank === 'number'
    && Number.isInteger(value.rank)
    && value.rank > 0
    && typeof value.playerId === 'string'
    && typeof value.seat === 'number'
    && Number.isInteger(value.seat)
    && value.seat > 0
    && typeof value.score === 'number'
    && Number.isInteger(value.score)
    && typeof value.tokens === 'number'
    && Number.isInteger(value.tokens)
    && value.tokens >= 0
}

function isAuthoritativeRanking(value: unknown, requireComplete: boolean): value is readonly Standing[] {
  if (!Array.isArray(value) || (requireComplete && value.length !== 9) || value.length === 0) {
    return false
  }

  const playerIds = new Set<string>()
  return value.every((entry, index) => {
    if (!isStanding(entry) || playerIds.has(entry.playerId) || entry.rank !== index + 1) {
      return false
    }
    const previous = value[index - 1]
    if (previous !== undefined && (
      previous.score < entry.score ||
      (previous.score === entry.score && previous.tokens < entry.tokens)
    )) {
      return false
    }
    playerIds.add(entry.playerId)
    return true
  })
}

function isSafeState(value: unknown): value is SafeState {
  if (!isObject(value) || typeof value.sessionId !== 'string' || typeof value.revision !== 'number' || !Number.isInteger(value.revision)) {
    return false
  }

  if (!isObject(value.phase) || typeof value.phase.phaseId !== 'string' || !isPhaseKind(value.phase.kind)) {
    return false
  }

  if (!isObject(value.public) || !Array.isArray(value.public.players) || !Array.isArray(value.public.resolvedHistory)) {
    return false
  }

  if (!value.public.players.every((player) => isObject(player) && typeof player.playerId === 'string' && typeof player.displayName === 'string')) {
    return false
  }

  if (!value.public.players.every((player) => !isObject(player) || player.forecast === undefined || player.forecast === 'yes' || player.forecast === 'no')) {
    return false
  }

  if (value.public.standings !== undefined && !isAuthoritativeRanking(value.public.standings, false)) {
    return false
  }
  if (value.public.finalRankings !== undefined && !isAuthoritativeRanking(value.public.finalRankings, true)) {
    return false
  }
  if (value.phase.kind === 'finished') {
    const finalRankings = value.public.finalRankings
    if (!isAuthoritativeRanking(finalRankings, true)) {
      return false
    }
    const publicPlayerIds = new Set(value.public.players.map((player) => player.playerId))
    if (publicPlayerIds.size !== 9 || [...publicPlayerIds].some((playerId) => !finalRankings.some((standing) => standing.playerId === playerId))) {
      return false
    }
  }

  const currentRound = value.public.currentRound
  if (currentRound !== null) {
    if (!isObject(currentRound) || typeof currentRound.round !== 'number' || !isObject(currentRound.submissionCounts)) {
      return false
    }
    const counts = currentRound.submissionCounts
    if (!isSubmissionCount(counts.forecast) || !isSubmissionCount(counts.final) || !isSubmissionCount(counts.switch)) {
      return false
    }
    if (currentRound.forecastTally !== undefined && !isTally(currentRound.forecastTally)) {
      return false
    }
    if (currentRound.finalTally !== undefined && !isTally(currentRound.finalTally)) {
      return false
    }
    if (currentRound.tally !== undefined && !isTally(currentRound.tally)) {
      return false
    }
  }

  if (value.public.forecastTally !== undefined && !isTally(value.public.forecastTally)) {
    return false
  }
  if (value.public.finalTally !== undefined && !isTally(value.public.finalTally)) {
    return false
  }
  if (value.public.tally !== undefined && !isTally(value.public.tally)) {
    return false
  }

  if (!isObject(value.self) || typeof value.self.playerId !== 'string' || typeof value.self.score !== 'number' || typeof value.self.tokens !== 'number' || !isObject(value.self.abilities) || !isObject(value.self.pending)) {
    return false
  }

  const abilities = value.self.abilities
  if (!isObject(abilities.hide) || !isAbilityStatus(abilities.hide.status) || !isObject(abilities.switch) || !isAbilityStatus(abilities.switch.status)) {
    return false
  }

  return value.self.pending.forecast === null || isObject(value.self.pending.forecast)
}

export function parseServerFrame(value: unknown): WsServerFrame | null {
  if (!isObject(value) || value.version !== PROTOCOL_VERSION || (value.type !== 'state' && value.type !== 'error')) {
    return null
  }

  if (value.type === 'state' && isSafeState(value.body)) {
    return { version: PROTOCOL_VERSION, type: 'state', body: value.body }
  }

  if (value.type === 'error' && isObject(value.body) && typeof value.body.code === 'string' && typeof value.body.message === 'string') {
    return {
      version: PROTOCOL_VERSION,
      type: 'error',
      body: {
        code: value.body.code,
        message: value.body.message,
        ...(typeof value.body.commandId === 'string' ? { commandId: value.body.commandId } : {}),
        ...(typeof value.body.phaseId === 'string' ? { phaseId: value.body.phaseId } : {}),
      },
    }
  }

  return null
}

export function parseHttpSuccess(value: unknown): HttpSuccessResponse | null {
  if (!isObject(value) || value.version !== PROTOCOL_VERSION || !isObject(value.credentials) || !isObject(value.snapshot)) {
    return null
  }
  const credentials = value.credentials
  if (typeof credentials.sessionId !== 'string' || typeof credentials.playerId !== 'string' || typeof credentials.token !== 'string' || !isSafeState(value.snapshot)) {
    return null
  }
  if (credentials.sessionId !== value.snapshot.sessionId || credentials.playerId !== value.snapshot.self.playerId) {
    return null
  }
  return {
    version: PROTOCOL_VERSION,
    credentials: {
      sessionId: credentials.sessionId,
      playerId: credentials.playerId,
      token: credentials.token,
    },
    snapshot: value.snapshot,
  }
}

export function parseHttpError(value: unknown): HttpErrorResponse | null {
  if (!isObject(value) || value.version !== PROTOCOL_VERSION || !isObject(value.error) || typeof value.error.code !== 'string' || typeof value.error.message !== 'string') {
    return null
  }
  return {
    version: PROTOCOL_VERSION,
    error: {
      code: value.error.code,
      message: value.error.message,
      ...(typeof value.error.commandId === 'string' ? { commandId: value.error.commandId } : {}),
      ...(typeof value.error.phaseId === 'string' ? { phaseId: value.error.phaseId } : {}),
    },
  }
}
