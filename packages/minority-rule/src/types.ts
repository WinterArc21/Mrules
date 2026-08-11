/** The two sides in a Minority Rule round. */
export type Side = 'A' | 'B'

export const SIDES = ['A', 'B'] as const satisfies readonly Side[]

export const PLAYER_COUNT = 9
export const ROUND_COUNT = 8
export const STARTING_TOKENS = 10
export const MAX_WAGER = 3

export type PlayerId = string

/** The phases visible to the viewer. Submission is simultaneous inside each phase. */
export type Phase = 'forecast' | 'final' | 'switch' | 'finished'

export type SwitchDecision = 'stay' | 'switch'

export interface Tally {
  readonly A: number
  readonly B: number
}

/**
 * This is the complete result kept by the rules engine. It is not a public
 * view: finalSide, effectiveSide, and actualSide must not cross a viewer
 * boundary without the projection rules in projection.ts.
 */
export interface InternalRoundHistory {
  readonly round: number
  readonly forecast: Side
  /** The side submitted before the optional Switch decision. */
  readonly finalSide: Side
  /** The side used in the resolved tally after Switch is applied. */
  readonly effectiveSide: Side
  /** An explicit alias for the side that was actually resolved. */
  readonly actualSide: Side
  readonly wager: number
  /** True when the resolved final side differs from the forecast. */
  readonly changedFromForecastToFinal: boolean
  /** True when the submitted side differs from the forecast. */
  readonly changedFromForecastToSubmittedFinal: boolean
  readonly switchUsed: boolean
  readonly hideUsed: boolean
  readonly scoreEarned: number
  readonly tokensAfter: number
}

/** A history item after applying the public Hide privacy rule. */
export interface PublicRoundHistory {
  readonly round: number
  readonly forecast: Side
  /** Omitted while this history item is hidden and the match is not finished. */
  readonly effectiveSide?: Side
  readonly wager: number
  /** Omitted while hidden because it is a lossless alias for effectiveSide. */
  readonly changedFromForecastToFinal?: boolean
  readonly switchUsed: boolean
  readonly hideUsed: boolean
  readonly scoreEarned: number
  readonly tokensAfter: number
}

export interface PlayerState {
  readonly id: PlayerId
  readonly seat: number
  readonly score: number
  readonly tokens: number
  /** Public persistent availability. It changes only after resolution. */
  readonly hideAvailable: boolean
  /** Public persistent availability. It changes only after resolution. */
  readonly switchAvailable: boolean
  readonly connected: boolean

  // The following fields are private round state and are cleared after a round.
  readonly forecast?: Side
  readonly finalSide?: Side
  readonly wager?: number
  readonly hideUsedThisRound: boolean
  readonly switchDecision?: SwitchDecision

  readonly history: readonly InternalRoundHistory[]
}

export interface RoundResolution {
  readonly round: number
  readonly effectiveTally: Tally
  readonly minoritySide: Side
  readonly majoritySide: Side
}

export interface GameState {
  readonly phase: Phase
  /** The round currently accepting submissions, or the last round when finished. */
  readonly round: number
  readonly seed: string | number
  readonly players: readonly PlayerState[]
  /** Set after forecasts are revealed. */
  readonly forecastTally?: Tally
  /** Set after final sides are revealed as a tally. */
  readonly finalTally?: Tally
  readonly lastResolution?: RoundResolution
}

export interface GameConfig {
  readonly playerIds?: readonly PlayerId[]
  readonly seed?: string | number
}

export interface ForecastCommand {
  readonly type: 'forecast'
  readonly playerId: PlayerId
  readonly side: Side
}

export interface FinalCommand {
  readonly type: 'final'
  readonly playerId: PlayerId
  readonly side: Side
  readonly wager: number
  readonly hide?: boolean
}

export interface SwitchCommand {
  readonly type: 'switch'
  readonly playerId: PlayerId
  readonly decision: SwitchDecision
}

/** Commands that a player or bot may submit. */
export type PlayerCommand = ForecastCommand | FinalCommand | SwitchCommand

/** A coordinator command. Timeout includes a phase token to reject stale timers. */
export interface TimeoutCommand {
  readonly type: 'timeout'
  readonly round: number
  readonly phase: Exclude<Phase, 'finished'>
  readonly playerId?: PlayerId
}

export interface ConnectionCommand {
  readonly type: 'connection'
  readonly playerId: PlayerId
  readonly connected: boolean
}

export type GameCommand = PlayerCommand | TimeoutCommand | ConnectionCommand

