import { toWireSide } from '../protocol'
import { countsFor, forecastTallyFor } from '../game'
import { CoachLine, SealedPanel, SideButtons } from '../components/ChoiceControls'
import type { ScreenProps } from './types'

export function Commit({ state, actions }: ScreenProps): React.JSX.Element {
  const count = countsFor(state, 'final')
  const pending = state.self.pending.final !== null
  const firstRound = state.public.resolvedHistory.length === 0
  const tally = forecastTallyFor(state)
  const hideAvailable = state.self.abilities.hide.status === 'available'
  const risk = state.self.pending.forecast?.wager ?? actions.wager

  if (pending) {
    return (
      <section className="play-screen" aria-labelledby="commit-title">
        <h1 id="commit-title" className="sr-only">Commit — sealed</h1>
        <SealedPanel count={count} note={`Your risk this round: ${risk} ${risk === 1 ? 'token' : 'tokens'}.`} />
      </section>
    )
  }

  return (
    <section className="play-screen" aria-labelledby="commit-title">
      {tally === undefined ? null : (
        <p className="context-strip">
          Crowd leaned <strong className="ink-a">A {tally.A}</strong> : <strong className="ink-b">{tally.B} B</strong>
        </p>
      )}
      <h1 id="commit-title" className="question">Now pick your real side.<br /><em>In secret.</em></h1>
      <CoachLine show={firstRound}>Everyone wants the smaller side. Think about what the others will do with the same numbers.</CoachLine>

      <SideButtons selected={actions.finalSide} onSelect={actions.onFinalSide} />

      <button
        type="button"
        className={`hide-toggle ${actions.useHide ? 'is-armed' : ''}`}
        aria-pressed={actions.useHide}
        disabled={!hideAvailable && !actions.useHide}
        onClick={() => actions.onUseHide(!actions.useHide)}
      >
        <strong>HIDE</strong>
        <span>{actions.useHide ? 'Armed — your side stays secret after the reveal.' : hideAvailable ? 'Keep your side secret even after the reveal. One use per match.' : 'Spent this match.'}</span>
      </button>

      <button
        className="big-action"
        type="button"
        data-testid="lock-commit"
        onClick={() => actions.onSend({ name: 'final.submit', payload: { side: toWireSide(actions.finalSide), useHide: actions.useHide } })}
      >
        SEAL IT →
      </button>
      {actions.actionError ? <p className="form-error" role="alert">{actions.actionError}</p> : null}
    </section>
  )
}
