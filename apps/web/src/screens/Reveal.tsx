import { fromWireSide, type ResolvedPlayerResult, type SafeState } from '../protocol'
import { displayNameFor, latestHistory, resolvedMinorityFor, resolvedTallyFor, resultForPlayer } from '../game'

interface RevealProps {
  readonly state: SafeState
  readonly onContinue: () => void
}

export function Reveal({ state, onContinue }: RevealProps): React.JSX.Element {
  const history = latestHistory(state)
  const minority = resolvedMinorityFor(state)
  const tally = resolvedTallyFor(state)
  const ownResult = resultForPlayer(history, state.self.playerId)
  const round = history?.round ?? state.public.currentRound?.round ?? 1
  const loserCount = minority !== null && tally !== undefined ? (minority === 'A' ? tally.B : tally.A) : null
  const winnerCount = minority !== null && tally !== undefined ? (minority === 'A' ? tally.A : tally.B) : null

  return (
    <section className="print-page" aria-labelledby="reveal-title">
      <header className="print-masthead">
        <span>MINORITY RULE</span>
        <span>THE ROUND {round} EDITION</span>
        <span>REFERENDUM PRESS</span>
      </header>

      {ownResult === undefined ? null : (
        <div className={`score-stamp ${ownResult.scoreGain > 0 ? 'is-win' : ''}`} aria-label={`Your score this round: ${ownResult.scoreGain}`}>
          {ownResult.scoreGain > 0 ? `+${ownResult.scoreGain}` : '+0'}<small>SCORE</small>
        </div>
      )}

      <h1 id="reveal-title" className="print-headline">
        {minority === null ? (
          <>The round<br />is resolved.</>
        ) : winnerCount !== null && loserCount !== null ? (
          <><em className={minority === 'A' ? 'ink-a' : 'ink-b'}>{minority} takes it,</em><br />{winnerCount} to {loserCount}.</>
        ) : (
          <><em className={minority === 'A' ? 'ink-a' : 'ink-b'}>{minority} takes</em><br />the round.</>
        )}
      </h1>
      <p className="print-subhead">The smaller side scores. Every risk was spent.</p>

      <div className="print-rows">
        {history?.results.map((result) => <RevealRow key={result.playerId} result={result} state={state} />)}
        {history === undefined ? <p className="print-waiting">Waiting for the resolved round…</p> : null}
      </div>

      <div className="print-foot">
        <div className="editors-note">
          <strong>EDITOR&apos;S NOTE</strong>
          <span>Majority is not a requirement. Control is.</span>
        </div>
        <button className="big-action" type="button" data-testid="reveal-continue" onClick={onContinue}>CONTINUE →</button>
      </div>
    </section>
  )
}

function RevealRow({ result, state }: { readonly result: ResolvedPlayerResult; readonly state: SafeState }): React.JSX.Element {
  const self = result.playerId === state.self.playerId
  const hidden = result.effectiveSide === 'hidden'
  const side = hidden ? null : fromWireSide(result.effectiveSide)
  return (
    <div className={`print-row ${self ? 'is-self' : ''}`} data-testid="reveal-row" data-player-id={result.playerId}>
      <span className="print-name">{displayNameFor(state.public.players, result.playerId)}{self ? ' / YOU' : ''}</span>
      {hidden ? (
        <span className="print-side print-side-hidden">HIDDEN</span>
      ) : (
        <span className={`print-side ${side === 'A' ? 'ink-a' : 'ink-b'}`}>{side}</span>
      )}
      <span className="print-risk">risk {result.forecast.wager}</span>
      <strong className="print-gain">{result.scoreGain > 0 ? `+${result.scoreGain}` : '+0'}</strong>
      <span className="print-stamps">
        {result.abilities.switch.used ? <b>SWITCHED</b> : null}
        {result.abilities.hide.used ? <b>HID</b> : null}
      </span>
    </div>
  )
}
