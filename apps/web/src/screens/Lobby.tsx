import { displayNameFor, PLAYER_TOTAL } from '../game'
import type { PublicPlayer } from '../protocol'
import type { ScreenProps } from './types'

export function Lobby({ state, actions }: ScreenProps): React.JSX.Element {
  const players = state.public.players
  const selfName = displayNameFor(players, state.self.playerId)
  return (
    <section className="screen lobby-phase" aria-labelledby="lobby-phase-title">
      <div className="screen-intro lobby-intro">
        <span className="section-kicker">SESSION {state.sessionId} / CLAIM YOUR POSITION</span>
        <h1 id="lobby-phase-title">Take a seat.<br /><em>Watch the field fill.</em></h1>
        <p>Claimed seats are real. Empty seats become bots when the host opens the match. Nine seats. Eight rounds. No partial reveals.</p>
      </div>
      <div className="lobby-phase-grid">
        <section className="seat-board" aria-labelledby="seat-board-title">
          <div className="panel-heading">
            <div>
              <span className="section-kicker">THE FLOOR / SEATS</span>
              <h2 id="seat-board-title">Seat manifest</h2>
            </div>
            <strong className="seat-count" aria-label={`${players.length} of ${PLAYER_TOTAL} seats claimed`}>{String(players.length).padStart(2, '0')} / {PLAYER_TOTAL}</strong>
          </div>
          <div className="seat-grid">
            {Array.from({ length: PLAYER_TOTAL }, (_, index) => {
              const player = players[index]
              return <SeatCell key={index + 1} player={player} seat={index + 1} selfId={state.self.playerId} />
            })}
          </div>
          <div className="seat-board-note"><span className="tick-mark" aria-hidden="true" /> {PLAYER_TOTAL - players.length} OPEN POSITIONS / BOTS FILL EMPTY SEATS ON START</div>
        </section>
        <aside className="lobby-command" aria-label="Lobby controls">
          <span className="section-kicker">YOUR CLAIM</span>
          <div className="claimed-seat"><span>SEAT {String(players.findIndex((player) => player.playerId === state.self.playerId) + 1).padStart(2, '0')}</span><strong>{selfName}</strong></div>
          <p>Stay ready. The host locks the lobby for all seats at once.</p>
          <div className="readiness-line"><span>CLAIMED</span><strong>{String(players.length).padStart(2, '0')} / {PLAYER_TOTAL}</strong></div>
          <button className="action-button action-primary full-width" type="button" onClick={() => actions.onSend({ name: 'lobby.start', payload: {} })} disabled={players.length < 1}>
            <span>OPEN THE MATCH</span><span aria-hidden="true">→</span>
          </button>
          {actions.actionError ? <p className="action-error" role="alert">{actions.actionError}</p> : null}
          <div className="editors-note compact">
            <strong>EDITOR&apos;S NOTE</strong>
            <span>Majority is not a requirement. Control is.</span>
          </div>
          <p className="lobby-smallprint">BOTS USE THE SAME RULES, SAME LOCKS, SAME CONSEQUENCES.</p>
        </aside>
      </div>
    </section>
  )
}

function SeatCell({ player, seat, selfId }: { readonly player: PublicPlayer | undefined; readonly seat: number; readonly selfId: string }): React.JSX.Element {
  const occupied = player !== undefined
  const self = player?.playerId === selfId
  return (
    <div className={`seat-cell ${occupied ? 'is-occupied' : 'is-open'} ${self ? 'is-self' : ''}`}>
      <span className="seat-number">{String(seat).padStart(2, '0')}</span>
      <span className="seat-light" aria-hidden="true" />
      <strong>{occupied ? player.displayName : 'OPEN'}</strong>
      <small>{self ? 'YOUR CLAIM' : occupied ? 'REAL SESSION' : 'BOT ON START'}</small>
    </div>
  )
}
