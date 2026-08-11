import { toWireSide } from '../protocol'
import { countsFor } from '../game'
import { CoachLine, RiskRow, SealedPanel, SideButtons } from '../components/ChoiceControls'
import type { ScreenProps } from './types'

export function Read({ state, actions }: ScreenProps): React.JSX.Element {
  const count = countsFor(state, 'forecast')
  const pending = state.self.pending.forecast !== null
  const round = state.public.currentRound?.round ?? 1
  const firstRound = state.public.resolvedHistory.length === 0
  const finalRound = round === 8

  if (pending) {
    return (
      <section className="play-screen" aria-labelledby="read-title">
        <h1 id="read-title" className="sr-only">Read the room — sealed</h1>
        <SealedPanel count={count} note="Everyone reveals together. No partial reveals." />
      </section>
    )
  }

  return (
    <section className="play-screen" aria-labelledby="read-title">
      {finalRound ? <div className="final-round-banner">FINAL ROUND — last chance to spend what you saved.</div> : null}
      <h1 id="read-title" className="question">Which side will<br /><em>the crowd pick?</em></h1>
      <CoachLine show={firstRound}>This is a public prediction. Everyone sees it in a moment.</CoachLine>

      <SideButtons selected={actions.forecastSide} onSelect={actions.onForecastSide} />
      <RiskRow value={actions.wager} maximum={state.self.tokens} onChange={actions.onWager} />

      <button
        className="big-action"
        type="button"
        data-testid="lock-read"
        onClick={() => actions.onSend({ name: 'forecast.submit', payload: { side: toWireSide(actions.forecastSide), wager: actions.wager } })}
      >
        LOCK IT →
      </button>
      {actions.actionError ? <p className="form-error" role="alert">{actions.actionError}</p> : null}
    </section>
  )
}
