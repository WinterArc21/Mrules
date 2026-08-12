import type {
  BotArchetype,
  GameState,
} from '@minority-rule/rules'
import type {
  PhaseKind,
  SafeState,
  SessionCredentials,
  WsCommandEnvelope,
} from '@minority-rule/protocol'

/** The small part of a ws implementation used by the session coordinator. */
export interface WebSocketLike {
  readonly readyState?: number
  send(data: string): void
  close?(code?: number, reason?: string): void
  on(event: string, listener: (...args: readonly unknown[]) => void): void
}

export type SeatKind = 'human' | 'bot'

export interface SessionSeat {
  readonly playerId: string
  readonly seat: number
  readonly displayName: string
  readonly kind: SeatKind
  readonly token: string | undefined
  readonly botArchetype: BotArchetype | undefined
  connected: boolean
  socket: WebSocketLike | undefined
}

export interface SessionProjectionSource {
  readonly sessionId: string
  readonly revision: number
  readonly phaseId: string
  readonly phaseKind: PhaseKind
  /** Epoch milliseconds when the server closes the current timed phase. */
  readonly phaseDeadline: number | undefined
  /** Full duration of the current timed phase in milliseconds. */
  readonly phaseDurationMs: number | undefined
  readonly seats: readonly SessionSeat[]
  readonly game: GameState | undefined
  readonly pendingWagers: ReadonlyMap<string, number>
}

export interface PhaseDurationOverrides {
  readonly forecast?: number
  readonly final?: number
  readonly switch?: number
}

export interface SessionOptions {
  /** How long one forecast, final, or switch phase may wait. */
  readonly phaseTimeoutMs?: number
  /** Per-phase overrides for the phase timeout. */
  readonly phaseDurationsMs?: PhaseDurationOverrides
  /** Delay before a bot submits its action. */
  readonly botDelayMs?: number
  /** A deterministic seed used by the rules package and bot strategies. */
  readonly seed?: string | number
}

export interface SessionCredentialsResult {
  readonly credentials: SessionCredentials
  readonly snapshot: SafeState
}

export interface SessionCommandSuccess {
  readonly ok: true
  readonly snapshot: SafeState
}

export interface SessionCommandFailure {
  readonly ok: false
  readonly error: {
    readonly code: 'invalid_request' | 'unauthenticated' | 'session_not_found' | 'phase_mismatch' |
      'command_rejected' | 'command_duplicate' | 'not_allowed' | 'internal_error'
    readonly message: string
    readonly commandId?: string
    readonly phaseId?: string
  }
}

export type SessionCommandResult = SessionCommandSuccess | SessionCommandFailure

export type SessionCommand = WsCommandEnvelope
