import { useState } from 'react'

const CARDS: readonly { readonly title: string; readonly body: string; readonly art: 'sides' | 'minority' | 'risk' | 'powers' }[] = [
  {
    title: 'Pick a side. In secret.',
    body: 'Each round, all nine players pick side A or side B. Nobody sees your pick.',
    art: 'sides',
  },
  {
    title: 'The smaller side wins.',
    body: 'When the picks are revealed, the side with FEWER players wins the round. That is the whole game.',
    art: 'minority',
  },
  {
    title: 'Risk tokens to score.',
    body: 'Risk 0–3 tokens each round. Land in the minority and the risk pays back double as score.',
    art: 'risk',
  },
  {
    title: 'Two one-time powers.',
    body: 'HIDE keeps your side secret after the reveal. SWITCH flips your side at the last moment. One use each, all match.',
    art: 'powers',
  },
]

export function Primer({ onClose }: { readonly onClose: () => void }): React.JSX.Element {
  const [index, setIndex] = useState(0)
  const card = CARDS[index] ?? CARDS[0]!
  const last = index === CARDS.length - 1

  return (
    <div className="primer-scrim" role="dialog" aria-modal="true" aria-label="How Minority Rule works">
      <div className="primer-card">
        <PrimerArt kind={card.art} />
        <span className="primer-step">{index + 1} / {CARDS.length}</span>
        <h2>{card.title}</h2>
        <p>{card.body}</p>
        <div className="primer-actions">
          <button type="button" className="primer-skip" onClick={onClose}>SKIP</button>
          <button
            type="button"
            className="primer-next"
            data-testid="primer-next"
            onClick={() => (last ? onClose() : setIndex(index + 1))}
          >
            {last ? "LET'S PLAY →" : 'NEXT →'}
          </button>
        </div>
      </div>
    </div>
  )
}

function PrimerArt({ kind }: { readonly kind: 'sides' | 'minority' | 'risk' | 'powers' }): React.JSX.Element {
  switch (kind) {
    case 'sides':
      return (
        <div className="primer-art" aria-hidden="true">
          <span className="primer-letter primer-a">A</span>
          <span className="primer-vs">or</span>
          <span className="primer-letter primer-b">B</span>
        </div>
      )
    case 'minority':
      return (
        <div className="primer-art" aria-hidden="true">
          <span className="primer-crowd">●●●●●●</span>
          <span className="primer-vs">loses to</span>
          <span className="primer-crowd primer-few">●●●</span>
        </div>
      )
    case 'risk':
      return (
        <div className="primer-art" aria-hidden="true">
          <span className="primer-risk">2</span>
          <span className="primer-vs">→</span>
          <span className="primer-risk primer-payout">+4</span>
        </div>
      )
    case 'powers':
      return (
        <div className="primer-art" aria-hidden="true">
          <span className="primer-power">HIDE</span>
          <span className="primer-power primer-power-b">SWITCH</span>
        </div>
      )
  }
}
