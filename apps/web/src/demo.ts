import {
  PROTOCOL_VERSION,
  toWireSide,
  type AbilityStatus,
  type CurrentRoundProjection,
  type DisplaySide,
  type PhaseKind,
  type ResolvedRoundHistory,
  type SafeState,
  type SessionCommand,
  type SubmissionCount,
  type Tally,
} from './protocol'
import type { ClientSnapshot, SessionClientLike } from './transport'

const DEMO_SESSION_ID = 'chamber-demo'
const DEMO_PLAYER_ID = 'seat-01'
const DEMO_NAMES = ['NORTH', 'ECHO', 'VECTOR', 'NINE', 'SILT', 'INDEX', 'DELTA', 'NULL', 'TRACE']

/** Journey timings. The real server owns these in a live match. */
const PHASE_DURATIONS_MS: Partial<Record<PhaseKind, number>> = {
  forecast: 60_000,
  final: 60_000,
  switch: 20_000,
  replay: 20_000,
}

function count(submitted: number, eligible = 9): SubmissionCount {
  return { submitted, eligible }
}

function abilities(hide: AbilityStatus = 'available', switchStatus: AbilityStatus = 'available') {
  return { hide: { status: hide }, switch: { status: switchStatus } }
}

function tally(A: number, B: number): Tally {
  return { A, B }
}

function currentRound(
  round: number,
  phase: 'forecast' | 'final' | 'switch',
  tallies?: { forecast?: Tally; final?: Tally },
): CurrentRoundProjection {
  const submitted = phase === 'forecast' ? 1 : phase === 'final' ? 9 : 9
  return {
    round,
    submissionCounts: {
      forecast: count(submitted),
      final: count(phase === 'forecast' ? 0 : 9),
      switch: count(phase === 'switch' ? 1 : 0),
    },
    ...(tallies?.forecast === undefined ? {} : { forecastTally: tallies.forecast }),
    ...(tallies?.final === undefined ? {} : { finalTally: tallies.final, tally: tallies.final }),
  }
}

function phaseState(
  kind: SafeState['phase']['kind'],
  round: number,
  revision: number,
  pending: SafeState['self']['pending'],
  selfOverrides: Partial<SafeState['self']> = {},
  current: CurrentRoundProjection | null = null,
  history: readonly ResolvedRoundHistory[] = [],
): SafeState {
  const publicPlayers = DEMO_NAMES.map((displayName, index) => ({
    playerId: index === 0 ? DEMO_PLAYER_ID : `seat-${String(index + 1).padStart(2, '0')}`,
    displayName,
    ...(kind === 'final' || kind === 'switch' || kind === 'replay' || kind === 'finished'
      ? { forecast: index % 3 === 0 ? ('yes' as const) : ('no' as const) }
      : {}),
  }))
  const self = {
    playerId: DEMO_PLAYER_ID,
    score: 12,
    tokens: 7,
    abilities: abilities(),
    pending,
    ...selfOverrides,
  }
  const durationMs = PHASE_DURATIONS_MS[kind]
  return {
    sessionId: DEMO_SESSION_ID,
    revision,
    phase: {
      phaseId: `demo-r${round}-${kind}-${revision}`,
      kind,
      ...(durationMs === undefined ? {} : { deadline: Date.now() + durationMs, durationMs }),
    },
    public: {
      players: publicPlayers,
      currentRound: current,
      resolvedHistory: history,
    },
    self,
  }
}

function initialState(): SafeState {
  return phaseState(
    'lobby',
    1,
    0,
    { forecast: null, final: null, switch: null },
    { score: 12, tokens: 10 },
    null,
  )
}

function makeHistory(round: number, phaseId: string, hideOwn: boolean, finished = false): ResolvedRoundHistory {
  const results: ResolvedRoundHistory['results'] = DEMO_NAMES.map((_, index) => {
    const playerId = index === 0 ? DEMO_PLAYER_ID : `seat-${String(index + 1).padStart(2, '0')}`
    const side: 'yes' | 'no' = index === 0 || index === 4 || index === 7 ? 'yes' : 'no'
    const isOwnHidden = index === 0 && hideOwn && !finished
    const hideStatus: AbilityStatus = index === 0 && hideOwn ? 'exhausted' : 'available'
    const switchStatus: AbilityStatus = index === 2 ? 'exhausted' : 'available'
    return {
      playerId,
      forecast: { side, wager: index === 0 ? 2 : index % 3 },
      scoreGain: index === 0 || index === 4 || index === 7 ? 4 : 0,
      tokens: index === 0 ? 8 : 10 - (index % 3),
      abilities: {
        hide: { status: hideStatus, used: index === 0 && hideOwn },
        switch: { status: switchStatus, used: index === 2 },
      },
      effectiveSide: isOwnHidden ? ('hidden' as const) : side,
    }
  })
  return { round, phaseId, replayStatus: finished ? 'finished' : 'in-progress', results }
}

export class DemoClient implements SessionClientLike {
  private listeners = new Set<() => void>()

  private state: ClientSnapshot = {
    state: initialState(),
    credentials: { sessionId: DEMO_SESSION_ID, playerId: DEMO_PLAYER_ID, token: 'demo-token' },
    status: 'online',
    error: null,
  }

  private round = 1

  private revision = 0

