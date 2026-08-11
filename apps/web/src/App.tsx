import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'

import { GameChrome } from './components/GameChrome'
import { DemoClient } from './demo'
import { phaseAnnouncement, PHASE_LABELS } from './game'
import { fromWireSide, type DisplaySide, type PhaseKind, type SafeState, type SessionCommand } from './protocol'
import { SessionClient, type ClientSnapshot, type SessionClientLike } from './transport'
import { Finale } from './screens/Finale'
import { ForecastDesk } from './screens/ForecastDesk'
import { FrontPage } from './screens/FrontPage'
import { Lobby } from './screens/Lobby'
import { TheTally } from './screens/TheTally'
import { WarRoom } from './screens/WarRoom'
import type { ScreenActions } from './screens/types'
import './styles.css'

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
      <div className="sr-only" aria-live="polite" aria-atomic="true">{phaseAnnouncement(snapshot.state)}</div>
      {snapshot.state === null ? (
        <SessionEntry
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

interface SessionEntryProps {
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

function SessionEntry({
  demoMode,
  displayName,
  sessionCode,
  error,
  status,
  onDisplayNameChange,
  onSessionCodeChange,
  onCreate,
  onJoin,
}: SessionEntryProps): React.JSX.Element {
  return (
    <main className="lobby-screen page-texture">
      <div className="sheet-frame entry-sheet">
        <div className="reg-mark reg-tl" aria-hidden="true" />
        <div className="reg-mark reg-tr" aria-hidden="true" />
        <div className="reg-mark reg-bl" aria-hidden="true" />
        <div className="reg-mark reg-br" aria-hidden="true" />
        <header className="lobby-masthead">
          <div className="press-brand">
            <span className="press-org">REFERENDUM PRESS / CONTROL ROOM</span>
            <div className="press-title">MINORITY RULE</div>
            <p className="press-tagline">A GAME OF CONTROL, CONVICTION, AND THE NARROWEST MARGINS.</p>
          </div>
          <div className="connection-readout"><span className={`status-dot status-${status}`} aria-hidden="true" />{connectionLabel(status)}</div>
        </header>
        <section className="lobby-hero" aria-labelledby="entry-title">
          <div className="section-kicker">REAL-TIME MINORITY RULE / 09 SEATS / 08 ROUNDS</div>
          <h1 id="entry-title">Pick the side<br /><em>no one picks.</em></h1>
          <p className="hero-copy">Nine traces. One minority. The field does not forgive a late read.</p>
        </section>
        <section className="lobby-entry" aria-label="Session entry">
          <div className="entry-column"><form onSubmit={onCreate} className="entry-form">
            <label htmlFor="display-name">Display name</label>
            <input id="display-name" value={displayName} onChange={(event) => onDisplayNameChange(event.target.value)} maxLength={64} autoComplete="nickname" placeholder="YOUR TRACE" required />
            <button className="action-button action-primary" type="submit" disabled={demoMode}><span>{demoMode ? 'DEMO CHANNEL ACTIVE' : 'CREATE SESSION'}</span><span aria-hidden="true">→</span></button>
          </form></div>
          <div className="entry-rule" aria-hidden="true"><span>OR</span></div>
          <div className="entry-column"><form onSubmit={onJoin} className="entry-form">
            <label htmlFor="session-code">Session code</label>
            <input id="session-code" value={sessionCode} onChange={(event) => onSessionCodeChange(event.target.value)} maxLength={128} autoCapitalize="none" placeholder="PASTE CODE" disabled={demoMode} />
            <button className="action-button action-secondary" type="submit" disabled={demoMode}><span>JOIN SESSION</span><span aria-hidden="true">→</span></button>
          </form></div>
        </section>
        {demoMode ? <div className="demo-strip" role="status"><span className="signal-chip">LOCAL DEMO</span><span>Real HTTP / WebSocket transport stays the default. Remove <code>?demo=1</code> to connect.</span></div> : null}
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <footer className="lobby-footer">
          <span>PROTOCOL / V1</span>
          <span>FORECAST → FINAL → SWITCH → RESOLUTION</span>
          <span>NO PARTIAL REVEALS</span>
        </footer>
        <div className="colophon entry-colophon" aria-label="Print colophon">
          <div className="color-chips grayscale" aria-hidden="true"><i /><i /><i /><i /><i /></div>
          <p>MINORITY RULE | © 2025 REFERENDUM PRESS GAMES | VER. 1.0.0 | PRINTED IN THE CONTROL ROOM</p>
          <div className="color-chips cmyk" aria-hidden="true"><i /><i /><i /><i /></div>
        </div>
      </div>
    </main>
  )
}

interface GameShellProps {
  readonly client: SessionClientLike
  readonly snapshot: ClientSnapshot
  readonly demoMode: boolean
}

function GameShell({ client, snapshot, demoMode }: GameShellProps): React.JSX.Element {
  if (snapshot.state === null) {
    return <div className="sr-only">Waiting for game state.</div>
  }
  return <LiveGame client={client} snapshot={snapshot} demoMode={demoMode} state={snapshot.state} />
}

function LiveGame({ client, snapshot, demoMode, state }: GameShellProps & { readonly state: SafeState }): React.JSX.Element {
  const [actionError, setActionError] = useState<string | null>(null)
  const [forecastSide, setForecastSide] = useState<DisplaySide>('A')
  const [wager, setWager] = useState(1)
  const [finalSide, setFinalSide] = useState<DisplaySide>('A')
  const [useHide, setUseHide] = useState(false)
  const [useSwitch, setUseSwitch] = useState(false)
  const [replayPreviewKey, setReplayPreviewKey] = useState<string | null>(null)
  const seenReplayKey = useRef<string | null>(null)

  useEffect(() => {
    const latest = state.public.resolvedHistory[state.public.resolvedHistory.length - 1]
    if (state.phase.kind === 'forecast' && latest?.replayStatus === 'in-progress' && latest.phaseId !== seenReplayKey.current) {
      const key = latest.phaseId
      seenReplayKey.current = key
      setReplayPreviewKey(key)
      const timer = window.setTimeout(() => setReplayPreviewKey((current) => current === key ? null : current), 4_500)
      return () => window.clearTimeout(timer)
    }
    if (state.phase.kind !== 'forecast' && state.phase.kind !== 'replay') {
      setReplayPreviewKey(null)
    }
    return undefined
  }, [state.phase.kind, state.phase.phaseId, state.public.resolvedHistory])

  useEffect(() => {
    const forecast = state.self.pending.forecast
    setForecastSide(forecast === null ? 'A' : fromWireSide(forecast.side))
    setWager(forecast?.wager ?? Math.min(1, state.self.tokens))
    const final = state.self.pending.final
    setFinalSide(final === null ? (forecast === null ? 'A' : fromWireSide(forecast.side)) : fromWireSide(final.side))
    setUseHide(final?.useHide ?? false)
    setUseSwitch(state.self.pending.switch?.useSwitch ?? false)
    setActionError(null)
  }, [state.phase.phaseId, state.self.pending, state.self.tokens])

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
    const key = event.key.toLowerCase()
    if (key === 'a' || key === 'b') {
      const selected = key.toUpperCase() as DisplaySide
      if (state.phase.kind === 'forecast') {
        setForecastSide(selected)
        event.preventDefault()
      } else if (state.phase.kind === 'final') {
        setFinalSide(selected)
        event.preventDefault()
      }
    }
    if (state.phase.kind === 'forecast' && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      setWager((current) => Math.max(0, Math.min(3, current + (event.key === 'ArrowUp' ? 1 : -1))))
      event.preventDefault()
    }
  }

  const actions: ScreenActions = {
    client,
    snapshotStatus: snapshot.status,
    actionError,
    forecastSide,
    wager,
    finalSide,
    useHide,
    useSwitch,
    onForecastSide: setForecastSide,
    onWager: setWager,
    onFinalSide: setFinalSide,
    onUseHide: setUseHide,
    onUseSwitch: setUseSwitch,
    onSend: send,
  }

  const derivedReplay = replayPreviewKey !== null && state.phase.kind === 'forecast'
  const visiblePhase: PhaseKind = derivedReplay ? 'replay' : state.phase.kind

  function screen(): React.JSX.Element {
    switch (visiblePhase) {
      case 'lobby':
        return <Lobby state={state} actions={actions} />
      case 'forecast':
        return <ForecastDesk state={state} actions={actions} />
      case 'final':
        return <WarRoom state={state} actions={actions} />
      case 'switch':
        return <TheTally state={state} actions={actions} />
      case 'replay':
        return <FrontPage state={state} actions={actions} demoMode={demoMode} />
      case 'finished':
        return <Finale state={state} actions={actions} />
    }
  }

  return <div tabIndex={-1} onKeyDown={handleKeyDown}><GameChrome state={state} status={snapshot.status} error={snapshot.error} demoMode={demoMode} onExit={client.reset} {...(derivedReplay ? { displayPhase: 'replay' as const } : {})} {...(replayPreviewKey === null ? {} : { displayPhaseId: replayPreviewKey })}>{screen()}</GameChrome></div>
}

export default App
