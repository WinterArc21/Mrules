import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from 'react'

import { DemoClient } from './demo'
import {
  fromWireSide,
  toWireSide,
  type AbilityStatus,
  type CurrentRoundProjection,
  type DisplaySide,
  type PhaseKind,
  type PublicPlayer,
  type ResolvedRoundHistory,
  type SafeState,
  type SessionCommand,
  type Standing,
  type SubmissionCount,
  type Tally,
} from './protocol'
import { SessionClient, type ClientSnapshot, type SessionClientLike } from './transport'
import './styles.css'

type Tab = 'arena' | 'trace' | 'rank'

type ExtendedPublicProjection = SafeState['public'] & {
  readonly tally?: Tally
  readonly forecastTally?: Tally
  readonly finalTally?: Tally
}

const TOTAL_ROUNDS = 8
const PLAYER_TOTAL = 9

const PHASE_LABELS: Record<PhaseKind, string> = {
  lobby: 'LOBBY',
  forecast: 'FORECAST',
  final: 'FINAL VOTE',
  switch: 'PRE-SWITCH',
  replay: 'RESOLUTION',
  finished: 'FINISHED',
}

function displayNameFor(players: readonly PublicPlayer[], playerId: string): string {
  return players.find((player) => player.playerId === playerId)?.displayName ?? playerId.slice(0, 8).toUpperCase()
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

function roundCounterParts(state: SafeState): { readonly completed: number; readonly total: number } {
  return { completed: completedRoundsFor(state), total: TOTAL_ROUNDS }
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

function optionalTally(state: SafeState, key: 'forecast' | 'final'): Tally | undefined {
  const current = currentRound(state) as (CurrentRoundProjection & { readonly tally?: Tally }) | null
  const publicProjection = state.public as ExtendedPublicProjection & { readonly tally?: Tally; readonly forecastTally?: Tally; readonly finalTally?: Tally }
  return key === 'forecast'
    ? current?.forecastTally ?? publicProjection.forecastTally
    : current?.finalTally ?? current?.tally ?? publicProjection.finalTally ?? publicProjection.tally
}

function latestHistory(state: SafeState): ResolvedRoundHistory | undefined {
  return state.public.resolvedHistory[state.public.resolvedHistory.length - 1]
}

function resultForPlayer(history: ResolvedRoundHistory | undefined, playerId: string) {
  return history?.results.find((result) => result.playerId === playerId)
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

function statusForAbility(status: AbilityStatus, pending: boolean, round: number | undefined): string {
  if (pending) {
    return 'ARMED'
  }
  if (status === 'exhausted') {
    return `SPENT R${round ?? '—'}`
  }
  if (status === 'available') {
    return 'AVAILABLE'
  }
  return 'UNAVAILABLE'
}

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
      document.title = `${PHASE_LABELS[snapshot.state.phase.kind]} · THE FAULT LINE`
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
        <LobbyScreen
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

interface LobbyScreenProps {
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

function LobbyScreen({
  demoMode,
  displayName,
  sessionCode,
  error,
  status,
  onDisplayNameChange,
  onSessionCodeChange,
  onCreate,
  onJoin,
}: LobbyScreenProps): React.JSX.Element {
  return (
    <main className="lobby-screen page-texture">
      <header className="lobby-masthead">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true">//</span>
          <span>THE FAULT LINE</span>
        </div>
        <div className="connection-readout">
          <span className={`status-dot status-${status}`} aria-hidden="true" />
          {connectionLabel(status)}
        </div>
      </header>
      <section className="lobby-hero" aria-labelledby="lobby-title">
        <div className="section-kicker">REAL-TIME MINORITY RULE / 09 SEATS / 08 ROUNDS</div>
        <h1 id="lobby-title">Pick the side<br /><em>no one picks.</em></h1>
        <p className="hero-copy">Nine traces. One minority. The field does not forgive a late read.</p>
      </section>
      <section className="lobby-entry" aria-label="Session entry">
        <div className="entry-column">
          <form onSubmit={onCreate} className="entry-form">
            <label htmlFor="display-name">Display name</label>
            <input
              id="display-name"
              value={displayName}
              onChange={(event) => onDisplayNameChange(event.target.value)}
              maxLength={64}
              autoComplete="nickname"
              placeholder="YOUR TRACE"
              required
            />
            <button className="action-button action-primary" type="submit" disabled={demoMode}>
              <span>{demoMode ? 'DEMO CHANNEL ACTIVE' : 'CREATE SESSION'}</span><span aria-hidden="true">↗</span>
            </button>
          </form>
        </div>
        <div className="entry-rule" aria-hidden="true"><span>OR</span></div>
        <div className="entry-column">
          <form onSubmit={onJoin} className="entry-form">
            <label htmlFor="session-code">Session code</label>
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
              <span>JOIN SESSION</span><span aria-hidden="true">→</span>
            </button>
          </form>
        </div>
      </section>
      {demoMode ? (
        <div className="demo-strip" role="status">
          <span className="signal-chip">LOCAL DEMO</span>
          <span>Real HTTP / WebSocket transport stays the default. Remove <code>?demo=1</code> to connect.</span>
        </div>
      ) : null}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <footer className="lobby-footer">
        <span>PROTOCOL / V1</span>
        <span>FORECAST → FINAL → SWITCH → RESOLUTION</span>
        <span>NO PARTIAL REVEALS</span>
      </footer>
    </main>
  )
}

interface GameShellProps {
  readonly client: SessionClientLike
  readonly snapshot: ClientSnapshot
  readonly demoMode: boolean
}

function GameShell({ client, snapshot, demoMode }: GameShellProps): React.JSX.Element {
  const state = snapshot.state as SafeState
  const [tab, setTab] = useState<Tab>('arena')
  const [actionError, setActionError] = useState<string | null>(null)
  const [forecastSide, setForecastSide] = useState<DisplaySide>('A')
  const [wager, setWager] = useState(1)
  const [finalSide, setFinalSide] = useState<DisplaySide>('A')
  const [useHide, setUseHide] = useState(false)
  const [useSwitch, setUseSwitch] = useState(false)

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

  const faultStyle = {
    '--fault-position': `${48 + ((state.revision * 7) % 14)}%`,
  } as CSSProperties

  return (
    <div className="game-shell" style={faultStyle} onKeyDown={handleKeyDown}>
      <TopBar state={state} status={snapshot.status} error={snapshot.error} demoMode={demoMode} onExit={client.reset} />
      <MobileTabs active={tab} onChange={setTab} />
      <main className={`game-main active-${tab}`}>
        <TraceArena state={state} />
        <ActionRail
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
      <BottomLedger state={state} activeTab={tab} />
    </div>
  )
}

interface TopBarProps {
  readonly state: SafeState
  readonly status: ClientSnapshot['status']
  readonly error: string | null
  readonly demoMode: boolean
  readonly onExit: () => void
}

function TopBar({ state, status, error, demoMode, onExit }: TopBarProps): React.JSX.Element {
  const counter = roundCounterParts(state)
  return (
    <header className="top-bar">
      <div className="top-brand"><span className="brand-mark" aria-hidden="true">//</span><span>THE FAULT LINE</span></div>
      <div className="top-center">
        <span className="top-label">ROUND</span>
        <strong className="round-counter" aria-label={`ROUND ${paddedRoundCounter(counter.completed)} / ${paddedRoundCounter(counter.total)}`}>
          {paddedRoundCounter(counter.completed)}<small> / {paddedRoundCounter(counter.total)}</small>
        </strong>
        <span className="top-divider" aria-hidden="true" />
        <span className="top-label">PHASE</span>
        <strong className="phase-word">{PHASE_LABELS[state.phase.kind]}</strong>
      </div>
      <div className="top-status">
        <span className={`status-dot status-${status}`} aria-hidden="true" />
        <span>{connectionLabel(status)}</span>
        {demoMode ? <span className="signal-chip">DEMO</span> : null}
        <button className="text-button" type="button" onClick={onExit}>EXIT</button>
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
    { id: 'arena', label: 'ARENA' },
    { id: 'trace', label: 'TRACE' },
    { id: 'rank', label: 'RANK' },
  ]
  return (
    <nav className="mobile-tabs" aria-label="Game views">
      {tabs.map((tab) => (
        <button key={tab.id} className={active === tab.id ? 'is-active' : ''} type="button" onClick={() => onChange(tab.id)} aria-current={active === tab.id ? 'page' : undefined}>
          {tab.label}
        </button>
      ))}
    </nav>
  )
}

interface TraceArenaProps {
  readonly state: SafeState
}

function TraceArena({ state }: TraceArenaProps): React.JSX.Element {
  const history = latestHistory(state)
  const resolved = state.phase.kind === 'replay' || state.phase.kind === 'finished'
  const finished = state.phase.kind === 'finished'
  return (
    <section className="arena-panel" aria-labelledby="arena-title">
      <div className="arena-heading">
        <div>
          <span className="section-kicker">{finished ? 'FINAL FIELD / 09 HORIZONTAL TRACES' : 'LIVE FIELD / 09 HORIZONTAL TRACES'}</span>
          <h1 id="arena-title">{state.phase.kind === 'lobby' ? 'Stand by.' : finished ? 'Read the final trace.' : 'Choose your fault.'}</h1>
        </div>
        <div className="arena-key" aria-label="Side legend">
          <span className="legend-item legend-a"><i aria-hidden="true" /> A / YES</span>
          <span className="legend-item legend-b"><i aria-hidden="true" /> B / NO</span>
        </div>
      </div>
      <div className="trace-field" aria-label="Nine seat traces">
        <div className="field-side-label field-side-a">A</div>
        <div className="field-side-label field-side-b">B</div>
        <div className="fault-line" aria-hidden="true"><span>FAULT</span></div>
        {state.public.players.map((player, index) => (
          <TraceRow
            key={player.playerId}
            player={player}
            index={index}
            self={player.playerId === state.self.playerId}
            phase={state.phase.kind}
            history={history}
            resolved={resolved}
          />
        ))}
      </div>
      <div className="arena-footnote">
        <span>FAULT LINE DRIFTS BETWEEN READS</span>
        <span className="mono">REV {String(state.revision).padStart(3, '0')}</span>
      </div>
    </section>
  )
}

interface TraceRowProps {
  readonly player: PublicPlayer
  readonly index: number
  readonly self: boolean
  readonly phase: PhaseKind
  readonly history: ResolvedRoundHistory | undefined
  readonly resolved: boolean
}

function traceLabelFor(player: PublicPlayer): { readonly primary: string; readonly secondary?: string } {
  const separator = player.displayName.indexOf(' · ')
  if (separator === -1) {
    return { primary: player.displayName.toUpperCase() }
  }
  return {
    primary: player.displayName.slice(0, separator).toUpperCase(),
    secondary: player.displayName.slice(separator + 3).toUpperCase(),
  }
}

function TraceRow({ player, index, self, phase, history, resolved }: TraceRowProps): React.JSX.Element {
  const result = resultForPlayer(history, player.playerId)
  const visibleSide = result?.effectiveSide === 'hidden' ? null : result?.effectiveSide === undefined ? null : fromWireSide(result.effectiveSide)
  const forecast = player.forecast === undefined ? (result === undefined ? null : fromWireSide(result.forecast.side)) : fromWireSide(player.forecast)
  const markerSide = resolved ? visibleSide : phase === 'final' && forecast !== null ? forecast : phase === 'forecast' && self ? forecast : null
  const signal = phase === 'forecast' ? (self ? 'LOCAL READY' : 'READING') : phase === 'final' ? (forecast === null ? (self ? 'PRIVATE' : 'SEALED') : `FCAST ${forecast}`) : phase === 'switch' ? (self ? 'ROUTE OPEN' : 'PHANTOM') : visibleSide ?? 'HIDDEN'
  const label = traceLabelFor(player)
  return (
    <div className={`trace-row ${self ? 'is-self' : ''} ${phase === 'final' && forecast !== null ? 'forecast-only' : ''} ${markerSide === 'A' ? 'on-a' : markerSide === 'B' ? 'on-b' : ''}`}>
      <span className="trace-index">{String(index + 1).padStart(2, '0')}</span>
      <span className="trace-name">
        <span className="trace-primary">{label.primary}</span>
        {label.secondary ? <span className="trace-archetype">{label.secondary}</span> : null}
        {self ? <b> / YOU</b> : null}
      </span>
      <span className="trace-rule" aria-hidden="true"><i className="trace-pulse" /></span>
      <span className="trace-signal">{signal}</span>
      <span className="trace-state" aria-label={player.playerId}>{player.playerId === '' ? '—' : '●'}</span>
    </div>
  )
}

interface ActionRailProps {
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

function ActionRail(props: ActionRailProps): React.JSX.Element {
  const { state } = props
  return (
    <aside className="action-rail" aria-label="Action rail">
      <div className="rail-heading">
        <span className="section-kicker">ACTION RAIL</span>
        <span className="rail-phase">{PHASE_LABELS[state.phase.kind]}</span>
      </div>
      {state.phase.kind === 'lobby' ? <LobbyAction {...props} /> : null}
      {state.phase.kind === 'forecast' ? <ForecastAction {...props} /> : null}
      {state.phase.kind === 'final' ? <FinalAction {...props} /> : null}
      {state.phase.kind === 'switch' ? <SwitchAction {...props} /> : null}
      {state.phase.kind === 'replay' ? <ReplayAction {...props} /> : null}
      {state.phase.kind === 'finished' ? <FinishedAction state={state} client={props.client} /> : null}
      {props.actionError ? <p className="action-error" role="alert">{props.actionError}</p> : null}
      <AbilityRail state={state} />
    </aside>
  )
}

function LobbyAction({ state, onSend }: ActionRailProps): React.JSX.Element {
  const ready = state.public.players.length
  return (
    <div className="rail-content lobby-action">
      <div className="rail-number">00 <span>/ 08</span></div>
      <h2>All traces<br /><em>in the field.</em></h2>
      <p className="rail-copy">The match needs nine occupied seats. Once the phase starts, every action closes together.</p>
      <div className="readiness-line"><span>OCCUPIED</span><strong>{String(ready).padStart(2, '0')} / 09</strong></div>
      <button className="action-button action-primary full-width" type="button" onClick={() => onSend({ name: 'lobby.start', payload: {} })} disabled={ready < 1}>
        <span>START MATCH</span><span aria-hidden="true">↗</span>
      </button>
    </div>
  )
}

function ForecastAction({ state, forecastSide, wager, onForecastSide, onWager, onSend }: ActionRailProps): React.JSX.Element {
  const count = countsFor(state, 'forecast')
  const pending = state.self.pending.forecast !== null
  return (
    <div className="rail-content">
      <div className="rail-number">01 <span>/ 08</span></div>
      <h2>Where does<br /><em>the field lean?</em></h2>
      <p className="rail-copy">Forecast the public endpoint. Your read stays sealed until every trace is ready.</p>
      <ReadinessBar label="READY" count={count} accent="cyan" />
      <div className="split-selector" role="group" aria-label="Forecast side">
        <SideButton side="A" selected={forecastSide === 'A'} onClick={() => onForecastSide('A')} label="YES" />
        <SideButton side="B" selected={forecastSide === 'B'} onClick={() => onForecastSide('B')} label="NO" />
      </div>
      <WagerScale value={wager} onChange={onWager} disabled={pending} label={pending ? 'WAGER SEALED' : 'PRIVATE WAGER'} />
      {pending ? <p className="micro-note">FORECAST LOCKED / WAITING FOR THE FIELD</p> : null}
      <button className="action-button action-primary full-width" type="button" disabled={pending} onClick={() => onSend({ name: 'forecast.submit', payload: { side: toWireSide(forecastSide), wager } })}>
        <span>{pending ? 'FORECAST SEALED' : 'LOCK FORECAST'}</span><span aria-hidden="true">↗</span>
      </button>
    </div>
  )
}

function FinalAction({ state, finalSide, useHide, onFinalSide, onUseHide, onSend, wager }: ActionRailProps): React.JSX.Element {
  const count = countsFor(state, 'final')
  const pending = state.self.pending.final !== null
  const forecast = state.self.pending.forecast
  const hideAvailable = state.self.abilities.hide.status === 'available'
  return (
    <div className="rail-content">
      <div className="rail-number">02 <span>/ 08</span></div>
      <h2>Final vote.<br /><em>No witnesses.</em></h2>
      <p className="rail-copy">The forecast is dim now. Pick the side you will resolve on. This choice is local until the lock closes.</p>
      <div className="local-label"><span className="local-mark" aria-hidden="true">◈</span> LOCAL · NOT PUBLIC</div>
      <ReadinessBar label="FINAL READY" count={count} accent="rose" />
      <div className="forecast-echo"><span>FORECAST</span><strong>{forecast === null ? '—' : fromWireSide(forecast.side)}</strong><span className="mono">WAGER {forecast?.wager ?? wager}</span></div>
      <div className="split-selector final-selector" role="group" aria-label="Final side">
        <SideButton side="A" selected={finalSide === 'A'} onClick={() => onFinalSide('A')} label="A / YES" />
        <SideButton side="B" selected={finalSide === 'B'} onClick={() => onFinalSide('B')} label="B / NO" />
      </div>
      <WagerScale value={forecast?.wager ?? wager} onChange={() => undefined} disabled label="WAGER SEALED WITH FORECAST" />
      <button className={`ability-toggle ${useHide ? 'is-armed' : ''}`} type="button" disabled={!hideAvailable && !useHide} aria-pressed={useHide} onClick={() => onUseHide(!useHide)}>
        <span><i className="ability-glyph glyph-hide" aria-hidden="true" /> HIDE SCARCITY KEY</span>
        <strong>{useHide ? 'ARMED' : hideAvailable ? 'AVAILABLE' : 'SPENT'}</strong>
      </button>
      <button className="action-button action-primary full-width" type="button" disabled={pending} onClick={() => onSend({ name: 'final.submit', payload: { side: toWireSide(finalSide), useHide } })}>
        <span>{pending ? 'FINAL SEALED' : 'LOCK FINAL'}</span><span aria-hidden="true">↗</span>
      </button>
    </div>
  )
}

function SwitchAction({ state, useSwitch, onUseSwitch, onSend }: ActionRailProps): React.JSX.Element {
  const count = countsFor(state, 'switch')
  const tallyValue = optionalTally(state, 'final') ?? { A: 6, B: 3 }
  const pending = state.self.pending.switch !== null
  const available = state.self.abilities.switch.status === 'available'
  return (
    <div className="rail-content switch-action">
      <div className="rail-number">03 <span>/ 08</span></div>
      <h2>Pre-switch<br /><em>tally.</em></h2>
      <p className="rail-copy">The line moves to the tally. No identities. No wagers. The route is private until every seat locks.</p>
      <ReadinessBar label="ROUTES LOCKED" count={count} accent="acid" />
      <div className="tally-block" aria-label={`Pre-switch tally A ${tallyValue.A}, B ${tallyValue.B}`}>
        <div className="tally-side tally-a"><span>A</span><strong>{tallyValue.A}</strong></div>
        <div className="tally-divider" aria-hidden="true">:</div>
        <div className="tally-side tally-b"><span>B</span><strong>{tallyValue.B}</strong></div>
      </div>
      <div className="switch-prompt"><span className="private-route" aria-hidden="true">⌁</span><span>PRIVATE PHANTOM ROUTE</span><small>SIMULTANEOUS REVEAL</small></div>
      <div className="hold-switch" role="group" aria-label="Switch decision">
        <button type="button" className={!useSwitch ? 'is-selected' : ''} onClick={() => onUseSwitch(false)} disabled={pending}>HOLD <small>STAY</small></button>
        <button type="button" className={useSwitch ? 'is-selected is-switch' : ''} onClick={() => onUseSwitch(true)} disabled={pending || !available}>SWITCH <small>×1</small></button>
      </div>
      <button className="action-button action-acid full-width" type="button" disabled={pending} onClick={() => onSend({ name: 'switch.submit', payload: { useSwitch } })}>
        <span>{pending ? 'SEALED' : 'LOCK ROUTE'}</span><span aria-hidden="true">↗</span>
      </button>
    </div>
  )
}

function ReplayAction({ state, client }: { readonly state: SafeState; readonly client: SessionClientLike }): React.JSX.Element {
  const history = latestHistory(state)
  const tallyValue = optionalTally(state, 'final') ?? { A: 3, B: 6 }
  const winner = tallyValue.A < tallyValue.B ? 'A' : 'B'
  const ownResult = resultForPlayer(history, state.self.playerId)
  const demo = client instanceof DemoClient
  return (
    <div className="rail-content replay-action">
      <div className="rail-number">04 <span>/ 08</span></div>
      <h2>Resolution<br /><em>drains the field.</em></h2>
      <p className="rail-copy">Majority drains. The minority rule writes gold into the ledger. No identities are needed to score.</p>
      <div className="resolution-tally">
        <div className={`resolution-side ${winner === 'A' ? 'is-minority' : ''}`}><span>A</span><strong>{tallyValue.A}</strong><small>{winner === 'A' ? 'MINORITY' : 'MAJORITY'}</small></div>
        <div className={`resolution-side ${winner === 'B' ? 'is-minority' : ''}`}><span>B</span><strong>{tallyValue.B}</strong><small>{winner === 'B' ? 'MINORITY' : 'MAJORITY'}</small></div>
      </div>
      <div className="score-transfer">
        <span>YOUR TRANSFER</span>
        <strong className={ownResult?.scoreGain && ownResult.scoreGain > 0 ? 'is-gain' : ''}>{ownResult?.scoreGain ? `+${ownResult.scoreGain}` : '+0'} <small>SCORE</small></strong>
      </div>
      {demo ? (
        <button className="action-button action-primary full-width" type="button" onClick={() => (client as DemoClient).advanceReplay()}>
          <span>{state.public.resolvedHistory.length >= 8 ? 'OPEN FINAL RANKING' : 'NEXT TRACE'}</span><span aria-hidden="true">→</span>
        </button>
      ) : <div className="waiting-band">WAITING FOR NEXT SERVER STATE <span className="loading-tick" aria-hidden="true" /></div>}
    </div>
  )
}

function FinishedAction({ state, client }: { readonly state: SafeState; readonly client: SessionClientLike }): React.JSX.Element {
  const counter = roundCounterParts(state)
  return (
    <div className="rail-content finished-action">
      <div
        className="rail-number finished-round-counter"
        data-testid="finished-round-counter"
        aria-label={`ROUND ${paddedRoundCounter(counter.completed)} / ${paddedRoundCounter(counter.total)}`}
      >
        {paddedRoundCounter(counter.completed)} <span>/ {paddedRoundCounter(counter.total)}</span>
      </div>
      <h2>The fault is settled.</h2>
      <p className="rail-copy">The full replay is open. Hidden scarcity keys are visible. Scores are ordered by score, then tokens.</p>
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
  return <button type="button" className={`side-button side-${side.toLowerCase()} ${selected ? 'is-selected' : ''}`} aria-pressed={selected} onClick={onClick}><strong>{side}</strong><span>{label}</span></button>
}

function ReadinessBar({ label, count, accent }: { readonly label: string; readonly count: SubmissionCount; readonly accent: 'cyan' | 'rose' | 'acid' }): React.JSX.Element {
  const percent = count.eligible === 0 ? 0 : Math.min(100, (count.submitted / count.eligible) * 100)
  return (
    <div className="readiness">
      <div className="readiness-label"><span>{label}</span><strong>{String(count.submitted).padStart(2, '0')} / {String(count.eligible).padStart(2, '0')}</strong></div>
      <div className={`readiness-track readiness-${accent}`}><i style={{ width: `${percent}%` }} /></div>
    </div>
  )
}

function WagerScale({ value, onChange, disabled, label }: { readonly value: number; readonly onChange: (value: number) => void; readonly disabled?: boolean; readonly label: string }): React.JSX.Element {
  return (
    <fieldset className="wager-scale" disabled={disabled}>
      <legend>{label}</legend>
      <div className="wager-ticks">
        {[0, 1, 2, 3].map((tick) => <button key={tick} type="button" className={value === tick ? 'is-selected' : ''} aria-label={`Wager ${tick}`} aria-pressed={value === tick} onClick={() => onChange(tick)}>{tick}</button>)}
      </div>
      <div className="wager-rule" aria-hidden="true"><i style={{ left: `${(value / 3) * 100}%` }} /></div>
      <div className="wager-meta"><span>ZERO RISK</span><span>THREE TOKENS</span></div>
    </fieldset>
  )
}

function AbilityRail({ state }: { readonly state: SafeState }): React.JSX.Element {
  const currentRoundNumber = state.public.currentRound?.round ?? state.public.resolvedHistory.length + 1
  const hideUsedRound = state.public.resolvedHistory.find((history) => history.results.some((result) => result.playerId === state.self.playerId && result.abilities.hide.used))?.round
  const switchUsedRound = state.public.resolvedHistory.find((history) => history.results.some((result) => result.playerId === state.self.playerId && result.abilities.switch.used))?.round
  return (
    <div className="ability-rail" aria-label="Ability status">
      <div className="ability-heading"><span>ABILITY STATES</span><span className="mono">LOCAL</span></div>
      <div className="ability-row"><span><i className="ability-glyph glyph-hide" aria-hidden="true" /> HIDE</span><strong>{statusForAbility(state.self.abilities.hide.status, state.self.pending.final?.useHide === true, hideUsedRound ?? currentRoundNumber)}</strong></div>
      <div className="ability-row"><span><i className="ability-glyph glyph-switch" aria-hidden="true" /> SWITCH</span><strong>{statusForAbility(state.self.abilities.switch.status, state.self.pending.switch?.useSwitch === true, switchUsedRound ?? currentRoundNumber)}</strong></div>
    </div>
  )
}

function BottomLedger({ state, activeTab }: { readonly state: SafeState; readonly activeTab: Tab }): React.JSX.Element {
  return (
    <section className={`bottom-ledger ledger-${activeTab}`} aria-label="Standings and public history">
      <StandingsLedger state={state} />
      <HistoryLedger state={state} />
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
      <div className="ledger-title"><span>RANK / SCORE</span><strong>{state.phase.kind === 'finished' ? 'FINAL RANKING' : 'LIVE STANDINGS'}</strong></div>
      {standings === null ? (
        <div className="ranking-status" role="status">
          {state.phase.kind === 'finished' ? 'CALCULATING FINAL RANKING…' : 'CALCULATING STANDINGS…'}
        </div>
      ) : (
        <div className="standings-scroll">
          {standings.map((standing) => (
            <div
              key={standing.playerId}
              className={`standing-line ${standing.playerId === state.self.playerId ? 'is-self' : ''}`}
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

function HistoryLedger({ state }: { readonly state: SafeState }): React.JSX.Element {
  const history = state.public.resolvedHistory
  const ranking = standingsFor(state)
  const players = ranking === null
    ? state.public.players
    : ranking
      .map((standing) => state.public.players.find((player) => player.playerId === standing.playerId))
      .filter((player): player is PublicPlayer => player !== undefined)
  const rounds = Array.from({ length: TOTAL_ROUNDS }, (_, index) => index + 1)
  return (
    <div className="history-ledger">
      <div className="ledger-title"><span>PUBLIC REPLAY / MATRIX</span><strong>{history.length ? `${String(history.length).padStart(2, '0')} ROUNDS LOGGED` : 'NO ROUNDS LOGGED'}</strong></div>
      <div className="history-table-wrap">
        <table className="history-table">
          <thead>
            <tr>
              <th>RANK</th>
              <th>TRACE</th>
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
                  <td className="history-rank">{String(standing?.rank ?? index + 1).padStart(2, '0')}</td>
                  <td className="history-player">{displayNameFor(state.public.players, player.playerId)}</td>
                  {rounds.map((roundNumber) => {
                    const round = history.find((candidate) => candidate.round === roundNumber)
                    const result = round?.results.find((candidate) => candidate.playerId === player.playerId)
                    const side = result === undefined
                      ? '—'
                      : result.effectiveSide === 'hidden'
                        ? 'HID'
                        : fromWireSide(result.effectiveSide)
                    const score = result === undefined ? '' : result.scoreGain > 0 ? ` +${result.scoreGain}` : ' 0'
                    const detail = result === undefined
                      ? `Round ${roundNumber} not resolved`
                      : `Round ${roundNumber}: forecast ${fromWireSide(result.forecast.side)}, ${side}, wager ${result.forecast.wager}, score${score}, ${result.tokens} tokens`
                    return (
                      <td key={`${player.playerId}-${roundNumber}`} className={side === 'A' ? 'cell-a' : side === 'B' ? 'cell-b' : side === 'HID' ? 'cell-hidden' : result?.scoreGain ? 'cell-gold' : ''} title={detail}>
                        {side}{score}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
            {players.length === 0 ? (
              <tr className="empty-row"><td colSpan={2 + TOTAL_ROUNDS}>History opens after the first resolution.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export default App
