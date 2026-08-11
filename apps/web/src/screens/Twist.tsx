import { countsFor, finalTallyFor, minorityFor } from '../game'
import { SealedPanel } from '../components/ChoiceControls'
import type { ScreenProps } from './types'

export function Twist({ state, actions }: ScreenProps): React.JSX.Element {
  const tally = finalTallyFor(state)
  const projected = minorityFor(tally)
  const pending = state.self.pending.switch !== null
  const available = state.self.abilities.switch.status === 'available'

  if (pending) {
    return (
      <section className="play-screen" aria-labelledby="twist-title">
        <h1 id="twist-title" className="sr-only">The twist — sealed</h1>
        <SealedPanel count={countsFor(state, 'switch')} note="All switches land at once. Then the round resolves." />
      </section>
    )
  }

  return (
    <section className="play-screen twist-screen" aria-labelledby="twist-title">
      <div className="twist-count" aria-label={tally === undefined ? 'Count unavailable' : `The count so far: A ${tally.A}, B ${tally.B}`}>
        <span className="twist-side ink-a"><strong>{tally?.A ?? '—'}</strong><small>A</small></span>
        <span className="twist-colon">:</span>
        <span className="twist-side ink-b"><strong>{tally?.B ?? '—'}</strong><small>B</small></span>
      </div>
      <p className="twist-caption">the count so far — before any switches</p>
      {projected === null ? null : (
        <p className="twist-minority">Right now, <strong className={projected === 'A' ? 'ink-a' : 'ink-b'}>{projected}</strong> is the minority.</p>
      )}

      <h1 id="twist-title" className="question">Stay,<br /><em>or switch?</em></h1>

      <div className="twist-choice" role="group" aria-label="Stay or switch">
        <button
          type="button"
          className={`twist-button ${!actions.useSwitch ? 'is-selected' : ''}`}
          onClick={() => actions.onUseSwitch(false)}
        >
          <strong>STAY</strong>
          <span>keep your side</span>
        </button>
        <button
          type="button"
          className={`twist-button twist-button-switch ${actions.useSwitch ? 'is-selected' : ''}`}
          disabled={!available && !actions.useSwitch}
          onClick={() => actions.onUseSwitch(true)}
        >
          <strong>SWITCH</strong>
          <span>{available || actions.useSwitch ? 'flips your side · one use' : 'spent'}</span>
        </button>
      </div>

      <button
        className="big-action"
        type="button"
        data-testid="lock-twist"
        onClick={() => actions.onSend({ name: 'switch.submit', payload: { useSwitch: actions.useSwitch } })}
      >
        LOCK IT →
      </button>
      {actions.actionError ? <p className="form-error" role="alert">{actions.actionError}</p> : null}
    </section>
  )
}
