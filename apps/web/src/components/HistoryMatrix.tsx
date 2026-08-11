import { fromWireSide, type PublicPlayer, type ResolvedPlayerResult, type SafeState } from '../protocol'
import { displayNameFor, orderedPlayersFor } from '../game'

function resultFor(results: readonly ResolvedPlayerResult[], playerId: string): ResolvedPlayerResult | undefined {
  return results.find((result) => result.playerId === playerId)
}

function resultMark(result: ResolvedPlayerResult | undefined, revealHidden: boolean): string {
  if (result === undefined) {
    return '—'
  }
  if (result.effectiveSide === 'hidden' && !revealHidden) {
    return 'HID'
  }
  return fromWireSide(result.effectiveSide === 'hidden' ? 'yes' : result.effectiveSide)
}

function playerRank(state: SafeState, playerId: string, fallback: number): number {
  const ranking = state.phase.kind === 'finished' ? state.public.finalRankings : state.public.standings
  return ranking?.find((standing) => standing.playerId === playerId)?.rank ?? fallback
}

export function HistoryMatrix({ state, revealHidden = false, title = 'PAST ROUND TRACES' }: {
  readonly state: SafeState
  readonly revealHidden?: boolean
  readonly title?: string
}): React.JSX.Element {
  const players = orderedPlayersFor(state)
  const rounds = Array.from({ length: Math.max(1, state.public.resolvedHistory.length) }, (_, index) => index + 1)
  return (
    <section className="history-panel" aria-labelledby="history-title">
      <div className="panel-heading history-heading">
        <div>
          <span className="section-kicker">PUBLIC RECORD / SIDE TRACE</span>
          <h2 id="history-title">{title}</h2>
        </div>
        <span className="history-count">{state.public.resolvedHistory.length} / 8 ROUNDS</span>
      </div>
      <div className="history-matrix-wrap">
        <table className="history-matrix">
          <thead>
            <tr><th>RANK</th><th>SEAT</th>{rounds.map((round) => <th key={round}>R{String(round).padStart(2, '0')}</th>)}</tr>
          </thead>
          <tbody>
            {players.map((player, index) => (
              <HistoryRow key={player.playerId} state={state} player={player} index={index} rounds={rounds} revealHidden={revealHidden} />
            ))}
            {players.length === 0 ? <tr><td colSpan={2 + rounds.length}>No resolved rounds yet.</td></tr> : null}
          </tbody>
        </table>
      </div>
      <div className="trace-legend" aria-hidden="true">
        <span><i className="trace-dot side-a" /> SIDE A</span>
        <span><i className="trace-dot side-b" /> SIDE B</span>
        <span><i className="trace-dot side-hid" /> HIDDEN</span>
      </div>
    </section>
  )
}

function HistoryRow({ state, player, index, rounds, revealHidden }: {
  readonly state: SafeState
  readonly player: PublicPlayer
  readonly index: number
  readonly rounds: readonly number[]
  readonly revealHidden: boolean
}): React.JSX.Element {
  return (
    <tr className={player.playerId === state.self.playerId ? 'is-self' : ''} data-testid="replay-row" data-player-id={player.playerId} data-rank={String(playerRank(state, player.playerId, index + 1))}>
      <td>{String(playerRank(state, player.playerId, index + 1)).padStart(2, '0')}</td>
      <td className="history-seat">
        <i className="seat-trace-dot" aria-hidden="true" />
        {displayNameFor(state.public.players, player.playerId)}
      </td>
      {rounds.map((roundNumber) => {
        const round = state.public.resolvedHistory.find((candidate) => candidate.round === roundNumber)
        const result = resultFor(round?.results ?? [], player.playerId)
        const mark = resultMark(result, revealHidden)
        const score = result === undefined ? '' : result.scoreGain > 0 ? ` +${result.scoreGain}` : ''
        return (
          <td
            key={`${player.playerId}-${roundNumber}`}
            className={`history-cell history-${mark.toLowerCase()} ${result?.scoreGain ? 'has-score' : ''}`}
            title={result === undefined ? `Round ${roundNumber} not resolved` : `Round ${roundNumber}: ${mark}, wager ${result.forecast.wager}, score gained ${result.scoreGain}`}
          >
            <span className="cell-mark">{mark}{score}</span>
          </td>
        )
      })}
    </tr>
  )
}
