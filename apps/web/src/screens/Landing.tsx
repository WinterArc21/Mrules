import { useState, type FormEvent } from 'react'

import type { ClientSnapshot } from '../transport'

interface LandingProps {
  readonly status: ClientSnapshot['status']
  readonly error: string | null
  readonly displayName: string
  readonly sessionCode: string
  readonly onDisplayNameChange: (value: string) => void
  readonly onSessionCodeChange: (value: string) => void
  readonly onCreate: (event: FormEvent<HTMLFormElement>) => void
  readonly onJoin: (event: FormEvent<HTMLFormElement>) => void
  readonly onShowPrimer: () => void
}

type EntryMode = 'closed' | 'play' | 'join'

export function Landing({
  status,
  error,
  displayName,
  sessionCode,
  onDisplayNameChange,
  onSessionCodeChange,
  onCreate,
  onJoin,
  onShowPrimer,
}: LandingProps): React.JSX.Element {
  const [mode, setMode] = useState<EntryMode>('closed')

  return (
    <main className="landing">
      <div className="landing-inner">
        <p className="kicker">A GAME OF NERVE FOR NINE PLAYERS</p>
        <h1 className="landing-title">MINORITY<br />RULE.</h1>
        <p className="landing-pitch">9 players. 2 sides. <em>The smaller side wins.</em></p>

        <div className="landing-actions">
          <button
            type="button"
            className={`landing-action ${mode === 'play' ? 'is-open' : ''}`}
            onClick={() => setMode(mode === 'play' ? 'closed' : 'play')}
          >
            PLAY
          </button>
          <button
            type="button"
            className={`landing-action ${mode === 'join' ? 'is-open' : ''}`}
            onClick={() => setMode(mode === 'join' ? 'closed' : 'join')}
          >
            JOIN
          </button>
          <a className="landing-action landing-action-quiet" href="?demo=1">PRACTICE</a>
        </div>

        {mode === 'play' ? (
          <form className="landing-form" onSubmit={onCreate}>
            <label htmlFor="display-name">Your name at the table</label>
            <div className="landing-form-row">
              <input id="display-name" value={displayName} onChange={(event) => onDisplayNameChange(event.target.value)} maxLength={64} autoComplete="nickname" placeholder="YOUR NAME" required />
              <button type="submit" className="landing-go">START A MATCH →</button>
            </div>
          </form>
        ) : null}

        {mode === 'join' ? (
          <form className="landing-form" onSubmit={onJoin}>
            <label htmlFor="display-name-join">Your name, and the match code</label>
            <div className="landing-form-row">
              <input id="display-name-join" value={displayName} onChange={(event) => onDisplayNameChange(event.target.value)} maxLength={64} autoComplete="nickname" placeholder="YOUR NAME" required />
              <input id="session-code" value={sessionCode} onChange={(event) => onSessionCodeChange(event.target.value)} maxLength={128} autoCapitalize="none" placeholder="MATCH CODE" required />
              <button type="submit" className="landing-go">JOIN →</button>
            </div>
          </form>
        ) : null}

        {error ? <p className="form-error" role="alert">{error}</p> : null}

        <button type="button" className="landing-how" onClick={onShowPrimer}>How it works · 30 seconds</button>

        <p className="landing-status">{status === 'online' ? 'CONNECTED' : status === 'connecting' ? 'CONNECTING…' : status === 'idle' ? 'LOCAL' : status.toUpperCase()}</p>
      </div>
    </main>
  )
}
