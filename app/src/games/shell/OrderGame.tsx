import { useState } from 'react'
import type { Stars } from '../../types'
import { useT } from '../../i18n'
import { useZuzuCompanion } from '../../state/zuzuCompanion'
import { play } from '../../sound'
import { haptic } from '../../haptics'

export type Step = { id: string; label: string; art: string }

export function OrderGame({
  steps,
  running,
  onDone,
  onFeedback,
}: {
  steps: Step[]
  running: boolean
  onDone: (stars: Stars) => void
  onFeedback?: (ok: boolean) => void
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
    <div className="stack">
      <p className="tiny">{t('order_hint')}</p>
      <div className="stack">
        {placed.map((item, index) => (
          <button
            key={steps[index]?.id ?? index}
            type="button"
            className={`step-card${popSlot === index ? ' step-card--pop' : ''}${item && item.id === steps[index]?.id ? ' step-card--good' : ''}${item && item.id !== steps[index]?.id ? ' step-card--maybe' : ''}`}
            onDragOver={(event) => event.preventDefault()}
            onDrop={() => { if (drag) place(drag, index) }}
            onClick={() => { if (drag) place(drag, index) }}
          >
            {index + 1}. {item ? `${item.art} ${item.label}` : t('drop_here')}
          </button>
        ))}
      </div>
      <div className="grid-2">
        {bank.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`option option-press${drag === item.id ? ' selected' : ''}`}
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
            {item.art} {item.label}
          </button>
        ))}
      </div>
      <p className="tiny">{moves}</p>
    </div>
  )
}