export type RuleErrorCode =
  | 'UNKNOWN_PLAYER'
  | 'MATCH_FINISHED'
  | 'WRONG_PHASE'
  | 'DISCONNECTED'
  | 'ALREADY_SUBMITTED'
  | 'INVALID_SIDE'
  | 'INVALID_WAGER'
  | 'HIDE_UNAVAILABLE'
  | 'SWITCH_UNAVAILABLE'
  | 'ALREADY_DECIDED'
  | 'STALE_TIMEOUT'
  | 'INVALID_TIMEOUT'

export interface RuleError {
  readonly code: RuleErrorCode
  readonly message: string
  readonly playerId?: PlayerId
}

export interface PublicRoundResult {
  readonly playerId: PlayerId
  readonly wager: number
  readonly switchUsed: boolean
  readonly hideUsed: boolean
  /** Omitted for hidden seats until the match finishes. */
  readonly changedFromForecastToFinal?: boolean
  readonly scoreEarned: number
  readonly tokensAfter: number
}

export type DomainEvent =
  | {
      readonly type: 'forecast-revealed'
      readonly round: number
      readonly forecasts: Readonly<Record<PlayerId, Side>>
      readonly tally: Tally
    }
  | {
      readonly type: 'final-tally-revealed'
      readonly round: number
      readonly tally: Tally
    }
  | {
      readonly type: 'seat-defaulted'
      readonly round: number
      readonly phase: Exclude<Phase, 'finished'>
      readonly playerId: PlayerId
      readonly reason: 'timeout' | 'disconnected'
    }
  | {
      readonly type: 'seat-connection-changed'
      readonly playerId: PlayerId
      readonly connected: boolean
    }
  | {
      readonly type: 'round-resolved'
      readonly round: number
      readonly effectiveTally: Tally
      readonly minoritySide: Side
      readonly majoritySide: Side
      /** Results deliberately omit effective sides. Use a projection for views. */
      readonly results: readonly PublicRoundResult[]
    }
  | {
      readonly type: 'match-finished'
      readonly round: number
    }

export interface ReduceResult {
  readonly state: GameState
  readonly events: readonly DomainEvent[]
  readonly error?: RuleError
}

export interface Standing {
  readonly rank: number
  readonly playerId: PlayerId
  readonly seat: number
  readonly score: number
  readonly tokens: number
}

export interface PublicPlayerView {
  readonly id: PlayerId
  readonly seat: number
  readonly score: number
  readonly tokens: number
  readonly hideAvailable: boolean
  readonly switchAvailable: boolean
  readonly connected: boolean
  /** Forecasts are omitted until the forecast reveal transition. */
  readonly forecast?: Side
  readonly history: readonly PublicRoundHistory[]
}

export interface PublicGameView {
  readonly phase: Phase
  readonly round: number
  readonly totalRounds: number
  readonly players: readonly PublicPlayerView[]
  readonly forecastTally?: Tally
  readonly finalTally?: Tally
  readonly lastResolution?: RoundResolution
  readonly standings: readonly Standing[]
  readonly finalRankings?: readonly Standing[]
}

export interface PrivatePlayerView {
  readonly id: PlayerId
  readonly seat: number
  readonly score: number
  readonly tokens: number
  readonly hideAvailable: boolean
  readonly switchAvailable: boolean
  readonly connected: boolean
  readonly forecast?: Side
  readonly finalSide?: Side
  readonly currentSide?: Side
  readonly wager?: number
  readonly hideUsedThisRound: boolean
  readonly switchDecision?: SwitchDecision
  readonly history: readonly InternalRoundHistory[]
}

export type BotAction = 'forecast' | 'final' | 'switch'

export interface ViewerGameView extends PublicGameView {
  readonly viewerId: PlayerId
  readonly own: PrivatePlayerView
  readonly legalActions: readonly BotAction[]
}

/**
 * The only state a bot strategy receives. `players` and `publicGame` are
 * public projections. `own` is private to the bot's seat.
 */
export interface BotObservation {
  readonly viewerId: PlayerId
  readonly phase: Phase
  readonly round: number
  readonly totalRounds: number
  readonly players: readonly PublicPlayerView[]
  readonly own: PrivatePlayerView
  readonly forecastTally?: Tally
  readonly finalTally?: Tally
  readonly lastResolution?: RoundResolution
  readonly standings: readonly Standing[]
  readonly legalActions: readonly BotAction[]
  readonly publicGame: PublicGameView
}

export type BotArchetype =
  | 'Conservative'
  | 'Aggressive'
  | 'Forecast Loyalist'
  | 'Bluffer'
  | 'Contrarian'
  | 'Pattern Reader'
  | 'Closer'
  | 'Adaptive'

export const BOT_ARCHETYPES = [
  'Conservative',
  'Aggressive',
  'Forecast Loyalist',
  'Bluffer',
  'Contrarian',
  'Pattern Reader',
  'Closer',
  'Adaptive',
] as const satisfies readonly BotArchetype[]