  private history: ResolvedRoundHistory[] = []

  private phaseTimer: ReturnType<typeof setTimeout> | undefined

  public getSnapshot(): ClientSnapshot {
    return this.state
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  public connect(): void {
    this.update({ status: 'online', error: null })
  }

  public async createSession(): Promise<void> {
    this.connect()
  }

  public async joinSession(): Promise<void> {
    this.connect()
  }

  public sendCommand(command: SessionCommand): boolean {
    const state = this.state.state
    if (state === null) {
      return false
    }

    switch (command.name) {
      case 'lobby.start':
        if (state.phase.kind !== 'lobby') {
          return false
        }
        this.updateState(
          phaseState(
            'forecast',
            this.round,
            ++this.revision,
            { forecast: null, final: null, switch: null },
            { score: 12, tokens: 10 },
            currentRound(this.round, 'forecast'),
            this.history,
          ),
        )
        return true
      case 'forecast.submit':
        if (state.phase.kind !== 'forecast') {
          return false
        }
        this.updateState(
          phaseState(
            'final',
            this.round,
            ++this.revision,
            { forecast: command.payload, final: null, switch: null },
            { score: 12, tokens: 10 },
            currentRound(this.round, 'final', { forecast: tally(5, 4) }),
            this.history,
          ),
        )
        return true
      case 'final.submit':
        if (state.phase.kind !== 'final') {
          return false
        }
        this.updateState(
          phaseState(
            'switch',
            this.round,
            ++this.revision,
            { forecast: state.self.pending.forecast, final: command.payload, switch: null },
            {
              score: 12,
              tokens: 8,
              abilities: abilities(command.payload.useHide ? 'exhausted' : 'available', 'available'),
            },
            currentRound(this.round, 'switch', { forecast: tally(5, 4), final: tally(6, 3) }),
            this.history,
          ),
        )
        return true
      case 'switch.submit':
        if (state.phase.kind !== 'switch') {
          return false
        }
        this.history = [...this.history, makeHistory(this.round, `demo-r${this.round}-replay`, state.self.pending.final?.useHide ?? false)]
        this.updateState(
          phaseState(
            'replay',
            this.round,
            ++this.revision,
            { forecast: null, final: null, switch: command.payload },
            {
              score: command.payload.useSwitch ? 16 : 12,
              tokens: 8,
              abilities: abilities(state.self.abilities.hide.status, command.payload.useSwitch ? 'exhausted' : 'available'),
            },
            null,
            this.history,
          ),
        )
        return true
    }
  }

  public reset(): void {
    this.clearPhaseTimer()
    this.round = 1
    this.revision = 0
    this.history = []
    this.state = {
      state: initialState(),
      credentials: this.state.credentials,
      status: 'online',
      error: null,
    }
    this.notify()
  }

  public advanceReplay(): void {
    const state = this.state.state
    if (state?.phase.kind !== 'replay') {
      return
    }
    if (this.round >= 8) {
      const finishedHistory = this.history.map((entry) => ({ ...entry, replayStatus: 'finished' as const }))
      this.history = finishedHistory
      this.updateState(
        phaseState(
          'finished',
          this.round,
          ++this.revision,
          { forecast: null, final: null, switch: null },
          { score: 16, tokens: 8, abilities: abilities('exhausted', 'exhausted') },
          null,
          finishedHistory,
        ),
      )
      return
    }
    this.round += 1
    this.updateState(
      phaseState(
        'forecast',
        this.round,
        ++this.revision,
        { forecast: null, final: null, switch: null },
        { score: 16, tokens: 8 },
        currentRound(this.round, 'forecast'),
        this.history,
      ),
    )
  }

  /**
   * When the local deadline passes, do what the server would do: apply a
   * default action for the seat and move the round forward.
   */
  private schedulePhaseTimer(state: SafeState): void {
    this.clearPhaseTimer()
    const durationMs = state.phase.durationMs
    if (durationMs === undefined) {
      return
    }
    this.phaseTimer = setTimeout(() => {
      const current = this.state.state
      if (current === null || current.phase.phaseId !== state.phase.phaseId) {
        return
      }
      switch (current.phase.kind) {
        case 'forecast':
          this.sendCommand({ name: 'forecast.submit', payload: { side: 'yes', wager: 1 } })
          return
        case 'final':
          this.sendCommand({
            name: 'final.submit',
            payload: { side: current.self.pending.forecast?.side ?? 'yes', useHide: false },
          })
          return
        case 'switch':
          this.sendCommand({ name: 'switch.submit', payload: { useSwitch: false } })
          return
        case 'replay':
          this.advanceReplay()
          return
        default:
          return
      }
    }, durationMs)
  }

  private clearPhaseTimer(): void {
    if (this.phaseTimer !== undefined) {
      clearTimeout(this.phaseTimer)
      this.phaseTimer = undefined
    }
  }

  private updateState(state: SafeState): void {
    this.state = { ...this.state, state, error: null, status: 'online' }
    this.schedulePhaseTimer(state)
    this.notify()
  }

  private update(update: Partial<ClientSnapshot>): void {
    this.state = { ...this.state, ...update }
    this.notify()
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener()
    }
  }
}

export function displaySideForDemo(side: DisplaySide): string {
  return toWireSide(side)
}

export { PROTOCOL_VERSION }
