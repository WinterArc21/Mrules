import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'

import { DemoClient } from './demo'
import {
  fromWireSide,
  toWireSide,
  type AbilityStatus,
  type CurrentRoundProjection,
  type DisplaySide,
  type PhaseKind,
  type PublicPlayer,
  type ResolvedPlayerResult,
  type ResolvedRoundHistory,
  type SafeState,
  type SessionCommand,
  type Standing,
  type SubmissionCount,
  type Tally,
} from './protocol'
import { SessionClient, type ClientSnapshot, type SessionClientLike } from './transport'
import './styles.css'

type Tab = 'table' | 'ledger' | 'chronicle'

type ExtendedPublicProjection = SafeState['public'] & {
  readonly tally?: Tally
  readonly forecastTally?: Tally
  readonly finalTally?: Tally
}

const TOTAL_ROUNDS = 8
const PLAYER_TOTAL = 9
const VERDICT_AUTO_MS = 15_000

const PHASE_LABELS: Record<PhaseKind, string> = {
  lobby: 'ASSEMBLY',
  forecast: 'FORECAST',
  final: 'FINAL VOTE',
  switch: 'SWITCH WINDOW',
  replay: 'VERDICT',
  finished: 'ADJOURNED',
}

const PHASE_STEP: Record<PhaseKind, number> = {
  lobby: 0,
  forecast: 1,
  final: 2,
  switch: 3,
  replay: 4,
  finished: 4,
}

/* ------------------------------------------------------------------ */
/* State helpers                                                       */
/* ------------------------------------------------------------------ */

function displayNameFor(players: readonly PublicPlayer[], playerId: string): string {
  return players.find((player) => player.playerId === playerId)?.displayName ?? playerId.slice(0, 8).toUpperCase()
}

function nameParts(displayName: string): { readonly primary: string; readonly secondary?: string } {
  const separator = displayName.indexOf(' · ')
  if (separator === -1) {
    return { primary: displayName.toUpperCase() }
  }
  return {
    primary: displayName.slice(0, separator).toUpperCase(),
    secondary: displayName.slice(separator + 3).toUpperCase(),
  }
}

function currentRound(state: SafeState): CurrentRoundProjection | null {
  return state.public.currentRound
}

function boundedInteger(value: number | undefined, maximum: number, fallback: number): number {
  const candidate = value === undefined || !Number.isFinite(value) ? fallback : Math.trunc(value)
  return Math.max(0, Math.min(maximum, candidate))
}

