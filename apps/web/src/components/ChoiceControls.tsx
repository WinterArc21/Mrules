import type { DisplaySide, SubmissionCount } from '../protocol'

export function Readiness({ label, count, accent }: {
  readonly label: string
  readonly count: SubmissionCount
  readonly accent: 'blue' | 'red' | 'acid'
}): React.JSX.Element {
  const percent = count.eligible === 0 ? 0 : Math.min(100, (count.submitted / count.eligible) * 100)
  return (
    <div className="readiness-block">
      <div className="readiness-label"><span>{label}</span><strong>{String(count.submitted).padStart(2, '0')} / {String(count.eligible).padStart(2, '0')}</strong></div>
      <div className={`readiness-track readiness-${accent}`}><i style={{ width: `${percent}%` }} /></div>
    </div>
  )
}

export function SideChoice({ side, selected, label, onClick }: {
  readonly side: DisplaySide
  readonly selected: boolean
  readonly label: string
  readonly onClick: () => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      className={`side-choice side-choice-${side.toLowerCase()} ${selected ? 'is-selected' : ''}`}
      aria-pressed={selected}
      onClick={onClick}
    >
      <strong>{side}</strong>
      <span>{label}</span>
    </button>
  )
}

export function WagerControl({ value, maximum, onChange, disabled = false, label = 'WAGER' }: {
  readonly value: number
  readonly maximum: number
  readonly onChange: (value: number) => void
  readonly disabled?: boolean
  readonly label?: string
}): React.JSX.Element {
  const upperBound = Math.max(0, Math.min(3, Math.trunc(maximum)))
  return (
    <fieldset className="wager-control" disabled={disabled}>
      <legend>{label} / MAX {upperBound}</legend>
      <div className="wager-options" role="group" aria-label={`${label} from zero to ${upperBound}`}>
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
      <div className="wager-rule" aria-hidden="true"><i style={{ left: `${(Math.min(value, upperBound) / 3) * 100}%` }} /></div>
      <div className="wager-meta"><span>ZERO RISK</span><span>{upperBound} TOKENS MAX</span></div>
    </fieldset>
  )
}

export function AbilityButton({ kind, available, armed, onClick }: {
  readonly kind: 'hide' | 'switch'
  readonly available: boolean
  readonly armed: boolean
  readonly onClick: () => void
}): React.JSX.Element {
  const label = kind === 'hide' ? 'HIDE SIDE' : 'SWITCH SIDE'
  return (
    <button
      type="button"
      className={`ability-button ability-button-${kind} ${armed ? 'is-armed' : ''}`}
      aria-pressed={armed}
      disabled={!available && !armed}
      onClick={onClick}
    >
      <span><i className={`ability-glyph glyph-${kind}`} aria-hidden="true" /> {label}</span>
      <strong>{armed ? 'ARMED' : available ? 'ONE USE' : 'SPENT'}</strong>
    </button>
  )
}
