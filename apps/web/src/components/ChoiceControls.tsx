import type { DisplaySide, SubmissionCount } from '../protocol'

export function SideButtons({ selected, onSelect, labelA, labelB, disabled = false }: {
  readonly selected: DisplaySide
  readonly onSelect: (side: DisplaySide) => void
  readonly labelA?: string
  readonly labelB?: string
  readonly disabled?: boolean
}): React.JSX.Element {
  return (
    <div className="side-buttons" role="group" aria-label="Pick a side">
      <button
        type="button"
        className={`side-button side-button-a ${selected === 'A' ? 'is-selected' : ''}`}
        aria-pressed={selected === 'A'}
        disabled={disabled}
        onClick={() => onSelect('A')}
      >
        <strong>A</strong>
        {labelA === undefined ? null : <span>{labelA}</span>}
      </button>
      <button
        type="button"
        className={`side-button side-button-b ${selected === 'B' ? 'is-selected' : ''}`}
        aria-pressed={selected === 'B'}
        disabled={disabled}
        onClick={() => onSelect('B')}
      >
        <strong>B</strong>
        {labelB === undefined ? null : <span>{labelB}</span>}
      </button>
    </div>
  )
}

export function RiskRow({ value, maximum, onChange }: {
  readonly value: number
  readonly maximum: number
  readonly onChange: (value: number) => void
}): React.JSX.Element {
  const upperBound = Math.max(0, Math.min(3, Math.trunc(maximum)))
  return (
    <div className="risk-row">
      <div className="risk-head">
        <span>RISK</span>
        <small>lands in the minority → pays back double as score</small>
      </div>
      <div className="risk-options" role="group" aria-label={`Risk zero to ${upperBound} tokens`}>
        {[0, 1, 2, 3].map((tick) => (
          <button
            key={tick}
            type="button"
            className={value === tick ? 'is-selected' : ''}
            aria-pressed={value === tick}
            disabled={tick > upperBound}
            onClick={() => onChange(tick)}
          >
            {tick}
          </button>
        ))}
      </div>
    </div>
  )
}

export function SealedPanel({ count, note }: {
  readonly count: SubmissionCount
  readonly note?: string
}): React.JSX.Element {
  const percent = count.eligible === 0 ? 0 : Math.min(100, (count.submitted / count.eligible) * 100)
  return (
    <div className="sealed-panel" role="status">
      <span className="sealed-stamp">SEALED</span>
      <h2>Locked in.</h2>
      <p>{count.submitted} of {count.eligible} players are in.</p>
      <div className="sealed-progress" aria-hidden="true"><i style={{ width: `${percent}%` }} /></div>
      {note === undefined ? null : <p className="sealed-note">{note}</p>}
    </div>
  )
}

export function CoachLine({ show, children }: {
  readonly show: boolean
  readonly children: React.ReactNode
}): React.JSX.Element | null {
  if (!show) {
    return null
  }
  return <p className="coach-line">{children}</p>
}
