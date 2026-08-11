import { displayNameFor, standingsFor } from '../game'
import type { SafeState } from '../protocol'

export function StandingsTable({ state, title = 'STANDINGS' }: { readonly state: SafeState; readonly title?: string }): React.JSX.Element {
  const standings = standingsFor(state)
  return (
    <section className="standings-panel" aria-labelledby="standings-title">
      <div className="panel-heading">
        <span className="section-kicker">RANK / SCORE / TOKENS</span>
        <h2 id="standings-title">{title}</h2>
      </div>
      {standings === null ? (
        <p className="ranking-status" role="status">CALCULATING FINAL RANKING…</p>
      ) : (
        <div className="standings-table" role="table" aria-label={title}>
          <div className="standings-table-head" role="row">
            <span>RANK</span><span>SEAT</span><span>SCORE</span><span>TOKENS</span>
          </div>
          {standings.map((standing) => (
            <div
              key={standing.playerId}
              className={`standing-row ${standing.playerId === state.self.playerId ? 'is-self' : ''}`}
              data-testid="standing-row"
              data-player-id={standing.playerId}
              data-rank={String(standing.rank)}
              role="row"
            >
              <span className="standing-rank">{String(standing.rank).padStart(2, '0')}</span>
              <span className="standing-seat" title={displayNameFor(state.public.players, standing.playerId)}>
                <i className="seat-trace-dot" aria-hidden="true" />
                {displayNameFor(state.public.players, standing.playerId)}
              </span>
              <strong className="standing-score">{standing.score}</strong>
              <span className="standing-tokens">{standing.tokens}t</span>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
