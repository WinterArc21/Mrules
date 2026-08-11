import {
  PROTOCOL_VERSION,
  toWireSide,
  type AbilityStatus,
  type CurrentRoundProjection,
  type DisplaySide,
  type ResolvedRoundHistory,
  type SafeState,
  type SessionCommand,
  type Standing,
  type SubmissionCount,
  type Tally,
} from './protocol'
import type { ClientSnapshot, SessionClientLike } from './transport'

const DEMO_SESSION_ID = 'fault-line-demo'
const DEMO_PLAYER_ID = 'seat-01'
const DEMO_NAMES = ['NORTH', 'ECHO', 'VECTOR', 'NINE', 'SILT', 'INDEX', 'DELTA', 'NULL', 'TRACE']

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
  phase: 'forecast' | 'final' | 'switch' | 'replay',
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

function demoStandings(score: number, tokens: number): readonly Standing[] {
  const raw = DEMO_NAMES.map((_, index) => ({
    playerId: index === 0 ? DEMO_PLAYER_ID : `seat-${String(index + 1).padStart(2, '0')}`,
    seat: index + 1,
    score: index === 0 ? score : Math.max(0, 12 - index),
    tokens: index === 0 ? tokens : Math.max(0, 10 - (index % 4)),
  }))
  return raw
    .slice()
    .sort((left, right) => right.score - left.score || right.tokens - left.tokens || left.seat - right.seat)
    .map((entry, index) => ({ ...entry, rank: index + 1 }))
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
  const publicPlayers = (kind === 'lobby' ? DEMO_NAMES.slice(0, 1) : DEMO_NAMES).map((displayName, index) => ({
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
  const standings = demoStandings(self.score, self.tokens)
  return {
    sessionId: DEMO_SESSION_ID,
    revision,
    phase: { phaseId: `demo-r${round}-${kind}-${revision}`, kind },
    public: {
      players: publicPlayers,
      currentRound: current,
      resolvedHistory: history,
      ...(kind === 'finished' ? { finalRankings: standings } : kind !== 'lobby' ? { standings } : {}),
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
            currentRound(this.round, 'replay', { forecast: tally(5, 4), final: tally(3, 6) }),
            this.history,
          ),
        )
        return true
    }
  }

  public reset(): void {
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
      const finishedHistory = this.history.map((entry) => ({
        ...entry,
        replayStatus: 'finished' as const,
        results: entry.results.map((result) => result.effectiveSide === 'hidden'
          ? { ...result, effectiveSide: result.forecast.side }
          : result),
      }))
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

  private updateState(state: SafeState): void {
    this.state = { ...this.state, state, error: null, status: 'online' }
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