function completedRoundsFor(state: SafeState): number {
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

function paddedRoundCounter(value: number): string {
  return String(value).padStart(2, '0')
}

function countsFor(state: SafeState, phase: 'forecast' | 'final' | 'switch'): SubmissionCount {
  const raw = currentRound(state)?.submissionCounts[phase]
  const eligible = boundedInteger(raw?.eligible, PLAYER_TOTAL, state.public.players.length || PLAYER_TOTAL)
  return {
    submitted: boundedInteger(raw?.submitted, eligible, 0),
    eligible,
  }
}

function finalTallyFor(state: SafeState): Tally | undefined {
  const current = currentRound(state) as (CurrentRoundProjection & { readonly tally?: Tally }) | null
  const publicProjection = state.public as ExtendedPublicProjection
  return current?.finalTally ?? current?.tally ?? publicProjection.finalTally ?? publicProjection.tally
}

function forecastTallyFor(state: SafeState): Tally | undefined {
  const current = currentRound(state)
  if (current?.forecastTally !== undefined) {
    return current.forecastTally
  }
  const publicProjection = state.public as ExtendedPublicProjection
  if (publicProjection.forecastTally !== undefined) {
    return publicProjection.forecastTally
  }
  const known = state.public.players.filter((player) => player.forecast !== undefined)
  if (known.length === 0) {
    return undefined
  }
  const a = known.filter((player) => player.forecast === 'yes').length
  return { A: a, B: known.length - a }
}

function latestHistory(state: SafeState): ResolvedRoundHistory | undefined {
  return state.public.resolvedHistory[state.public.resolvedHistory.length - 1]
}

function resultForPlayer(history: ResolvedRoundHistory | undefined, playerId: string): ResolvedPlayerResult | undefined {
  return history?.results.find((result) => result.playerId === playerId)
}

function minoritySideFor(history: ResolvedRoundHistory): DisplaySide {
  const scorer = history.results.find((result) => result.scoreGain > 0 && result.effectiveSide !== 'hidden')
  if (scorer !== undefined && scorer.effectiveSide !== 'hidden') {
    return fromWireSide(scorer.effectiveSide)
  }
  const visibleA = history.results.filter((result) => result.effectiveSide === 'yes').length
  const visibleB = history.results.filter((result) => result.effectiveSide === 'no').length
  return visibleA <= visibleB ? 'A' : 'B'
}

function resolvedTallyFor(history: ResolvedRoundHistory): { readonly a: number; readonly b: number; readonly hidden: number } {
  const a = history.results.filter((result) => result.effectiveSide === 'yes').length
  const b = history.results.filter((result) => result.effectiveSide === 'no').length
  return { a, b, hidden: history.results.length - a - b }
}

function completeRankingFor(state: SafeState): readonly Standing[] | null {
  const publicProjection = state.public as ExtendedPublicProjection
  const ranking = state.phase.kind === 'finished'
    ? publicProjection.finalRankings
    : publicProjection.standings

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

function connectionLabel(status: ClientSnapshot['status']): string {
  switch (status) {
    case 'online':
      return 'LIVE'
    case 'connecting':
      return 'OPENING'
    case 'reconnecting':
      return 'RECONNECTING'
    case 'offline':
      return 'OFFLINE'
    case 'idle':
      return 'LOCAL'
  }
}

function phaseAnnouncement(state: SafeState | null): string {
  if (state === null) {
    return 'Waiting for a session.'
  }
  return `${PHASE_LABELS[state.phase.kind]}. Round ${state.phase.kind === 'lobby' ? 'lobby' : `${completedRoundsFor(state)} of ${TOTAL_ROUNDS}`}.`
}

function statusForAbility(status: AbilityStatus, pending: boolean): string {
  if (pending) {
    return 'ARMED'
  }
  if (status === 'exhausted') {
    return 'SPENT'
  }
  if (status === 'available') {
    return 'HELD'
  }
  return 'CLOSED'
}

/* ------------------------------------------------------------------ */
/* Timing hooks                                                        */
/* ------------------------------------------------------------------ */

/** Remaining milliseconds until the phase deadline, or null when untimed. */
function useCountdown(deadline: number | undefined): number | null {
  const [remaining, setRemaining] = useState<number | null>(() =>
    deadline === undefined ? null : Math.max(0, deadline - Date.now()),
  )

  useEffect(() => {
    if (deadline === undefined) {
      setRemaining(null)
      return
    }
    setRemaining(Math.max(0, deadline - Date.now()))
    const timer = setInterval(() => {
      setRemaining(Math.max(0, deadline - Date.now()))
    }, 200)
    return () => clearInterval(timer)
  }, [deadline])

  return remaining
}

function secondsLabel(remainingMs: number): string {
  const totalSeconds = Math.ceil(remainingMs / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

/* ------------------------------------------------------------------ */
/* App shell                                                           */
/* ------------------------------------------------------------------ */

function useClientSnapshot(client: SessionClientLike): ClientSnapshot {
  const [snapshot, setSnapshot] = useState(() => client.getSnapshot())
  useEffect(() => {
    setSnapshot(client.getSnapshot())
    return client.subscribe(() => setSnapshot(client.getSnapshot()))
  }, [client])
  return snapshot
}

function App(): React.JSX.Element {
  const demoMode = useMemo(() => new URLSearchParams(window.location.search).get('demo') === '1', [])
  const client = useMemo<SessionClientLike>(() => (demoMode ? new DemoClient() : new SessionClient()), [demoMode])
  const snapshot = useClientSnapshot(client)
  const [displayName, setDisplayName] = useState('')
  const [sessionCode, setSessionCode] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    client.connect()
  }, [client])

  useEffect(() => {
    if (snapshot.state !== null) {
      document.title = `${PHASE_LABELS[snapshot.state.phase.kind]} · MINORITY RULE`
    }
  }, [snapshot.state])

  async function createSession(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    setFormError(null)
    try {
      await client.createSession(displayName)
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not create the session.')
    }
  }

  async function joinSession(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    setFormError(null)
    try {
      await client.joinSession(sessionCode, displayName)
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not join the session.')
    }
  }

  return (
    <div className="app-root">
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {phaseAnnouncement(snapshot.state)}
      </div>
      {snapshot.state === null ? (
        <EntranceScreen
          demoMode={demoMode}
          displayName={displayName}
          sessionCode={sessionCode}
          error={formError ?? snapshot.error}
          status={snapshot.status}
          onDisplayNameChange={setDisplayName}
          onSessionCodeChange={setSessionCode}
          onCreate={createSession}
          onJoin={joinSession}
        />
      ) : (
        <GameShell client={client} snapshot={snapshot} demoMode={demoMode} />
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Entrance                                                            */
/* ------------------------------------------------------------------ */

interface EntranceScreenProps {
  readonly demoMode: boolean
  readonly displayName: string
  readonly sessionCode: string
  readonly error: string | null
  readonly status: ClientSnapshot['status']
  readonly onDisplayNameChange: (value: string) => void
  readonly onSessionCodeChange: (value: string) => void
  readonly onCreate: (event: FormEvent<HTMLFormElement>) => void
  readonly onJoin: (event: FormEvent<HTMLFormElement>) => void
}

const JOURNEY_STEPS: readonly { readonly numeral: string; readonly name: string; readonly time: string; readonly copy: string }[] = [
  { numeral: 'I', name: 'FORECAST', time: '60 SEC', copy: 'Declare the side you lean toward. Every lean goes public.' },
  { numeral: 'II', name: 'FINAL VOTE', time: '60 SEC', copy: 'The leans are public. Vote in secret. Veil it with Hide.' },
  { numeral: 'III', name: 'SWITCH', time: '20 SEC', copy: 'The tally is out. Hold your side, or use your one Switch.' },
  { numeral: 'IV', name: 'VERDICT', time: '—', copy: 'The minority earns twice its pledge. The majority earns nothing.' },
]

function EntranceScreen({
  demoMode,
  displayName,
  sessionCode,
  error,
  status,
  onDisplayNameChange,
  onSessionCodeChange,
  onCreate,
  onJoin,
}: EntranceScreenProps): React.JSX.Element {
  return (
    <main className="entrance-screen">
      <header className="entrance-masthead">
        <div className="brand-lockup">
          <span className="brand-sigil" aria-hidden="true">◆</span>
          <span>MINORITY RULE</span>
        </div>
        <div className="connection-readout">
          <span className={`status-dot status-${status}`} aria-hidden="true" />
          {connectionLabel(status)}
        </div>
      </header>

      <section className="entrance-hero" aria-labelledby="entrance-title">
        <p className="entrance-kicker">NINE SEATS · EIGHT ROUNDS · ONE CHAMBER</p>
        <h1 id="entrance-title">Pick the side<br /><em>no one picks.</em></h1>
        <p className="entrance-sub">Conviction over consensus. The fewest win.</p>
      </section>

      <section className="entrance-entry" aria-label="Session entry">
        <form onSubmit={onCreate} className="entry-card">
          <h2>Open a chamber</h2>
          <label htmlFor="display-name">Your name on the floor</label>
          <input
            id="display-name"
            value={displayName}
            onChange={(event) => onDisplayNameChange(event.target.value)}
            maxLength={64}
            autoComplete="nickname"
            placeholder="EARN A NAME"
            required
          />
          <button className="action-button action-primary" type="submit" disabled={demoMode}>
            {demoMode ? 'DEMO IN SESSION' : 'TAKE THE FIRST SEAT'}
          </button>
        </form>
        <div className="entry-rule" aria-hidden="true"><span>OR</span></div>
        <form onSubmit={onJoin} className="entry-card">
          <h2>Enter by invitation</h2>
          <label htmlFor="session-code">Chamber code</label>
          <input
            id="session-code"
            value={sessionCode}
            onChange={(event) => onSessionCodeChange(event.target.value)}
            maxLength={128}
            autoCapitalize="none"
            placeholder="PASTE CODE"
            disabled={demoMode}
          />
          <button className="action-button action-secondary" type="submit" disabled={demoMode}>
            ENTER THE CHAMBER
          </button>
        </form>
      </section>

      <section className="journey-strip" aria-label="How a round plays">
        {JOURNEY_STEPS.map((step) => (
          <div key={step.numeral} className="journey-step">
            <span className="journey-numeral">{step.numeral}</span>
            <span className="journey-name">{step.name}</span>
            <span className="journey-time">{step.time}</span>
            <span className="journey-copy">{step.copy}</span>
          </div>
        ))}
      </section>

      {demoMode ? (
        <div className="demo-strip" role="status">
          <span className="signal-chip">LOCAL DEMO</span>
          <span>Remove <code>?demo=1</code> to play against the live server.</span>
        </div>
      ) : null}
      {error ? <p className="form-error" role="alert">{error}</p> : null}

      <footer className="entrance-footer">
        <span>SEALED BALLOTS</span>
        <span aria-hidden="true">◆</span>
        <span>NO PARTIAL REVEALS</span>
        <span aria-hidden="true">◆</span>
        <span>ONE HIDE · ONE SWITCH</span>
      </footer>
    </main>
  )
}

/* ------------------------------------------------------------------ */
/* Game shell                                                          */
/* ------------------------------------------------------------------ */

interface GameShellProps {
  readonly client: SessionClientLike
  readonly snapshot: ClientSnapshot
  readonly demoMode: boolean
}

function GameShell({ client, snapshot, demoMode }: GameShellProps): React.JSX.Element {
  const state = snapshot.state as SafeState
  const [tab, setTab] = useState<Tab>('table')
  const [actionError, setActionError] = useState<string | null>(null)
  const [forecastSide, setForecastSide] = useState<DisplaySide>('A')
  const [wager, setWager] = useState(1)
  const [finalSide, setFinalSide] = useState<DisplaySide>('A')
  const [useHide, setUseHide] = useState(false)
  const [useSwitch, setUseSwitch] = useState(false)
  const [ackedRounds, setAckedRounds] = useState<number | null>(null)

  const historyLength = state.public.resolvedHistory.length

  // Seed once per shell mount; a reload must not replay old verdicts.
  useEffect(() => {
    setAckedRounds((current) => (current === null ? historyLength : current))
  }, [])

  useEffect(() => {
    const forecast = state.self.pending.forecast
    setForecastSide(forecast === null ? 'A' : fromWireSide(forecast.side))
    setWager(forecast?.wager ?? 1)
    const final = state.self.pending.final
    setFinalSide(final === null ? (forecast === null ? 'A' : fromWireSide(forecast.side)) : fromWireSide(final.side))
    setUseHide(final?.useHide ?? false)
    setUseSwitch(state.self.pending.switch?.useSwitch ?? false)
    setActionError(null)
  }, [state.phase.phaseId, state.self.pending])

  function send(command: SessionCommand): void {
    setActionError(null)
    if (!client.sendCommand(command)) {
      setActionError('The action is not ready for this phase. Wait for the next state.')
    }
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement || event.target instanceof HTMLTextAreaElement) {
      return
    }
    if (event.key.toLowerCase() === 'a' || event.key.toLowerCase() === 'b') {
      const selected = event.key.toUpperCase() as DisplaySide
      if (state.phase.kind === 'forecast') {
        setForecastSide(selected)
        event.preventDefault()
      } else if (state.phase.kind === 'final') {
        setFinalSide(selected)
        event.preventDefault()
      }
    }
    if (state.phase.kind === 'final' && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      setFinalSide(event.key === 'ArrowLeft' ? 'A' : 'B')
      event.preventDefault()
    }
    if (state.phase.kind === 'forecast' && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      setForecastSide(event.key === 'ArrowLeft' ? 'A' : 'B')
      event.preventDefault()
    }
    if (state.phase.kind === 'forecast' && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      setWager((current) => Math.max(0, Math.min(3, current + (event.key === 'ArrowUp' ? 1 : -1))))
      event.preventDefault()
    }
  }

  const verdictHistory = latestHistory(state)
  const showVerdict = verdictHistory !== undefined
    && ackedRounds !== null
    && historyLength > ackedRounds
    && (state.phase.kind === 'forecast' || state.phase.kind === 'replay' || state.phase.kind === 'finished')

  function continueFromVerdict(): void {
    setAckedRounds(historyLength)
    if (state.phase.kind === 'replay' && client instanceof DemoClient) {
      client.advanceReplay()
    }
  }

  return (
    <div className="game-shell" onKeyDown={handleKeyDown}>
      <TopBar state={state} status={snapshot.status} error={snapshot.error} demoMode={demoMode} onExit={client.reset} />
      <MobileTabs active={tab} onChange={setTab} />
      <main className={`chamber-main active-${tab}`}>
        <TableStage state={state} />
        <Dossier
          state={state}
          client={client}
          actionError={actionError}
          forecastSide={forecastSide}
          wager={wager}
          finalSide={finalSide}
          useHide={useHide}
          useSwitch={useSwitch}
          onForecastSide={setForecastSide}
          onWager={setWager}
          onFinalSide={setFinalSide}
          onUseHide={setUseHide}
          onUseSwitch={setUseSwitch}
          onSend={send}
        />
      </main>
      <BottomLedgers state={state} activeTab={tab} />
      {showVerdict && verdictHistory !== undefined ? (
        <VerdictOverlay state={state} history={verdictHistory} onContinue={continueFromVerdict} />
      ) : null}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Top bar and tabs                                                    */
/* ------------------------------------------------------------------ */

interface TopBarProps {
  readonly state: SafeState
  readonly status: ClientSnapshot['status']
  readonly error: string | null
  readonly demoMode: boolean
  readonly onExit: () => void
}

function TopBar({ state, status, error, demoMode, onExit }: TopBarProps): React.JSX.Element {
  const completed = completedRoundsFor(state)
  const remaining = useCountdown(state.phase.deadline)
  const urgent = remaining !== null && (state.phase.kind === 'switch' || remaining < 10_000)
  return (
    <header className="top-bar">
      <div className="top-brand"><span className="brand-sigil" aria-hidden="true">◆</span><span>MINORITY RULE</span></div>
      <div className="top-center">
        <span className="top-label">ROUND</span>
        <strong className="round-counter" aria-label={`ROUND ${paddedRoundCounter(completed)} / ${paddedRoundCounter(TOTAL_ROUNDS)}`}>
          {paddedRoundCounter(completed)}<small> / {paddedRoundCounter(TOTAL_ROUNDS)}</small>
        </strong>
        <span className="top-divider" aria-hidden="true" />
        <span className="top-label">PHASE</span>
        <strong className="phase-word">{PHASE_LABELS[state.phase.kind]}</strong>
        {remaining !== null ? (
          <span className={`top-timer ${urgent ? 'is-urgent' : ''}`} aria-label={`Time left ${secondsLabel(remaining)}`}>
            {secondsLabel(remaining)}
          </span>
        ) : null}
      </div>
      <div className="top-status">
        <span className={`status-dot status-${status}`} aria-hidden="true" />
        <span>{connectionLabel(status)}</span>
        {demoMode ? <span className="signal-chip">DEMO</span> : null}
        <button className="text-button" type="button" onClick={onExit}>LEAVE</button>
      </div>
      {error ? <div className="top-error" role="status">{error}</div> : null}
    </header>
  )
}

interface MobileTabsProps {
  readonly active: Tab
  readonly onChange: (tab: Tab) => void
}

function MobileTabs({ active, onChange }: MobileTabsProps): React.JSX.Element {
  const tabs: readonly { id: Tab; label: string }[] = [
    { id: 'table', label: 'FLOOR' },
    { id: 'ledger', label: 'LEDGER' },
    { id: 'chronicle', label: 'CHRONICLE' },
  ]
  return (
    <nav className="mobile-tabs" aria-label="Game views">
      {tabs.map((item) => (
        <button key={item.id} className={active === item.id ? 'is-active' : ''} type="button" onClick={() => onChange(item.id)} aria-current={active === item.id ? 'page' : undefined}>
          {item.label}
        </button>
      ))}
    </nav>
  )
}

/* ------------------------------------------------------------------ */
/* The floor: phase banner + commitment board                          */
/* ------------------------------------------------------------------ */

function TableStage({ state }: { readonly state: SafeState }): React.JSX.Element {
  const seats: readonly (PublicPlayer | null)[] = [
    ...state.public.players,
    ...Array.from({ length: Math.max(0, PLAYER_TOTAL - state.public.players.length) }, () => null),
  ]
  return (
    <section className="table-stage" aria-labelledby="table-title">
      <h1 id="table-title" className="sr-only">The floor</h1>
      <CenterStage state={state} />
      <div className="board" aria-label="Nine seats">
        <div className="board-head" aria-hidden="true">
          <span className="board-head-num">SEAT</span>
          <span className="board-head-name">NAME</span>
          <span className="board-head-track"><b className="head-a">A</b><i /><b className="head-b">B</b></span>
          <span className="board-head-status">STATUS</span>
        </div>
        {seats.map((player, index) => (
          <BoardRow
            key={player?.playerId ?? `empty-${index}`}
            player={player}
            index={index}
            state={state}
          />
        ))}
      </div>
      <div className="table-legend" aria-label="Side legend">
        <span className="legend-item legend-a"><i aria-hidden="true" /> SIDE A</span>
        <span className="legend-item legend-b"><i aria-hidden="true" /> SIDE B</span>
      </div>
    </section>
  )
}

interface BoardRowProps {
  readonly player: PublicPlayer | null
  readonly index: number
  readonly state: SafeState
}

function BoardRow({ player, index, state }: BoardRowProps): React.JSX.Element {
  const seatNumber = String(index + 1).padStart(2, '0')
  if (player === null) {
    return (
      <div className="board-row is-empty">
        <span className="board-num">{seatNumber}</span>
        <span className="board-name">OPEN SEAT</span>
        <div className="board-track" aria-hidden="true"><i className="track-axis" /></div>
        <span className="board-status">·</span>
      </div>
    )
  }

  const self = player.playerId === state.self.playerId
  const phase = state.phase.kind
  const resolved = phase === 'replay' || phase === 'finished'
  const result = resolved ? resultForPlayer(latestHistory(state), player.playerId) : undefined
  const resolvedSide = result === undefined || result.effectiveSide === 'hidden' ? null : fromWireSide(result.effectiveSide)
  const hidden = result?.effectiveSide === 'hidden'
  const lean = player.forecast === undefined ? null : fromWireSide(player.forecast)
  const shownSide = resolved ? resolvedSide : lean
  const label = nameParts(player.displayName)

  const sideClass = hidden ? 'is-hidden' : shownSide === 'A' ? 'on-a' : shownSide === 'B' ? 'on-b' : ''
  const status = resolved
    ? hidden ? 'VEILED' : resolvedSide === null ? '—' : `SIDE ${resolvedSide}`
    : lean !== null ? `LEAN ${lean}` : phase === 'forecast' ? 'CHOOSING' : '·'

  return (
    <div className={`board-row ${self ? 'is-self' : ''} ${sideClass}`} data-seat={index + 1}>
      <span className="board-num">{seatNumber}</span>
      <span className="board-name">
        {label.primary}{self ? <b> · YOU</b> : null}
        {label.secondary ? <small>{label.secondary}</small> : null}
      </span>
      <div className="board-track" aria-hidden="true">
        <i className="track-axis" />
        <span className="board-marker">{hidden ? '?' : shownSide ?? '·'}</span>
      </div>
      <span className="board-status">{status}</span>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Phase banner                                                        */
/* ------------------------------------------------------------------ */

function TimeBar({ remaining, duration, urgent }: { readonly remaining: number | null; readonly duration: number | undefined; readonly urgent: boolean }): React.JSX.Element | null {
  if (remaining === null || duration === undefined || duration <= 0) {
    return null
  }
  const fraction = Math.max(0, Math.min(1, remaining / duration))
  return (
    <div className={`time-bar ${urgent ? 'is-urgent' : ''}`} aria-hidden="true">
      <i style={{ width: `${(fraction * 100).toFixed(2)}%` }} />
    </div>
  )
}

function CenterStage({ state }: { readonly state: SafeState }): React.JSX.Element {
  const phase = state.phase.kind
  const remaining = useCountdown(state.phase.deadline)
  const urgent = remaining !== null && (phase === 'switch' || remaining < 10_000)
  const step = PHASE_STEP[phase]

  return (
    <div className={`center-stage stage-${phase}`}>
      <div className="stage-content">
        {step > 0 && phase !== 'finished' ? (
          <span className="stage-step" aria-hidden="true">{['', 'I', 'II', 'III', 'IV'][step]}</span>
        ) : null}
        <StageBody state={state} />
        {remaining !== null ? (
          <span className={`stage-clock ${urgent ? 'is-urgent' : ''}`}>{secondsLabel(remaining)}</span>
        ) : null}
      </div>
      <TimeBar remaining={remaining} duration={state.phase.durationMs} urgent={urgent} />
    </div>
  )
}

function StageBody({ state }: { readonly state: SafeState }): React.JSX.Element {
  const phase = state.phase.kind
  if (phase === 'lobby') {
    const occupied = state.public.players.length
    return (
      <>
        <h2 className="stage-title">The chamber<br /><em>assembles.</em></h2>
        <p className="stage-count" data-testid="assembly-count">{String(occupied).padStart(2, '0')} / 09 SEATED</p>
      </>
    )
  }
  if (phase === 'forecast') {
    const count = countsFor(state, 'forecast')
    return (
      <>
        <h2 className="stage-title">Declare<br /><em>your lean.</em></h2>
        <p className="stage-count">{String(count.submitted).padStart(2, '0')} / {String(count.eligible).padStart(2, '0')} SEALED</p>
      </>
    )
  }
  if (phase === 'final') {
    const forecastTally = forecastTallyFor(state)
    const count = countsFor(state, 'final')
    return (
      <>
        <h2 className="stage-title">The leans<br /><em>are out.</em></h2>
        {forecastTally !== undefined ? (
          <div className="stage-tally" aria-label={`Forecast tally A ${forecastTally.A}, B ${forecastTally.B}`}>
            <span className="tally-a">{forecastTally.A}</span>
            <span className="tally-sep" aria-hidden="true">:</span>
            <span className="tally-b">{forecastTally.B}</span>
          </div>
        ) : null}
        <p className="stage-count">{String(count.submitted).padStart(2, '0')} / {String(count.eligible).padStart(2, '0')} VOTED</p>
      </>
    )
  }
  if (phase === 'switch') {
    const tallyValue = finalTallyFor(state) ?? { A: 0, B: 0 }
    const veiled = Math.max(0, state.public.players.length - tallyValue.A - tallyValue.B)
    const count = countsFor(state, 'switch')
    return (
      <>
        <h2 className="stage-title">The tally<br /><em>is out.</em></h2>
        <div className="stage-tally is-large" aria-label={`Pre-switch tally A ${tallyValue.A}, B ${tallyValue.B}${veiled > 0 ? `, ${veiled} veiled` : ''}`}>
          <span className="tally-a">{tallyValue.A}</span>
          <span className="tally-sep" aria-hidden="true">:</span>
          <span className="tally-b">{tallyValue.B}</span>
          {veiled > 0 ? <span className="tally-hidden">+{veiled} VEILED</span> : null}
        </div>
        <p className="stage-count">{String(count.submitted).padStart(2, '0')} / {String(count.eligible).padStart(2, '0')} LOCKED</p>
      </>
    )
  }
  if (phase === 'replay') {
    const history = latestHistory(state)
    const minority = history === undefined ? null : minoritySideFor(history)
    return (
      <>
        <h2 className="stage-title">The minority<br /><em>scores.</em></h2>
        {minority !== null ? <p className={`stage-verdict side-${minority.toLowerCase()}`}>SIDE {minority}</p> : null}
      </>
    )
  }
  const ranking = completeRankingFor(state)
  const champion = ranking?.[0]
  return (
    <>
      <h2 className="stage-title">The chamber<br /><em>adjourns.</em></h2>
      {champion !== undefined ? (
        <p className="stage-champion">
          <span className="champion-crown" aria-hidden="true">◆</span> {displayNameFor(state.public.players, champion.playerId)}
        </p>
      ) : null}
    </>
  )
}

/* ------------------------------------------------------------------ */
/* The dossier (private action rail)                                   */
/* ------------------------------------------------------------------ */

interface DossierProps {
  readonly state: SafeState
  readonly client: SessionClientLike
  readonly actionError: string | null
  readonly forecastSide: DisplaySide
  readonly wager: number
  readonly finalSide: DisplaySide
  readonly useHide: boolean
  readonly useSwitch: boolean
  readonly onForecastSide: (side: DisplaySide) => void
  readonly onWager: (wager: number) => void
  readonly onFinalSide: (side: DisplaySide) => void
  readonly onUseHide: (value: boolean) => void
  readonly onUseSwitch: (value: boolean) => void
  readonly onSend: (command: SessionCommand) => void
}

function Dossier(props: DossierProps): React.JSX.Element {
  const { state } = props
  return (
    <aside className="dossier" aria-label="Your private dossier">
      <div className="dossier-heading">
        <span className="dossier-kicker">PRIVATE DOSSIER</span>
        <span className="dossier-stats">
          <span className="stat"><small>SCORE</small><strong>{state.self.score}</strong></span>
          <span className="stat"><small>TOKENS</small><strong>{state.self.tokens}</strong></span>
        </span>
      </div>
      {state.phase.kind === 'lobby' ? <LobbyAction {...props} /> : null}
      {state.phase.kind === 'forecast' ? <ForecastAction {...props} /> : null}
      {state.phase.kind === 'final' ? <FinalAction {...props} /> : null}
      {state.phase.kind === 'switch' ? <SwitchAction {...props} /> : null}
      {state.phase.kind === 'replay' ? <ReplayAction state={state} client={props.client} /> : null}
      {state.phase.kind === 'finished' ? <FinishedAction state={state} client={props.client} /> : null}
      {props.actionError ? <p className="action-error" role="alert">{props.actionError}</p> : null}
      <AbilityDock state={state} />
    </aside>
  )
}

function LobbyAction({ state, onSend }: DossierProps): React.JSX.Element {
  const ready = state.public.players.length
  return (
    <div className="dossier-content">
      <h2 className="dossier-title">Open<br /><em>the floor.</em></h2>
      <p className="dossier-copy">Bots fill the empty seats. Nine sit before the first ballot opens.</p>
      <div className="readiness-line"><span>SEATED</span><strong>{String(ready).padStart(2, '0')} / 09</strong></div>
      <button className="action-button action-primary full-width" type="button" onClick={() => onSend({ name: 'lobby.start', payload: {} })} disabled={ready < 1}>
        OPEN THE FLOOR
      </button>
    </div>
  )
}

function ForecastAction({ state, forecastSide, wager, onForecastSide, onWager, onSend }: DossierProps): React.JSX.Element {
  const pending = state.self.pending.forecast !== null
  return (
    <div className="dossier-content">
      <h2 className="dossier-title">Which way<br /><em>do you lean?</em></h2>
      <p className="dossier-copy">Declare the side you lean toward. Every lean goes public at the same time. Pledge 0–3 tokens; the minority earns twice its pledge.</p>
      <div className="split-selector" role="group" aria-label="Your lean">
        <SideButton side="A" selected={forecastSide === 'A'} onClick={() => onForecastSide('A')} label="LEAN" />
        <SideButton side="B" selected={forecastSide === 'B'} onClick={() => onForecastSide('B')} label="LEAN" />
      </div>
      <WagerChips value={wager} onChange={onWager} disabled={pending} label={pending ? 'PLEDGE SEALED' : 'YOUR PLEDGE'} />
      {pending ? <p className="micro-note">SEALED · WAITING FOR THE FLOOR</p> : null}
      <button className="action-button action-primary full-width" type="button" disabled={pending} onClick={() => onSend({ name: 'forecast.submit', payload: { side: toWireSide(forecastSide), wager } })}>
        {pending ? 'LEAN SEALED' : 'DECLARE YOUR LEAN'}
      </button>
    </div>
  )
}

function FinalAction({ state, finalSide, useHide, onFinalSide, onUseHide, onSend, wager }: DossierProps): React.JSX.Element {
  const pending = state.self.pending.final !== null
  const forecast = state.self.pending.forecast
  const hideAvailable = state.self.abilities.hide.status === 'available'
  return (
    <div className="dossier-content">
      <h2 className="dossier-title">Cast your<br /><em>true side.</em></h2>
      <p className="dossier-copy">Every lean is public now. Your vote is not. Hide veils your side and pulls you out of the tally.</p>
      <div className="forecast-echo"><span>YOUR LEAN</span><strong className={forecast === null ? '' : `side-${fromWireSide(forecast.side).toLowerCase()}`}>{forecast === null ? '—' : fromWireSide(forecast.side)}</strong><span className="mono">PLEDGE {forecast?.wager ?? wager}</span></div>
      <div className="split-selector" role="group" aria-label="Final side">
        <SideButton side="A" selected={finalSide === 'A'} onClick={() => onFinalSide('A')} label="COMMIT" />
        <SideButton side="B" selected={finalSide === 'B'} onClick={() => onFinalSide('B')} label="COMMIT" />
      </div>
      <button className={`ability-toggle ${useHide ? 'is-armed' : ''}`} type="button" disabled={!hideAvailable && !useHide} aria-pressed={useHide} onClick={() => onUseHide(!useHide)}>
        <span><i className="ability-glyph glyph-hide" aria-hidden="true" /> HIDE · LEAVE THE TALLY</span>
        <strong>{useHide ? 'ARMED' : hideAvailable ? 'HELD' : 'SPENT'}</strong>
      </button>
      <button className="action-button action-primary full-width" type="button" disabled={pending} onClick={() => onSend({ name: 'final.submit', payload: { side: toWireSide(finalSide), useHide } })}>
        {pending ? 'VOTE SEALED' : 'SEAL FINAL VOTE'}
      </button>
    </div>
  )
}

function SwitchAction({ state, useSwitch, onUseSwitch, onSend }: DossierProps): React.JSX.Element {
  const tallyValue = finalTallyFor(state) ?? { A: 0, B: 0 }
  const veiled = Math.max(0, state.public.players.length - tallyValue.A - tallyValue.B)
  const pending = state.self.pending.switch !== null
  const available = state.self.abilities.switch.status === 'available'
  return (
    <div className="dossier-content switch-action">
      <h2 className="dossier-title">Hold,<br /><em>or turn?</em></h2>
      <p className="dossier-copy">The tally counts sides, not names. Veiled seats are not in it. Everyone can turn. Choose fast.</p>
      <div className="tally-block" aria-label={`Pre-switch tally A ${tallyValue.A}, B ${tallyValue.B}${veiled > 0 ? `, ${veiled} veiled` : ''}`}>
        <div className="tally-side tally-a"><span>A</span><strong>{tallyValue.A}</strong></div>
        <div className="tally-divider" aria-hidden="true">:</div>
        <div className="tally-side tally-b"><span>B</span><strong>{tallyValue.B}</strong></div>
      </div>
      {veiled > 0 ? <p className="micro-note">+{veiled} VEILED · NOT IN THE TALLY</p> : null}
      <div className="hold-switch" role="group" aria-label="Switch decision">
        <button type="button" className={!useSwitch ? 'is-selected' : ''} onClick={() => onUseSwitch(false)} disabled={pending}>HOLD <small>STAY PUT</small></button>
        <button type="button" className={useSwitch ? 'is-selected is-switch' : ''} onClick={() => onUseSwitch(true)} disabled={pending || !available}>SWITCH <small>ONCE PER MATCH</small></button>
      </div>
      <button className="action-button action-urgent full-width" type="button" disabled={pending} onClick={() => onSend({ name: 'switch.submit', payload: { useSwitch } })}>
        {pending ? 'DECISION SEALED' : 'SEAL DECISION'}
      </button>
    </div>
  )
}

function ReplayAction({ state, client }: { readonly state: SafeState; readonly client: SessionClientLike }): React.JSX.Element {
  const history = latestHistory(state)
  const ownResult = resultForPlayer(history, state.self.playerId)
  const demo = client instanceof DemoClient
  return (
    <div className="dossier-content">
      <h2 className="dossier-title">The verdict<br /><em>is read.</em></h2>
      <div className="score-transfer">
        <span>YOUR TRANSFER</span>
        <strong className={ownResult?.scoreGain && ownResult.scoreGain > 0 ? 'is-gain' : ''}>{ownResult?.scoreGain ? `+${ownResult.scoreGain}` : '+0'} <small>SCORE</small></strong>
      </div>
      {demo ? (
        <button className="action-button action-primary full-width" type="button" onClick={() => (client as DemoClient).advanceReplay()}>
          {state.public.resolvedHistory.length >= TOTAL_ROUNDS ? 'OPEN FINAL RANKING' : 'NEXT ROUND'}
        </button>
      ) : <div className="waiting-band">WAITING FOR THE NEXT ROUND <span className="loading-tick" aria-hidden="true" /></div>}
    </div>
  )
}

function FinishedAction({ state, client }: { readonly state: SafeState; readonly client: SessionClientLike }): React.JSX.Element {
  const completed = completedRoundsFor(state)
  return (
    <div className="dossier-content finished-action">
      <div
        className="finished-round-counter"
        data-testid="finished-round-counter"
        aria-label={`ROUND ${paddedRoundCounter(completed)} / ${paddedRoundCounter(TOTAL_ROUNDS)}`}
      >
        {paddedRoundCounter(completed)} <span>/ {paddedRoundCounter(TOTAL_ROUNDS)}</span>
      </div>
      <h2 className="dossier-title">Session<br /><em>adjourned.</em></h2>
      <p className="dossier-copy">The full chronicle is open. Every veil is lifted. Rank is by score, then tokens.</p>
      <div className="finished-stamp">MATCH<br />SEALED</div>
      {client instanceof DemoClient ? <button className="action-button action-secondary full-width" type="button" onClick={client.reset.bind(client)}>REPLAY DEMO</button> : null}
    </div>
  )
}

interface SideButtonProps {
  readonly side: DisplaySide
  readonly selected: boolean
  readonly label: string
  readonly onClick: () => void
}

function SideButton({ side, selected, label, onClick }: SideButtonProps): React.JSX.Element {
  return (
    <button type="button" className={`side-button side-${side.toLowerCase()} ${selected ? 'is-selected' : ''}`} aria-pressed={selected} onClick={onClick}>
      <strong>{side}</strong><span>{label}</span>
    </button>
  )
}

function WagerChips({ value, onChange, disabled, label }: { readonly value: number; readonly onChange: (value: number) => void; readonly disabled?: boolean; readonly label: string }): React.JSX.Element {
  return (
    <fieldset className="wager-chips" disabled={disabled}>
      <legend>{label}</legend>
      <div className="chip-row">
        {[0, 1, 2, 3].map((tick) => (
          <button key={tick} type="button" className={`chip ${value === tick ? 'is-selected' : ''}`} aria-label={`Pledge ${tick}`} aria-pressed={value === tick} onClick={() => onChange(tick)}>
            {tick}
          </button>
        ))}
      </div>
      <div className="wager-meta"><span>HOLD BACK</span><span>FULL WEIGHT</span></div>
    </fieldset>
  )
}

function AbilityDock({ state }: { readonly state: SafeState }): React.JSX.Element {
  return (
    <div className="ability-dock" aria-label="Ability status">
      <div className="ability-heading"><span>ONE-USE POWERS</span></div>
      <div className="ability-row"><span><i className="ability-glyph glyph-hide" aria-hidden="true" /> HIDE</span><strong>{statusForAbility(state.self.abilities.hide.status, state.self.pending.final?.useHide === true)}</strong></div>
      <div className="ability-row"><span><i className="ability-glyph glyph-switch" aria-hidden="true" /> SWITCH</span><strong>{statusForAbility(state.self.abilities.switch.status, state.self.pending.switch?.useSwitch === true)}</strong></div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Verdict overlay                                                     */
/* ------------------------------------------------------------------ */

interface VerdictOverlayProps {
  readonly state: SafeState
  readonly history: ResolvedRoundHistory
  readonly onContinue: () => void
}

function VerdictOverlay({ state, history, onContinue }: VerdictOverlayProps): React.JSX.Element {
  const minority = minoritySideFor(history)
  const tallyValue = resolvedTallyFor(history)
  const ownResult = resultForPlayer(history, state.self.playerId)
  const continueRef = useRef(onContinue)
  continueRef.current = onContinue

  useEffect(() => {
    const timer = setTimeout(() => continueRef.current(), VERDICT_AUTO_MS)
    return () => clearTimeout(timer)
  }, [history.round])

  return (
    <div className="verdict-overlay" role="dialog" aria-modal="true" aria-labelledby="verdict-title">
      <div className="verdict-card">
        <p className="verdict-kicker">ROUND {String(history.round).padStart(2, '0')} · VERDICT</p>
        <h2 id="verdict-title" className={`verdict-title side-${minority.toLowerCase()}`}>
          The minority is <em>side {minority}.</em>
        </h2>
        <div className="verdict-tally" aria-label={`Resolved tally A ${tallyValue.a}, B ${tallyValue.b}${tallyValue.hidden > 0 ? `, ${tallyValue.hidden} veiled` : ''}`}>
          <span className="tally-a">{tallyValue.a} <small>A</small></span>
          <span className="tally-sep" aria-hidden="true">:</span>
          <span className="tally-b">{tallyValue.b} <small>B</small></span>
          {tallyValue.hidden > 0 ? <span className="tally-hidden">+{tallyValue.hidden} VEILED</span> : null}
        </div>
        <div className="verdict-seats">
          {history.results.map((result) => {
            const side = result.effectiveSide === 'hidden' ? null : fromWireSide(result.effectiveSide)
            const self = result.playerId === state.self.playerId
            return (
              <div key={result.playerId} className={`verdict-seat ${self ? 'is-self' : ''} ${side === 'A' ? 'on-a' : side === 'B' ? 'on-b' : 'is-hidden'}`}>
                <span className="verdict-seat-name">{nameParts(displayNameFor(state.public.players, result.playerId)).primary}</span>
                <span className="verdict-seat-side">{side ?? 'VEILED'}</span>
                <span className="verdict-seat-gain">{result.scoreGain > 0 ? `+${result.scoreGain}` : '·'}</span>
                <span className="verdict-seat-flags">
                  {result.abilities.switch.used ? <i title="Switched">⇄</i> : null}
                  {result.abilities.hide.used ? <i title="Hid">◒</i> : null}
                </span>
              </div>
            )
          })}
        </div>
        {ownResult !== undefined ? (
          <div className="verdict-own">
            <span>YOU PLEDGED {ownResult.forecast.wager}</span>
            <strong className={ownResult.scoreGain > 0 ? 'is-gain' : ''}>{ownResult.scoreGain > 0 ? `+${ownResult.scoreGain} SCORE` : 'NO SCORE'}</strong>
            <span>{ownResult.tokens} TOKENS LEFT</span>
          </div>
        ) : null}
        <button className="action-button action-primary full-width" type="button" onClick={onContinue}>
          CONTINUE
        </button>
        <div className="verdict-progress" aria-hidden="true"><i key={history.round} /></div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Ledgers                                                             */
/* ------------------------------------------------------------------ */

function BottomLedgers({ state, activeTab }: { readonly state: SafeState; readonly activeTab: Tab }): React.JSX.Element {
  return (
    <section className={`bottom-ledgers ledger-${activeTab}`} aria-label="Standings and public history">
      <StandingsLedger state={state} />
      <ChronicleLedger state={state} />
    </section>
  )
}

function standingsFor(state: SafeState): readonly Standing[] | null {
  return completeRankingFor(state)
}

function StandingsLedger({ state }: { readonly state: SafeState }): React.JSX.Element {
  const standings = standingsFor(state)
  return (
    <div className="standings-ledger">
      <div className="ledger-title"><span>THE LEDGER</span><strong>{state.phase.kind === 'finished' ? 'FINAL RANKING' : 'LIVE STANDINGS'}</strong></div>
      {standings === null ? (
        <div className="ranking-status" role="status">
          {state.phase.kind === 'finished' ? 'CALCULATING FINAL RANKING…' : 'CALCULATING STANDINGS…'}
        </div>
      ) : (
        <div className="standings-scroll">
          {standings.map((standing) => (
            <div
              key={standing.playerId}
              className={`standing-line ${standing.playerId === state.self.playerId ? 'is-self' : ''} ${standing.rank === 1 ? 'is-first' : ''}`}
              data-testid="standing-row"
              data-player-id={standing.playerId}
              data-rank={String(standing.rank)}
            >
              <span className="standing-rank">{String(standing.rank).padStart(2, '0')}</span>
              <span className="standing-name">{displayNameFor(state.public.players, standing.playerId)}</span>
              <span className="standing-metrics"><span className="standing-score">{standing.score}</span><span className="standing-tokens">{standing.tokens}t</span></span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function ChronicleLedger({ state }: { readonly state: SafeState }): React.JSX.Element {
  const history = state.public.resolvedHistory
  const ranking = standingsFor(state)
  const players = ranking === null
    ? state.public.players
    : ranking
      .map((standing) => state.public.players.find((player) => player.playerId === standing.playerId))
      .filter((player): player is PublicPlayer => player !== undefined)
  const rounds = Array.from({ length: TOTAL_ROUNDS }, (_, index) => index + 1)
  return (
    <div className="chronicle-ledger">
      <div className="ledger-title"><span>THE CHRONICLE</span><strong>{history.length ? `${String(history.length).padStart(2, '0')} ROUNDS ON RECORD` : 'NO ROUNDS ON RECORD'}</strong></div>
      <div className="chronicle-table-wrap">
        <table className="chronicle-table">
          <thead>
            <tr>
              <th>RANK</th>
              <th>SEAT</th>
              {rounds.map((round) => <th key={round}>R{String(round).padStart(2, '0')}</th>)}
            </tr>
          </thead>
          <tbody>
            {players.map((player, index) => {
              const standing = ranking?.find((entry) => entry.playerId === player.playerId)
              return (
                <tr
                  key={player.playerId}
                  className={player.playerId === state.self.playerId ? 'is-self' : ''}
                  data-testid="replay-row"
                  data-player-id={player.playerId}
                  data-rank={String(standing?.rank ?? index + 1)}
                >
                  <td className="chronicle-rank">{String(standing?.rank ?? index + 1).padStart(2, '0')}</td>
                  <td className="chronicle-player">{displayNameFor(state.public.players, player.playerId)}</td>
                  {rounds.map((roundNumber) => {
                    const round = history.find((candidate) => candidate.round === roundNumber)
                    const result = round?.results.find((candidate) => candidate.playerId === player.playerId)
                    const side = result === undefined
                      ? '—'
                      : result.effectiveSide === 'hidden'
                        ? 'VEIL'
                        : fromWireSide(result.effectiveSide)
                    const score = result === undefined ? '' : result.scoreGain > 0 ? ` +${result.scoreGain}` : ' 0'
                    const detail = result === undefined
                      ? `Round ${roundNumber} not resolved`
                      : `Round ${roundNumber}: lean ${fromWireSide(result.forecast.side)}, ${side}, pledge ${result.forecast.wager}, score${score}, ${result.tokens} tokens`
                    return (
                      <td key={`${player.playerId}-${roundNumber}`} className={side === 'A' ? 'cell-a' : side === 'B' ? 'cell-b' : side === 'VEIL' ? 'cell-hidden' : result?.scoreGain ? 'cell-gold' : ''} title={detail}>
                        {side}{score}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
            {players.length === 0 ? (
              <tr className="empty-row"><td colSpan={2 + TOTAL_ROUNDS}>The chronicle opens after the first verdict.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export default App
