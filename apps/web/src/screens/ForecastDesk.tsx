import { countsFor, forecastTallyFor } from '../game'
import { Readiness, SideChoice, WagerControl } from '../components/ChoiceControls'
import { toWireSide } from '../protocol'
import type { ScreenProps } from './types'

export function ForecastDesk({ state, actions }: ScreenProps): React.JSX.Element {
  const count = countsFor(state, 'forecast')
  const pending = state.self.pending.forecast !== null
  const tally = forecastTallyFor(state)
  return (
    <section className="screen forecast-screen" aria-labelledby="forecast-title">
      <div className="forecast-main">
        <div className="screen-intro forecast-intro">
          <span className="section-kicker">ROUND {state.public.currentRound?.round ?? 1} / FIRST READ</span>
          <h1 id="forecast-title">Which side<br /><em>wins?</em></h1>
          <p>Make the public call. Forecasts stay sealed until all nine seats have submitted or the desk closes.</p>
        </div>
        {pending ? (
          <WaitingForForecast count={count} side={actions.forecastSide} />
        ) : (
          <div className="forecast-choice-area">
            <div className="side-choice-grid" role="group" aria-label="Forecast side">
              <SideChoice side="A" selected={actions.forecastSide === 'A'} label="YES / SIDE A" onClick={() => actions.onForecastSide('A')} />
              <SideChoice side="B" selected={actions.forecastSide === 'B'} label="NO / SIDE B" onClick={() => actions.onForecastSide('B')} />
            </div>
            <WagerControl value={actions.wager} maximum={state.self.tokens} onChange={actions.onWager} label="ROUND WAGER" />
            <Readiness label="FORECASTS IN" count={count} accent="blue" />
            <button className="action-button action-primary forecast-submit" type="button" onClick={() => actions.onSend({ name: 'forecast.submit', payload: { side: toWireSide(actions.forecastSide), wager: actions.wager } })}>
              <span>SUBMIT FORECAST</span><span aria-hidden="true">→</span>
            </button>
            {actions.actionError ? <p className="action-error" role="alert">{actions.actionError}</p> : null}
          </div>
        )}
      </div>
      <aside className="forecast-side-note">
        <div className="desk-card">
          <span className="section-kicker">FORECAST DESK</span>
          <strong>{pending ? 'SIGNAL SEALED' : 'ONE QUESTION'}</strong>
          <span className="desk-rule" aria-hidden="true" />
          {pending ? <p>Waiting for the field. You cannot see a partial reveal.</p> : <p>Choose A or B. Your wager is set with this forecast and carried into the War Room.</p>}
        </div>
        {tally !== undefined ? <ForecastTally tally={tally} /> : <div className="desk-footnote">NO PARTIAL FORECAST REVEALS</div>}
        <div className="minority-wins-block inline">MINORITY WINS.</div>
      </aside>
    </section>
  )
}

function WaitingForForecast({ count, side }: { readonly count: ReturnType<typeof countsFor>; readonly side: 'A' | 'B' }): React.JSX.Element {
  return (
    <div className="forecast-waiting" role="status">
      <span className="waiting-stamp">FORECAST SEALED</span>
      <strong className={`waiting-side side-${side.toLowerCase()}`}>{side}</strong>
      <h2>Stand by.<br /><em>The field is still writing.</em></h2>
      <Readiness label="SUBMISSIONS" count={count} accent="blue" />
      <p>{count.submitted} of {count.eligible} forecasts in. No seat sees a partial tally.</p>
    </div>
  )
}

function ForecastTally({ tally }: { readonly tally: { readonly A: number; readonly B: number } }): React.JSX.Element {
  return (
    <div className="forecast-tally" aria-label={`Forecast tally A ${tally.A}, B ${tally.B}`}>
      <span className="section-kicker">REVEALED FORECAST</span>
      <div className="tally-pair">
        <strong className="side-a-ink">A {tally.A}</strong>
        <strong className="side-b-ink">B {tally.B}</strong>
      </div>
    </div>
  )
}
