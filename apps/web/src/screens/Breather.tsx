import { DemoClient } from '../demo'
import { Countdown } from '../components/Countdown'
import { StandingsTable } from '../components/StandingsTable'
import { latestHistory, TOTAL_ROUNDS } from '../game'
import type { GameScreenProps } from './types'

const TIPS: readonly string[] = [
  'Everyone saw that tally. Expect switches.',
  'A zero risk is free information for the table.',
  'The obvious minority is rarely the real one.',
  'Save SWITCH for a round with a big risk on it.',
  'Watch who never risks — they move late.',
]

export function Breather({ state, actions, demoMode }: GameScreenProps): React.JSX.Element {
  const resolved = state.public.resolvedHistory.length
  const nextRound = Math.min(resolved + 1, TOTAL_ROUNDS)
  const matchOver = resolved >= TOTAL_ROUNDS
  const tip = TIPS[(latestHistory(state)?.round ?? 1) % TIPS.length] ?? TIPS[0]!
  const demo = demoMode && actions.client instanceof DemoClient

  return (
    <section className="play-screen breather-screen" aria-labelledby="breather-title">
      <p className="kicker">BETWEEN ROUNDS</p>
      <h1 id="breather-title" className="question">
        {matchOver ? <>That was<br /><em>the last round.</em></> : <>Round {nextRound}<br /><em>is coming.</em></>}
      </h1>

      <div className="breather-timer">
        <Countdown phaseId={`breather-${state.phase.phaseId}`} phase="replay" />
      </div>

      <div className="breather-standings">
        <StandingsTable state={state} title="STANDINGS" />
      </div>

      <p className="breather-tip"><strong>TIP</strong> {tip}</p>

      {demo ? (
        <button
          className="big-action"
          type="button"
          data-testid="next-round"
          onClick={() => (actions.client as DemoClient).advanceReplay()}
        >
          {matchOver ? 'SEE THE FINAL RESULT →' : `START ROUND ${nextRound} →`}
        </button>
      ) : (
        <p className="breather-wait">The next round starts on the shared clock.</p>
      )}
    </section>
  )
}
