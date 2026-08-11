import type { DisplaySide, SubmissionCount } from '../protocol'

export function Readiness({ label, count, accent }: {
  readonly label: string
  readonly count: SubmissionCount
  readonly accent: 'blue' | 'red' | 'ink'
}): React.JSX.Element {
  const percent = count.eligible === 0 ? 0 : Math.min(100, (count.submitted / count.eligible) * 100)
  return (
    <div className="readiness-block">
      <div className="readiness-label">
        <span>{label}</span>
        <strong>{String(count.submitted).padStart(2, '0')} / {String(count.eligible).padStart(2, '0')}</strong>
      </div>
      <div className={`readiness-track readiness-${accent}`}>
        <div className="ruler-ticks" aria-hidden="true" />
        <i style={{ width: `${percent}%` }} />
        <b className="ruler-marker" style={{ left: `${percent}%` }} aria-hidden="true" />
      </div>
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
  const marker = (Math.min(value, upperBound) / 3) * 100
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
      <div className="wager-rule" aria-hidden="true">
        <div className="ruler-ticks" />
        <i style={{ left: `${marker}%` }} />
      </div>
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
  const title = kind === 'hide' ? 'HIDE' : 'SWITCH'
  const detail = kind === 'hide'
    ? armed ? 'SIDE REDACTED AT REVEAL' : available ? 'ONE USE · REDACT SIDE' : 'SPENT THIS MATCH'
    : armed ? 'ROUTE FLIP ARMED' : available ? 'ONE USE · FLIP SIDE' : 'SPENT THIS MATCH'
  return (
    <button
      type="button"
      className={`ability-button ability-button-${kind} ${armed ? 'is-armed' : ''}`}
      aria-pressed={armed}
      disabled={!available && !armed}
      onClick={onClick}
    >
      <strong>{title}</strong>
      <span>{detail}</span>
      <em>{armed ? 'ARMED' : available ? 'READY' : 'SPENT'}</em>
    </button>
  )
}
