import { useState } from 'react'

import { displayNameFor, PLAYER_TOTAL } from '../game'
import type { PublicPlayer } from '../protocol'
import type { ScreenProps } from './types'

export function Lobby({ state, actions }: ScreenProps): React.JSX.Element {
  const players = state.public.players
  const open = PLAYER_TOTAL - players.length

  return (
    <section className="play-screen lobby-screen" aria-labelledby="lobby-title">
      <p className="kicker">THE TABLE</p>
      <h1 id="lobby-title" className="question">Waiting for<br /><em>the table.</em></h1>

      <div className="seat-grid" data-testid="seat-grid">
        {Array.from({ length: PLAYER_TOTAL }, (_, index) => (
          <SeatCard key={index + 1} player={players[index]} seat={index + 1} selfId={state.self.playerId} />
        ))}
      </div>
      <p className="lobby-note">{open === 0 ? 'The table is full.' : `${open} open ${open === 1 ? 'seat' : 'seats'} — bots take them on start.`}</p>

      <ShareCode code={state.sessionId} />

      <div className="lobby-actions">
        <button
          className="big-action"
          type="button"
          data-testid="start-match"
          onClick={() => actions.onSend({ name: 'lobby.start', payload: {} })}
          disabled={players.length < 1}
        >
          START MATCH →
        </button>
        <button className="quiet-action" type="button" onClick={actions.onShowPrimer}>HOW IT WORKS</button>
      </div>
      {actions.actionError ? <p className="form-error" role="alert">{actions.actionError}</p> : null}

      <p className="table-facts">8 rounds · 10 tokens each · the smaller side scores</p>
    </section>
  )
}

function ShareCode({ code }: { readonly code: string }): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  return (
    <div className="share-code">
      <small>MATCH CODE</small>
      <code>{code}</code>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(code).then(() => {
            setCopied(true)
            window.setTimeout(() => setCopied(false), 1_500)
          })
        }}
      >
        {copied ? 'COPIED' : 'COPY'}
      </button>
    </div>
  )
}

function SeatCard({ player, seat, selfId }: {
  readonly player: PublicPlayer | undefined
  readonly seat: number
  readonly selfId: string
}): React.JSX.Element {
  const occupied = player !== undefined
  const self = player?.playerId === selfId
  return (
    <div className={`seat-card ${occupied ? 'is-occupied' : 'is-open'} ${self ? 'is-self' : ''}`}>
      <small>{String(seat).padStart(2, '0')}</small>
      <strong>{occupied ? displayNameFor([player], player.playerId) : 'OPEN'}</strong>
      <span>{self ? 'YOU' : occupied ? '' : 'BOT ON START'}</span>
    </div>
  )
}
