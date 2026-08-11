import { toWireSide } from '../protocol'
import { countsFor, forecastTallyFor } from '../game'
import { AbilityButton, Readiness, SideChoice, WagerControl } from '../components/ChoiceControls'
import { HistoryMatrix } from '../components/HistoryMatrix'
import type { ScreenProps } from './types'

export function WarRoom({ state, actions }: ScreenProps): React.JSX.Element {
  const forecast = forecastTallyFor(state)
  const count = countsFor(state, 'final')
  const pending = state.self.pending.final !== null
  const hideAvailable = state.self.abilities.hide.status === 'available'
  const wager = state.self.pending.forecast?.wager ?? actions.wager
  return (
    <section className="screen war-room-screen" aria-labelledby="war-room-title">
      <div className="war-room-head">
        <div className="screen-intro">
          <span className="section-kicker">ROUND {state.public.currentRound?.round ?? 1} / PRIVATE FINAL</span>
          <h1 id="war-room-title">Think<br /><em>against the room.</em></h1>
          <p>The forecast is public now. Your final side, wager, and Hide decision stay private until the lock.</p>
        </div>
        <ForecastSummary tally={forecast} />
      </div>
      <div className="war-room-body">
        <div className="war-history"><HistoryMatrix state={state} title="ROUND TRACES / WHAT THE FIELD HAS DONE" /></div>
        <aside className="war-controls" aria-label="War Room controls">
          <div className="control-heading"><span className="section-kicker">YOUR FINAL</span><strong>{pending ? 'SEALED' : 'UNSEEN'}</strong></div>
          <Readiness label="FINAL LOCKS" count={count} accent="red" />
          <div className="final-side-choice" role="group" aria-label="Final side">
            <SideChoice side="A" selected={actions.finalSide === 'A'} label="FINAL A" onClick={() => actions.onFinalSide('A')} />
            <SideChoice side="B" selected={actions.finalSide === 'B'} label="FINAL B" onClick={() => actions.onFinalSide('B')} />
          </div>
          <div className="war-wager-note"><span>WAGER CARRIED FROM FORECAST</span><strong>{wager} TOKENS</strong></div>
          <WagerControl value={wager} maximum={state.self.tokens} onChange={() => undefined} disabled label="WAGER / SEALED" />
          <AbilityButton kind="hide" available={hideAvailable} armed={actions.useHide} onClick={() => actions.onUseHide(!actions.useHide)} />
          <button className="action-button action-primary full-width" type="button" disabled={pending} onClick={() => actions.onSend({ name: 'final.submit', payload: { side: toWireSide(actions.finalSide), useHide: actions.useHide } })}>
            <span>{pending ? 'FINAL SEALED' : 'LOCK FINAL SIDE'}</span><span aria-hidden="true">→</span>
          </button>
          {actions.actionError ? <p className="action-error" role="alert">{actions.actionError}</p> : null}
          <p className="private-note">PRIVATE UNTIL RESOLUTION</p>
          <div className="editors-note compact">
            <strong>EDITOR&apos;S NOTE</strong>
            <span>Majority is not a requirement. Control is.</span>
          </div>
        </aside>
      </div>
    </section>
  )
}

function ForecastSummary({ tally }: { readonly tally: { readonly A: number; readonly B: number } | undefined }): React.JSX.Element {
  return (
    <div className="forecast-summary" aria-label={tally === undefined ? 'Forecast tally pending' : `Forecast tally A ${tally.A}, B ${tally.B}`}>
      <span className="section-kicker">FORECAST TALLY / REVEALED</span>
      {tally === undefined ? (
        <strong className="summary-pending">WAITING</strong>
      ) : (
        <div className="summary-counts">
          <div className="summary-block side-a-block"><span>A</span><b>{tally.A}</b></div>
          <div className="summary-block side-b-block"><span>B</span><b>{tally.B}</b></div>
        </div>
      )}
      <span className="summary-caption">THE CROWD&apos;S LAST PUBLIC READ</span>
    </div>
  )
}
