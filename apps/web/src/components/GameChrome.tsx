import { useState } from 'react'

import { Countdown } from './Countdown'
import { abilityLabel, BEATS, completedRoundsFor, displayNameFor, paddedRound, TOTAL_ROUNDS } from '../game'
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
  const [recordOpen, setRecordOpen] = useState(false)
  const phase = displayPhase ?? state.phase.kind
  const beat = BEATS[phase]
  const round = completedRoundsFor(state)

  return (
    <div className="game-shell">
      <header className="chrome-top">
        <div className="chrome-brand">
          <strong>MINORITY RULE</strong>
          {demoMode ? <span className="chrome-pill">PRACTICE</span> : null}
          {status === 'reconnecting' || status === 'offline' ? <span className="chrome-pill chrome-pill-alert">{status === 'offline' ? 'OFFLINE' : 'RECONNECTING'}</span> : null}
        </div>
        <div className="chrome-center">
          {phase === 'lobby' || phase === 'finished' ? (
            <span className="beat-label">{phase === 'lobby' ? 'THE TABLE' : 'THE RECORD'}</span>
          ) : (
            <>
              <span className="round-dots" aria-label={`Round ${round} of ${TOTAL_ROUNDS}`}>
                {Array.from({ length: TOTAL_ROUNDS }, (_, index) => {
                  const dotRound = index + 1
                  const dotState = dotRound < round ? 'done' : dotRound === round ? 'now' : 'next'
                  return <i key={dotRound} className={`dot dot-${dotState}`} />
                })}
              </span>
              {beat === null ? null : <span className="beat-label">ROUND {round} · {beat.number} OF 4 · {beat.name}</span>}
            </>
          )}
        </div>
        <div className="chrome-actions">
          {phase === 'lobby' || phase === 'finished' ? null : (
            <span className="chrome-timer"><Countdown phaseId={displayPhaseId ?? state.phase.phaseId} phase={phase} /></span>
          )}
          <button className="chrome-button" type="button" onClick={() => setRecordOpen(true)}>RECORD</button>
          <button className="chrome-button" type="button" onClick={onExit}>EXIT</button>
        </div>
      </header>
      {error ? <div className="chrome-error" role="status">{error}</div> : null}

      <main className="chrome-main">{children}</main>

      <footer className="chrome-bottom" aria-label="Your status">
        <span className="chrome-stat"><small>YOU</small><strong>{displayNameFor(state.public.players, state.self.playerId)}</strong></span>
        <span className="chrome-stat"><small>TOKENS</small><strong>{state.self.tokens}</strong></span>
        <span className="chrome-stat"><small>SCORE</small><strong>{state.self.score}</strong></span>
        <span className="chrome-spacer" />
        <AbilityChip name="HIDE" armed={state.self.pending.final?.useHide === true} status={state.self.abilities.hide.status} />
        <AbilityChip name="SWITCH" armed={state.self.pending.switch?.useSwitch === true} status={state.self.abilities.switch.status} />
      </footer>

      <MatchRecord state={state} open={recordOpen} onClose={() => setRecordOpen(false)} />
    </div>
  )
}

function AbilityChip({ name, armed, status }: {
  readonly name: string
  readonly armed: boolean
  readonly status: SafeState['self']['abilities']['hide']['status']
}): React.JSX.Element {
  const label = armed ? 'ARMED' : abilityLabel(status)
  const modifier = armed ? 'armed' : status === 'available' ? 'ready' : 'spent'
  return (
    <span className={`ability-chip ability-chip-${modifier}`}>
      <strong>{name}</strong>
      <small>{label}</small>
    </span>
  )
}

interface MatchRecordProps {
  readonly state: SafeState
  readonly open: boolean
  readonly onClose: () => void
}

function MatchRecord({ state, open, onClose }: MatchRecordProps): React.JSX.Element | null {
  if (!open) {
    return null
  }

  const resolved = state.public.resolvedHistory
  const rows = Array.from({ length: TOTAL_ROUNDS }, (_, index) => {
    const round = index + 1
    return { round, history: resolved.find((entry) => entry.round === round) }
  })

  return (
    <>
      <button className="record-scrim" type="button" aria-label="Close match record" onClick={onClose} />
      <aside className="match-record" aria-label="Match record" data-testid="behavior-ledger">
        <div className="record-head">
          <div>
            <span className="kicker">PUBLIC RECORD / ALL ROUNDS</span>
            <h2>Match record</h2>
          </div>
          <button className="record-close" type="button" onClick={onClose} aria-label="Close match record">×</button>
        </div>
        <p className="record-note">Every resolved round is public. Future rounds stay under blackout.</p>
        <div className="record-table-wrap">
          <table className="record-table">
            <thead>
              <tr><th>RND</th><th>SEAT / PLAY</th><th>SIDE</th><th>SCORE</th></tr>
            </thead>
            <tbody>
              {rows.flatMap(({ round, history }) => {
                if (history === undefined) {
                  return [(
                    <tr key={`redact-${round}`} className="record-redacted">
                      <td>R{paddedRound(round)}</td>
                      <td colSpan={3}><span className="redaction-bar" aria-label="Not played yet" /></td>
                    </tr>
                  )]
                }
                return history.results.map((result) => {
                  const side = result.effectiveSide === 'hidden' ? '■' : result.effectiveSide === 'yes' ? 'A' : 'B'
                  const sideClass = result.effectiveSide === 'hidden' ? 'hidden' : result.effectiveSide === 'yes' ? 'a' : 'b'
                  const isSelf = result.playerId === state.self.playerId
                  const play = [
                    `RISK ${result.forecast.wager}`,
                    result.abilities.switch.used ? 'SWITCHED' : null,
                    result.abilities.hide.used ? 'HID' : null,
                  ].filter(Boolean).join(' · ')
                  return (
                    <tr key={`${history.round}-${result.playerId}`} className={isSelf ? 'is-self' : ''}>
                      <td>R{paddedRound(history.round)}</td>
                      <td>
                        <strong>{displayNameFor(state.public.players, result.playerId)}{isSelf ? ' / YOU' : ''}</strong>
                        <span className="record-play">{play}</span>
                      </td>
                      <td><span className={`record-side record-side-${sideClass}`}>{side}</span></td>
                      <td className="record-score">{result.scoreGain > 0 ? `+${result.scoreGain}` : '+0'}</td>
                    </tr>
                  )
                })
              })}
            </tbody>
          </table>
        </div>
        <div className="editors-note">
          <strong>EDITOR&apos;S NOTE</strong>
          <span>Majority is not a requirement. Control is.</span>
        </div>
      </aside>
    </>
  )
}
