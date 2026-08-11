import type { Tally } from '../protocol'

export function FlipReveal({ tally }: { readonly tally: Tally | undefined }): React.JSX.Element {
  const total = tally === undefined ? 0 : tally.A + tally.B
  const percentA = tally === undefined || total === 0 ? 50 : (tally.A / total) * 100
  const lean = tally === undefined ? null : tally.A === tally.B ? 'SPLIT' : tally.A > tally.B ? 'A' : 'B'

  return (
    <div className="flip-reveal" role="status" aria-label="Forecast reveal">
      <p className="kicker">THE FORECASTS ARE IN</p>
      <h1 className="flip-headline">
        {lean === null ? 'The crowd speaks.' : lean === 'SPLIT' ? (
          <>The crowd is <em>split.</em></>
        ) : (
          <>The crowd leans <em className={lean === 'A' ? 'ink-a' : 'ink-b'}>{lean}.</em></>
        )}
      </h1>
      {tally === undefined ? null : (
        <>
          <div className="flip-counts">
            <span className="ink-a">A {tally.A}</span>
            <span className="ink-b">{tally.B} B</span>
          </div>
          <div className="flip-bar" aria-hidden="true">
            <i style={{ width: `${percentA}%` }} />
          </div>
        </>
      )}
    </div>
  )
}
