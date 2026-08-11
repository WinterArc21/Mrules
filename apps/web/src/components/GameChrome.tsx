import { useState } from 'react'

import { Countdown } from './Countdown'
import {
  abilityLabel,
  completedRoundsFor,
  displayNameFor,
  paddedRound,
  PHASE_LABELS,
  TOTAL_ROUNDS,
} from '../game'
import type { PhaseKind, SafeState } from '../protocol'
import type { ClientSnapshot } from '../transport'

interface GameChromeProps {
  readonly state: SafeState
  readonly status: ClientSnapshot['status']
  readonly error: string | null
  readonly demoMode: boolean
  readonly onExit: () => void
  readonly displayPhase?: PhaseKind
  readonly displayPhaseId?: string
  readonly children: React.ReactNode
}

export function GameChrome({ state, status, error, demoMode, onExit, displayPhase, displayPhaseId, children }: GameChromeProps): React.JSX.Element {
  const [ledgerOpen, setLedgerOpen] = useState(false)
  const faultStyle = {
    '--fault-position': `${48 + ((state.revision * 7) % 14)}%`,
  } as React.CSSProperties

  return (
    <div className="game-shell" style={faultStyle}>
      <Masthead
        state={state}
        status={status}
        error={error}
        demoMode={demoMode}
        onExit={onExit}
        onOpenLedger={() => setLedgerOpen(true)}
        {...(displayPhase === undefined ? {} : { displayPhase })}
        {...(displayPhaseId === undefined ? {} : { displayPhaseId })}
      />
      <main className="phase-main">{children}</main>
      <FooterStrip state={state} />
      <BehavioralLedger state={state} open={ledgerOpen} onClose={() => setLedgerOpen(false)} />
    </div>
  )
}

interface MastheadProps {
  readonly state: SafeState
  readonly status: ClientSnapshot['status']
  readonly error: string | null
  readonly demoMode: boolean
  readonly onExit: () => void
  readonly onOpenLedger: () => void
  readonly displayPhase?: PhaseKind
  readonly displayPhaseId?: string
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

function phaseRound(state: SafeState): string {
  return state.phase.kind === 'lobby' ? 'LOBBY' : `${paddedRound(completedRoundsFor(state))} / ${paddedRound(TOTAL_ROUNDS)}`
}

function Masthead({ state, status, error, demoMode, onExit, onOpenLedger, displayPhase, displayPhaseId }: MastheadProps): React.JSX.Element {
  const phase = displayPhase ?? state.phase.kind
  return (
    <header className="top-bar game-masthead">
      <div className="masthead-brand">
        <div className="top-brand"><span className="brand-mark" aria-hidden="true">//</span><span>THE FAULT LINE</span></div>
        <span className="game-id">GAME <strong>{state.sessionId}</strong></span>
      </div>
      <div className="masthead-center">
        <span className="masthead-block">
          <span className="top-label">ROUND</span>
          <strong className="round-counter" aria-label={`ROUND ${phaseRound(state).replace(' / ', ' / ')}`}>
            {phaseRound(state).includes(' / ') ? <>{phaseRound(state).split(' / ')[0]}<small> / {phaseRound(state).split(' / ')[1]}</small></> : phaseRound(state)}
          </strong>
        </span>
        <span className="masthead-divider" aria-hidden="true" />
        <span className="masthead-block phase-block">
          <span className="top-label">PHASE</span>
          <strong className="phase-word">{PHASE_LABELS[phase]}</strong>
        </span>
        <Countdown phaseId={displayPhaseId ?? state.phase.phaseId} phase={phase} />
      </div>
      <div className="top-status">
        <span className={`status-dot status-${status}`} aria-hidden="true" />
        <span>{connectionLabel(status)}</span>
        {demoMode ? <span className="signal-chip">DEMO</span> : null}
        <button className="ledger-open-button" type="button" onClick={onOpenLedger}>LEDGER</button>
        <button className="text-button" type="button" onClick={onExit}>EXIT</button>
      </div>
      {error ? <div className="top-error" role="status">{error}</div> : null}
    </header>
  )
}

function FooterStrip({ state }: { readonly state: SafeState }): React.JSX.Element {
  const ownName = displayNameFor(state.public.players, state.self.playerId)
  const hideStatus = state.self.pending.final?.useHide === true ? 'ARMED' : abilityLabel(state.self.abilities.hide.status)
  const switchStatus = state.self.pending.switch?.useSwitch === true ? 'ARMED' : abilityLabel(state.self.abilities.switch.status)
  return (
    <footer className="footer-strip" aria-label="Player status">
      <div className="footer-seat"><span>YOUR SEAT</span><strong>{ownName}</strong></div>
      <div className="footer-stat"><span>TOKENS</span><strong>{state.self.tokens}</strong></div>
      <div className="footer-stat"><span>SCORE</span><strong>{state.self.score}</strong></div>
      <div className="footer-ability"><span><i className="ability-glyph glyph-hide" aria-hidden="true" /> HIDE</span><strong>{hideStatus}</strong></div>
      <div className="footer-ability"><span><i className="ability-glyph glyph-switch" aria-hidden="true" /> SWITCH</span><strong>{switchStatus}</strong></div>
    </footer>
  )
}

interface BehavioralLedgerProps {
  readonly state: SafeState
  readonly open: boolean
  readonly onClose: () => void
}

function BehavioralLedger({ state, open, onClose }: BehavioralLedgerProps): React.JSX.Element | null {
  if (!open) {
    return null
  }

  const records = state.public.resolvedHistory.flatMap((history) => history.results.map((result) => ({ history, result })))
  return (
    <>
      <button className="ledger-scrim" type="button" aria-label="Close Behavioral Ledger" onClick={onClose} />
      <aside className="behavior-ledger" aria-label="Behavioral Ledger" data-testid="behavior-ledger">
        <div className="behavior-ledger-head">
          <div>
            <span className="section-kicker">PRINT RECORD / MATCH ACTIONS</span>
            <h2>Behavioral Ledger</h2>
          </div>
          <button className="ledger-close" type="button" onClick={onClose} aria-label="Close Behavioral Ledger">×</button>
        </div>
        <p className="behavior-ledger-note">Every resolved lock, scarcity key, and route change. The record does not forget.</p>
        <div className="behavior-ledger-list">
          {records.length === 0 ? <p className="ledger-empty">No resolved actions yet. The first record opens after the tally.</p> : null}
          {records.map(({ history, result }) => {
            const side = result.effectiveSide === 'hidden' ? 'REDACTED' : result.effectiveSide === 'yes' ? 'A' : 'B'
            const isSelf = result.playerId === state.self.playerId
            return (
              <article className={`behavior-entry ${isSelf ? 'is-self' : ''}`} key={`${history.round}-${result.playerId}`}>
                <div className="behavior-entry-head">
                  <span>R{paddedRound(history.round)} / SEAT {result.playerId.slice(-2).toUpperCase()}</span>
                  <strong>{displayNameFor(state.public.players, result.playerId)}</strong>
                </div>
                <div className="behavior-entry-body">
                  <span className={`ledger-side ledger-side-${side.toLowerCase()}`}>{side}</span>
                  <span>WAGER {result.forecast.wager}</span>
                  <span className="ledger-impact">{result.scoreGain > 0 ? `+${result.scoreGain}` : '+0'} SCORE</span>
                </div>
                <div className="behavior-badges">
                  <span>LOCKED</span>
                  {result.abilities.switch.used ? <b>SWITCH</b> : null}
                  {result.abilities.hide.used ? <b>HIDE</b> : null}
                </div>
              </article>
            )
          })}
        </div>
      </aside>
    </>
  )
}
