import { HistoryMatrix } from '../components/HistoryMatrix'
import { StandingsTable } from '../components/StandingsTable'
import type { ScreenProps } from './types'

export function Finale({ state }: ScreenProps): React.JSX.Element {
  return (
    <section className="screen finale-screen" aria-labelledby="finale-title">
      <div className="finale-head">
        <div className="screen-intro">
          <span className="section-kicker">MATCH ARCHIVE / ALL EIGHT ROUNDS</span>
          <h1 id="finale-title">The record<br /><em>is complete.</em></h1>
          <p>Every side is public now. Hidden scarcity keys are restored to the full match replay. Rank breaks ties by remaining tokens.</p>
        </div>
        <div className="finale-stamp">MATCH<br />SEALED</div>
      </div>
      <div className="minority-wins-block finale-wins">MINORITY WINS.</div>
      <div className="finale-grid">
        <StandingsTable state={state} title="FINAL STANDINGS" />
        <HistoryMatrix state={state} revealHidden title="FULL MATCH REPLAY" />
      </div>
      <div className="editors-note">
        <strong>EDITOR&apos;S NOTE</strong>
        <span>Majority is not a requirement. Control is.</span>
      </div>
    </section>
  )
}
