import { useState } from 'react'
import type { Stars } from '../../types'
import { useT } from '../../i18n'
import { useZuzuCompanion } from '../../state/zuzuCompanion'
import { play } from '../../sound'
import { haptic } from '../../haptics'
import { AmbientFx } from './AmbientFx'

export type Step = { id: string; label: string; art: string }

export function OrderGame({
  steps,
  running,
  onDone,
  onFeedback,
  theme = 'water',
}: {
  steps: Step[]
  running: boolean
  onDone: (stars: Stars) => void
  onFeedback?: (ok: boolean) => void
  theme?: 'water' | 'prayer'
}) {
  const { t } = useT()
  const reactZuzu = useZuzuCompanion((state) => state.react)
  const [bank, setBank] = useState(() => [...steps].sort(() => Math.random() - 0.5))
  const [placed, setPlaced] = useState<(Step | null)[]>(() => steps.map(() => null))
  const [drag, setDrag] = useState<string | null>(null)
  const [moves, setMoves] = useState(0)
  const [popSlot, setPopSlot] = useState<number | null>(null)

  function place(id: string, slot: number) {
    if (!running) return
    const step = bank.find((item) => item.id === id) ?? placed.find((item) => item?.id === id)
    if (!step) return
    setMoves((value) => value + 1)
    setBank((list) => list.filter((item) => item.id !== id))
    setPopSlot(slot)
    window.setTimeout(() => setPopSlot(null), 400)
    const expected = steps[slot]?.id === id
    if (expected) {
      onFeedback?.(true)
      play('success')
      haptic(8)
      reactZuzu('point')
    } else {
      onFeedback?.(false)
      play('tap')
      reactZuzu('think')
    }
    setPlaced((list) => {
      const next = list.map((item) => (item?.id === id ? null : item))
      next[slot] = step
      if (next.every(Boolean)) {
        const correct = next.filter((item, index) => item?.id === steps[index]?.id).length
        const ratio = correct / steps.length
        window.setTimeout(() => onDone(ratio === 1 ? 3 : ratio >= 0.7 ? 2 : ratio >= 0.4 ? 1 : 0), 280)
      }
      return next
    })
  }

  return (
    <div className={`stack order-game order-game--${theme}`}>
      <AmbientFx theme={theme} />
      <p className="tiny">{t('order_hint')}</p>
      <div className="stack order-slots">
        {placed.map((item, index) => (
          <button
            key={steps[index]?.id ?? index}
            type="button"
            className={`step-card step-card--${theme}${popSlot === index ? ' step-card--pop' : ''}${item && item.id === steps[index]?.id ? ' step-card--good' : ''}${item && item.id !== steps[index]?.id ? ' step-card--maybe' : ''}${!item ? ' step-card--empty' : ''}`}
            onDragOver={(event) => event.preventDefault()}
            onDrop={() => { if (drag) place(drag, index) }}
            onClick={() => { if (drag) place(drag, index) }}
          >
            <span className="step-card-glow" aria-hidden />
            <span className="step-card-num">{index + 1}</span>
            {item ? (
              <span className="step-card-art game-float" style={{ animationDelay: `${index * 0.08}s` }}>
                {item.art}
              </span>
            ) : (
              <span className="step-card-drop">{t('drop_here')}</span>
            )}
            {item ? <span className="step-card-label">{item.label}</span> : null}
          </button>
        ))}
      </div>
      <div className="grid-2 order-bank">
        {bank.map((item, index) => (
          <button
            key={item.id}
            type="button"
            className={`option option-press order-chip order-chip--${theme}${drag === item.id ? ' selected' : ''}`}
            style={{ animationDelay: `${index * 0.1}s` }}
            draggable
            onDragStart={() => {
              setDrag(item.id)
              reactZuzu('point')
            }}
            onClick={() => {
              setDrag(item.id)
              reactZuzu('point')
            }}
          >
            <span className="order-chip-art game-wiggle" style={{ animationDelay: `${index * 0.15}s` }}>{item.art}</span>
            {item.label}
          </button>
        ))}
      </div>
      <p className="tiny">{moves}</p>
    </div>
  )
}
