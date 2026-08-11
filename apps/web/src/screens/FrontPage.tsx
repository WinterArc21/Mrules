import { fromWireSide, type ResolvedPlayerResult } from '../protocol'
import { DemoClient } from '../demo'
import { Countdown } from '../components/Countdown'
import { StandingsTable } from '../components/StandingsTable'
import { displayNameFor, latestHistory, resolvedMinorityFor, resultForPlayer } from '../game'
import type { GameScreenProps } from './types'

export function FrontPage({ state, actions, demoMode }: GameScreenProps): React.JSX.Element {
  const history = latestHistory(state)
  const minority = resolvedMinorityFor(state)
  const ownResult = resultForPlayer(history, state.self.playerId)
  const demo = demoMode && actions.client instanceof DemoClient
  return (
    <section className="screen front-page-screen" aria-labelledby="front-page-title">
      <div className="newspaper-kicker">
        <span>MINORITY RULE / EXTRA</span>
        <span>ROUND {history?.round ?? state.public.currentRound?.round ?? 1} / RESOLUTION</span>
        <span>VOL. 08 · REFERENDUM PRESS</span>
      </div>
      <header className="front-page-head">
        <div>
          <span className="section-kicker">THE RESOLVED ROUND</span>
          <h1 id="front-page-title">The minority<br /><em>takes the page.</em></h1>
        </div>
        <div className={`minority-banner ${minority === 'A' ? 'side-a' : minority === 'B' ? 'side-b' : ''}`}>
          <span>DECLARED MINORITY</span>
          <strong>{minority ?? '—'}</strong>
          <small>{minority === null ? 'COUNT UNAVAILABLE' : `SIDE ${minority} WINS THE ROUND`}</small>
        </div>
      </header>
      <section className="reveal-panel" aria-labelledby="reveal-title">
        <div className="panel-heading">
          <div><span className="section-kicker">PUBLIC REVEAL / EVERY SEAT</span><h2 id="reveal-title">The field speaks</h2></div>
          <span className="reveal-note">HIDE REDACTS SIDE ONLY</span>
        </div>
        <div className="reveal-table">
          {history?.results.map((result) => <RevealRow key={result.playerId} result={result} state={state} />)}
          {history === undefined ? <p className="ledger-empty">The press room is waiting for the resolved round.</p> : null}
        </div>
      </section>
      <div className="front-page-lower">
        <StandingsTable state={state} title="LIVE STANDINGS" />
        <aside className="next-round-card">
          <span className="section-kicker">NEXT EDITION</span>
          <strong>{state.public.resolvedHistory.length >= 8 ? 'MATCH CLOSES HERE' : 'NEXT ROUND IN'}</strong>
          <Countdown phaseId={`replay-${history?.phaseId ?? state.phase.phaseId}`} phase="replay" />
          {demo ? (
            <button className="action-button action-primary full-width" type="button" onClick={() => (actions.client as DemoClient).advanceReplay()}>
              <span>{state.public.resolvedHistory.length >= 8 ? 'OPEN FINALE' : 'NEXT ROUND'}</span>
              <span aria-hidden="true">→</span>
            </button>
          ) : (
            <div className="waiting-band">WAITING FOR THE NEXT SERVER STATE</div>
          )}
          {ownResult ? <p className="own-impact">YOUR ROUND: {ownResult.scoreGain > 0 ? `+${ownResult.scoreGain}` : '+0'} SCORE / {ownResult.tokens} TOKENS</p> : null}
          <div className="editors-note compact">
            <strong>EDITOR&apos;S NOTE</strong>
            <span>Majority is not a requirement. Control is.</span>
          </div>
        </aside>
      </div>
    </section>
  )
}

function RevealRow({ result, state }: { readonly result: ResolvedPlayerResult; readonly state: GameScreenProps['state'] }): React.JSX.Element {
  const self = result.playerId === state.self.playerId
  const side = result.effectiveSide === 'hidden' ? 'REDACTED' : fromWireSide(result.effectiveSide)
  return (
    <div className={`reveal-row ${self ? 'is-self' : ''}`} data-testid="reveal-row" data-player-id={result.playerId}>
      <span className="reveal-seat">
        <i className="seat-trace-dot" aria-hidden="true" />
        {displayNameFor(state.public.players, result.playerId)}{self ? ' / YOU' : ''}
      </span>
      <strong className={`reveal-side reveal-side-${side.toLowerCase()}`}>{side}</strong>
      <span className="reveal-wager">WAGER {result.forecast.wager}</span>
      <strong className="reveal-score">{result.scoreGain > 0 ? `+${result.scoreGain}` : '+0'}</strong>
      <span className="reveal-badges">
        {result.abilities.switch.used ? <b>SWITCH</b> : null}
        {result.abilities.hide.used ? <b>HIDE</b> : null}
      </span>
    </div>
  )
}
