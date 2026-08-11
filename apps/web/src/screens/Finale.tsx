import { HistoryMatrix } from '../components/HistoryMatrix'
import { displayNameFor, standingsFor } from '../game'
import type { ScreenProps } from './types'

export function Finale({ state, actions }: ScreenProps): React.JSX.Element {
  const standings = standingsFor(state)
  const podium = standings?.slice(0, 3) ?? []
  const rest = standings?.slice(3) ?? []
  const selfWon = podium[0]?.playerId === state.self.playerId

  return (
    <section className="play-screen finale-screen" aria-labelledby="finale-title">
      <p className="kicker">THE MATCH IS OVER</p>
      <h1 id="finale-title" className="question">
        {selfWon ? <>You held<br /><em>the minority.</em></> : <>The record<br /><em>is complete.</em></>}
      </h1>

      {standings === null ? (
        <p className="breather-wait">Calculating the final ranking…</p>
      ) : (
        <>
          <div className="podium" aria-label="Final podium">
            {podium.map((standing) => (
              <div key={standing.playerId} className={`podium-place podium-${standing.rank} ${standing.playerId === state.self.playerId ? 'is-self' : ''}`}>
                <small>#{standing.rank}</small>
                <strong>{displayNameFor(state.public.players, standing.playerId)}</strong>
                <span>{standing.score} score · {standing.tokens} tokens</span>
              </div>
            ))}
          </div>
          {rest.length === 0 ? null : (
            <div className="finale-rest">
              {rest.map((standing) => (
                <div key={standing.playerId} className={`finale-rest-row ${standing.playerId === state.self.playerId ? 'is-self' : ''}`}>
                  <span>#{standing.rank}</span>
                  <strong>{displayNameFor(state.public.players, standing.playerId)}</strong>
                  <span>{standing.score} · {standing.tokens}t</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <div className="finale-record">
        {state.public.resolvedHistory.some((round) => round.results.some((result) => result.effectiveSide === 'hidden')) ? null : (
          <p className="finale-unsealed">Every side is public now — HIDE redactions are lifted.</p>
        )}
        <HistoryMatrix state={state} title="THE FULL RECORD" />
      </div>

      <div className="finale-actions">
        <button className="big-action" type="button" onClick={actions.client.reset}>PLAY AGAIN →</button>
        <a className="quiet-action" href="/">EXIT</a>
      </div>
    </section>
  )
}
