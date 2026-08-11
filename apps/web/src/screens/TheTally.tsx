import { finalTallyFor, minorityFor } from '../game'
import type { ScreenProps } from './types'

export function TheTally({ state, actions }: ScreenProps): React.JSX.Element {
  const tally = finalTallyFor(state)
  const projected = minorityFor(tally)
  const pending = state.self.pending.switch !== null
  const available = state.self.abilities.switch.status === 'available'
  return (
    <section className="screen tally-screen" aria-labelledby="tally-title">
      <div className="tally-intro">
        <span className="section-kicker">ROUND {state.public.currentRound?.round ?? 1} / PRE-SWITCH</span>
        <h1 id="tally-title">The tally<br /><em>is on the wire.</em></h1>
        <p>Counts only. No identities. The pre-Switch count is the last public fact before every route resolves.</p>
      </div>
      <div className="giant-tally" aria-label={tally === undefined ? 'Pre-switch tally unavailable' : `Pre-switch tally A ${tally.A}, B ${tally.B}`}>
        <div className="giant-side giant-side-a">
          <span className="giant-label">A</span>
          <strong className="halftone-number">{tally?.A ?? '—'}</strong>
          <small>PRE-SWITCH COUNT</small>
        </div>
        <div className="giant-colon" aria-hidden="true">:</div>
        <div className="giant-side giant-side-b">
          <span className="giant-label">B</span>
          <strong className="halftone-number">{tally?.B ?? '—'}</strong>
          <small>PRE-SWITCH COUNT</small>
        </div>
      </div>
      <div className="projected-minority">
        <span className="section-kicker">PROJECTED MINORITY</span>
        <strong className={projected === 'A' ? 'side-a-ink' : projected === 'B' ? 'side-b-ink' : ''}>{projected ?? 'WAITING FOR COUNT'}</strong>
        <span>{projected === null ? 'The tally has not arrived.' : `Side ${projected} is currently the smaller field.`}</span>
      </div>
      <div className="tally-decision" role="group" aria-label="Switch decision">
        <button type="button" className={`decision-button hold-button ${!actions.useSwitch ? 'is-selected' : ''}`} disabled={pending} onClick={() => actions.onUseSwitch(false)}>
          <span>HOLD</span>
          <small>KEEP YOUR SIDE</small>
        </button>
        <button type="button" className={`decision-button switch-button ability-button-switch ${actions.useSwitch ? 'is-selected' : ''}`} disabled={pending || !available} onClick={() => actions.onUseSwitch(true)}>
          <span>SWITCH</span>
          <small>ONE USE / {available ? 'AVAILABLE' : 'SPENT'}</small>
        </button>
      </div>
      <button className="action-button action-primary tally-lock" type="button" disabled={pending} onClick={() => actions.onSend({ name: 'switch.submit', payload: { useSwitch: actions.useSwitch } })}>
        <span>{pending ? 'ROUTE SEALED' : 'LOCK DECISION'}</span><span aria-hidden="true">→</span>
      </button>
      {actions.actionError ? <p className="action-error" role="alert">{actions.actionError}</p> : null}
      <div className="minority-wins-block">MINORITY WINS.</div>
    </section>
  )
}
