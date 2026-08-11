import { useEffect, useState } from 'react'

import type { PhaseKind } from '../protocol'

const PHASE_SECONDS: Record<PhaseKind, number | null> = {
  lobby: null,
  forecast: 30,
  final: 45,
  switch: 20,
  replay: 12,
  finished: null,
}

function formatSeconds(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
}

export function Countdown({ phaseId, phase }: { readonly phaseId: string; readonly phase: PhaseKind }): React.JSX.Element {
  const duration = PHASE_SECONDS[phase]
  const [remaining, setRemaining] = useState(duration)

  useEffect(() => {
    setRemaining(duration)
    if (duration === null) {
      return undefined
    }

    const timer = window.setInterval(() => {
      setRemaining((current) => current === null ? null : Math.max(0, current - 1))
    }, 1_000)
    return () => window.clearInterval(timer)
  }, [duration, phaseId])

  const untilLabel = phase === 'replay' ? 'UNTIL NEXT' : phase === 'finished' ? 'MATCH END' : 'UNTIL LOCK'

  return (
    <div className="phase-countdown" aria-label={remaining === null ? 'No countdown' : `${formatSeconds(remaining)} remaining`}>
      <strong data-testid="countdown-value">{remaining === null ? '——:——' : formatSeconds(remaining)}</strong>
      <span className="phase-countdown-label">{untilLabel}</span>
    </div>
  )
}
