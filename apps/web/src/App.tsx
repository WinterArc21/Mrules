import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'

import { GameChrome } from './components/GameChrome'
import { FlipReveal } from './components/FlipReveal'
import { Primer } from './components/Primer'
import { DemoClient } from './demo'
import { forecastTallyFor, phaseAnnouncement, PHASE_LABELS } from './game'
import { fromWireSide, type DisplaySide, type PhaseKind, type SafeState, type SessionCommand } from './protocol'
import { SessionClient, type ClientSnapshot, type SessionClientLike } from './transport'
import { Breather } from './screens/Breather'
import { Commit } from './screens/Commit'
import { Finale } from './screens/Finale'
import { Landing } from './screens/Landing'
import { Lobby } from './screens/Lobby'
import { Read } from './screens/Read'
import { Reveal } from './screens/Reveal'
import { Twist } from './screens/Twist'
import type { ScreenActions } from './screens/types'
import './styles.css'

const PRIMER_SEEN_KEY = 'minority-rule.primer.v1'

function primerSeen(): boolean {
  try {
    return window.localStorage.getItem(PRIMER_SEEN_KEY) !== null
  } catch {
    return true
  }
}

function markPrimerSeen(): void {
  try {
    window.localStorage.setItem(PRIMER_SEEN_KEY, 'seen')
  } catch {
    // Private browsing can block storage. The primer stays manually openable.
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
  const [primerOpen, setPrimerOpen] = useState(false)
  const primerAutoShown = useRef(false)

  useEffect(() => {
    client.connect()
  }, [client])

  useEffect(() => {
    if (snapshot.state !== null) {
      document.title = `${PHASE_LABELS[snapshot.state.phase.kind]} · MINORITY RULE`
    }
  }, [snapshot.state])

  useEffect(() => {
    if (snapshot.state?.phase.kind === 'lobby' && !primerAutoShown.current && !primerSeen()) {
      primerAutoShown.current = true
      setPrimerOpen(true)
    }
  }, [snapshot.state?.phase.kind])

  function closePrimer(): void {
    setPrimerOpen(false)
    markPrimerSeen()
  }

  async function createSession(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    setFormError(null)
    try {
      await client.createSession(displayName)
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not create the match.')
    }
  }

  async function joinSession(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    setFormError(null)
    try {
      await client.joinSession(sessionCode, displayName)
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not join the match.')
    }
  }

  return (
    <div className="app-root">
      <div className="sr-only" aria-live="polite" aria-atomic="true">{phaseAnnouncement(snapshot.state)}</div>
      {snapshot.state === null ? (
        <Landing
          status={snapshot.status}
          error={formError ?? snapshot.error}
          displayName={displayName}
          sessionCode={sessionCode}
          onDisplayNameChange={setDisplayName}
          onSessionCodeChange={setSessionCode}
          onCreate={(event) => void createSession(event)}
          onJoin={(event) => void joinSession(event)}
          onShowPrimer={() => setPrimerOpen(true)}
        />
      ) : (
        <LiveGame
          client={client}
          snapshot={snapshot}
          demoMode={demoMode}
          state={snapshot.state}
          onShowPrimer={() => setPrimerOpen(true)}
        />
      )}
      {primerOpen ? <Primer onClose={closePrimer} /> : null}
    </div>
  )
}

interface LiveGameProps {
  readonly client: SessionClientLike
  readonly snapshot: ClientSnapshot
  readonly demoMode: boolean
  readonly state: SafeState
  readonly onShowPrimer: () => void
}

function LiveGame({ client, snapshot, demoMode, state, onShowPrimer }: LiveGameProps): React.JSX.Element {
  const [actionError, setActionError] = useState<string | null>(null)
  const [forecastSide, setForecastSide] = useState<DisplaySide>('A')
  const [wager, setWager] = useState(1)
  const [finalSide, setFinalSide] = useState<DisplaySide>('A')
  const [useHide, setUseHide] = useState(false)
  const [useSwitch, setUseSwitch] = useState(false)

  // Client-side theater: the forecast flip on entry to COMMIT (design 5.5).
  const [flipKey, setFlipKey] = useState<string | null>(null)
  const seenFlipKey = useRef<string | null>(null)

  // The Reveal → Breather beat inside the replay phase.
  const [revealDoneKey, setRevealDoneKey] = useState<string | null>(null)

  // Derived Reveal preview: the current server jumps replay → forecast while
  // the resolved round is still fresh. Show the front page briefly anyway.
  const [replayPreviewKey, setReplayPreviewKey] = useState<string | null>(null)
  const seenReplayKey = useRef<string | null>(null)

  useEffect(() => {
    if (state.phase.kind === 'final' && state.phase.phaseId !== seenFlipKey.current) {
      const key = state.phase.phaseId
      seenFlipKey.current = key
      setFlipKey(key)
      const timer = window.setTimeout(() => setFlipKey((current) => (current === key ? null : current)), 2_200)
      return () => window.clearTimeout(timer)
    }
    if (state.phase.kind !== 'final') {
      setFlipKey(null)
    }
    return undefined
  }, [state.phase.kind, state.phase.phaseId])

  useEffect(() => {
    const latest = state.public.resolvedHistory[state.public.resolvedHistory.length - 1]
    if (state.phase.kind === 'replay') {
      // The replay phase shows the front page natively; never preview this round again.
      seenReplayKey.current = latest?.phaseId ?? seenReplayKey.current
      return undefined
    }
    if (state.phase.kind === 'forecast' && latest?.replayStatus === 'in-progress' && latest.phaseId !== seenReplayKey.current) {
      const key = latest.phaseId
      seenReplayKey.current = key
      setReplayPreviewKey(key)
      const timer = window.setTimeout(() => setReplayPreviewKey((current) => (current === key ? null : current)), 4_500)
      return () => window.clearTimeout(timer)
    }
    if (state.phase.kind !== 'forecast') {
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
      setActionError('That action is not open right now. Wait a moment.')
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
    onShowPrimer,
  }

  const derivedReveal = replayPreviewKey !== null && state.phase.kind === 'forecast'
  const visiblePhase: PhaseKind = derivedReveal ? 'replay' : state.phase.kind

  function screen(): React.JSX.Element {
    switch (visiblePhase) {
      case 'lobby':
        return <Lobby state={state} actions={actions} />
      case 'forecast':
        return <Read state={state} actions={actions} />
      case 'final':
        return flipKey !== null
          ? <FlipReveal tally={forecastTallyFor(state)} />
          : <Commit state={state} actions={actions} />
      case 'switch':
        return <Twist state={state} actions={actions} />
      case 'replay':
        if (derivedReveal) {
          return <Reveal state={state} onContinue={() => setReplayPreviewKey(null)} />
        }
        return revealDoneKey === state.phase.phaseId
          ? <Breather state={state} actions={actions} demoMode={demoMode} />
          : <Reveal state={state} onContinue={() => setRevealDoneKey(state.phase.phaseId)} />
      case 'finished':
        return <Finale state={state} actions={actions} />
    }
  }

  return (
    <div tabIndex={-1} onKeyDown={handleKeyDown}>
      <GameChrome
        state={state}
        status={snapshot.status}
        error={snapshot.error}
        demoMode={demoMode}
        onExit={client.reset}
        {...(derivedReveal ? { displayPhase: 'replay' as const } : {})}
        {...(replayPreviewKey === null ? {} : { displayPhaseId: replayPreviewKey })}
      >
        {screen()}
      </GameChrome>
    </div>
  )
}

export default App
