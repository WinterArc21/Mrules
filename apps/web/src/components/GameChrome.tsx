import { useEffect, useState } from 'react'

import { Countdown } from './Countdown'
import {
  abilityLabel,
  completedRoundsFor,
  displayNameFor,
  paddedRound,
  PHASE_BANNERS,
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

  return (
    <div className="game-shell">
      <div className="sheet-frame">
        <div className="reg-mark reg-tl" aria-hidden="true" />
        <div className="reg-mark reg-tr" aria-hidden="true" />
        <div className="reg-mark reg-bl" aria-hidden="true" />
        <div className="reg-mark reg-br" aria-hidden="true" />

        <header className="press-masthead" aria-label="Control room masthead">
          <div className="press-brand-row">
            <div className="press-brand">
              <span className="press-org">REFERENDUM PRESS / CONTROL ROOM</span>
              <h1 className="press-title">MINORITY RULE</h1>
              <p className="press-tagline">A GAME OF CONTROL, CONVICTION, AND THE NARROWEST MARGINS.</p>
            </div>
            <div className="press-brand-actions">
              <span className={`status-pill status-${status}`}>{connectionLabel(status)}</span>
              {demoMode ? <span className="status-pill status-demo">DEMO</span> : null}
              <button className="stamp-button" type="button" onClick={() => setLedgerOpen(true)}>LEDGER</button>
              <button className="stamp-button" type="button" onClick={onExit}>EXIT</button>
            </div>
          </div>
          <ControlStrip
            state={state}
            {...(displayPhase === undefined ? {} : { displayPhase })}
            {...(displayPhaseId === undefined ? {} : { displayPhaseId })}
          />
          {error ? <div className="top-error" role="status">{error}</div> : null}
        </header>

        <main className="phase-main">{children}</main>
        <FooterStrip state={state} />
        <Colophon />
      </div>
      <BehavioralLedger state={state} open={ledgerOpen} onClose={() => setLedgerOpen(false)} />
    </div>
  )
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

function formatPrintTime(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

function ControlStrip({
  state,
  displayPhase,
  displayPhaseId,
}: {
  readonly state: SafeState
  readonly displayPhase?: PhaseKind
  readonly displayPhaseId?: string
}): React.JSX.Element {
  const phase = displayPhase ?? state.phase.kind
  const banner = PHASE_BANNERS[phase]
  const roundLabel = state.phase.kind === 'lobby'
    ? 'LOBBY'
    : `${paddedRound(completedRoundsFor(state))} OF ${paddedRound(TOTAL_ROUNDS)}`
  const [printTime, setPrintTime] = useState(() => formatPrintTime(new Date()))

  useEffect(() => {
    const timer = window.setInterval(() => setPrintTime(formatPrintTime(new Date())), 1_000)
    return () => window.clearInterval(timer)
  }, [])

  return (
    <div className="control-strip" role="group" aria-label="Match control strip">
      <div className="strip-cell">
        <span className="strip-label">ROUND</span>
        <strong className="strip-value round-value">{roundLabel}</strong>
      </div>
      <div className="strip-cell strip-phase">
        <div className="phase-banner">
          <strong>{banner.title}</strong>
          <span>{banner.subline}</span>
        </div>
        <span className="phase-alias">{PHASE_LABELS[phase]}</span>
      </div>
      <div className="strip-cell">
        <span className="strip-label">GAME ID</span>
        <strong className="strip-value mono-value">{state.sessionId}</strong>
      </div>
      <div className="strip-cell">
        <span className="strip-label">PRINT TIME</span>
        <strong className="strip-value mono-value">{printTime}</strong>
      </div>
      <div className="strip-cell strip-timer">
        <Countdown phaseId={displayPhaseId ?? state.phase.phaseId} phase={phase} />
      </div>
    </div>
  )
}

function FooterStrip({ state }: { readonly state: SafeState }): React.JSX.Element {
  const ownName = displayNameFor(state.public.players, state.self.playerId)
  const hideStatus = state.self.pending.final?.useHide === true ? 'ARMED' : abilityLabel(state.self.abilities.hide.status)
  const switchStatus = state.self.pending.switch?.useSwitch === true ? 'ARMED' : abilityLabel(state.self.abilities.switch.status)
  const lockPending = state.self.pending.final !== null || state.self.pending.switch !== null || state.self.pending.forecast !== null
  return (
    <footer className="footer-strip" aria-label="Player status">
      <div className="footer-seat">
        <span className="strip-label">YOUR SEAT</span>
        <strong>{ownName}</strong>
      </div>
      <div className="footer-stat">
        <span className="strip-label">TOKENS</span>
        <strong>{state.self.tokens}</strong>
      </div>
      <div className="footer-stat">
        <span className="strip-label">SCORE</span>
        <strong>{state.self.score}</strong>
      </div>
      <div className="footer-ability">
        <span className="strip-label">HIDE</span>
        <strong>{hideStatus}</strong>
      </div>
      <div className="footer-ability">
        <span className="strip-label">SWITCH</span>
        <strong>{switchStatus}</strong>
      </div>
      <div className={`lock-banner ${lockPending ? 'is-locked' : 'is-open'}`} role="status">
        <span className="lock-glyph" aria-hidden="true">{lockPending ? '🔒' : '○'}</span>
        <div>
          <strong>YOUR LOCK STATUS — {lockPending ? 'LOCKED' : 'OPEN'}</strong>
          <small>{lockPending ? 'SUBMISSION SEALED FOR THIS PHASE' : 'AWAITING YOUR MARK'}</small>
        </div>
      </div>
    </footer>
  )
}

function Colophon(): React.JSX.Element {
  return (
    <div className="colophon" aria-label="Print colophon">
      <div className="color-chips grayscale" aria-hidden="true">
        <i /><i /><i /><i /><i />
      </div>
      <p>MINORITY RULE | © 2025 REFERENDUM PRESS GAMES | VER. 1.0.0 | PRINTED IN THE CONTROL ROOM</p>
      <div className="color-chips cmyk" aria-hidden="true">
        <i /><i /><i /><i />
      </div>
    </div>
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

  const resolved = state.public.resolvedHistory
  const rows = Array.from({ length: TOTAL_ROUNDS }, (_, index) => {
    const round = index + 1
    const history = resolved.find((entry) => entry.round === round)
    return { round, history }
  })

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
        <p className="behavior-ledger-note">Every resolved lock, scarcity key, and route change. Future rounds stay under blackout until the press runs.</p>
        <div className="editors-note">
          <strong>EDITOR&apos;S NOTE</strong>
          <span>Majority is not a requirement. Control is.</span>
        </div>
        <div className="behavior-ledger-table-wrap">
          <table className="behavior-ledger-table">
            <thead>
              <tr>
                <th>RND</th>
                <th>SEAT / ACTION</th>
                <th>SIDE</th>
                <th>IMPACT</th>
              </tr>
            </thead>
            <tbody>
              {rows.flatMap(({ round, history }) => {
                if (history === undefined) {
                  return [(
                    <tr key={`redact-${round}`} className="ledger-redacted-row">
                      <td>R{paddedRound(round)}</td>
                      <td colSpan={3}><span className="redaction-bar" aria-label="Redacted pending round" /></td>
                    </tr>
                  )]
                }
                return history.results.map((result) => {
                  const side = result.effectiveSide === 'hidden' ? '■' : result.effectiveSide === 'yes' ? 'A' : 'B'
                  const sideClass = result.effectiveSide === 'hidden' ? 'redacted' : result.effectiveSide === 'yes' ? 'a' : 'b'
                  const isSelf = result.playerId === state.self.playerId
                  const action = [
                    `WAGER ${result.forecast.wager}`,
                    result.abilities.switch.used ? 'SWITCH' : null,
                    result.abilities.hide.used ? 'HIDE' : null,
                    'LOCKED',
                  ].filter(Boolean).join(' · ')
                  return (
                    <tr key={`${history.round}-${result.playerId}`} className={isSelf ? 'is-self' : ''}>
                      <td>R{paddedRound(history.round)}</td>
                      <td>
                        <strong>{displayNameFor(state.public.players, result.playerId)}{isSelf ? ' / YOU' : ''}</strong>
                        <span className="ledger-action">{action}</span>
                      </td>
                      <td><span className={`ledger-side ledger-side-${sideClass}`}>{side}</span></td>
                      <td className="ledger-impact">{result.scoreGain > 0 ? `+${result.scoreGain}` : '+0'}</td>
                    </tr>
                  )
                })
              })}
            </tbody>
          </table>
        </div>
        <div className="minority-wins-block">MINORITY WINS.</div>
      </aside>
    </>
  )
}
