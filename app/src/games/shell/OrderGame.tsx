import { useState } from 'react'
import type { Stars } from '../../types'
import { useT } from '../../i18n'

export type Step = { id: string; label: string; art: string }

export function OrderGame({ steps, running, onDone }: { steps: Step[]; running: boolean; onDone: (stars: Stars) => void }) {
  const { t } = useT()
  const [bank, setBank] = useState(() => [...steps].sort(() => Math.random() - 0.5))
  const [placed, setPlaced] = useState<(Step | null)[]>(() => steps.map(() => null))
  const [drag, setDrag] = useState<string | null>(null)
  const [moves, setMoves] = useState(0)

  function place(id: string, slot: number) {
    if (!running) return
    const step = bank.find((item) => item.id === id) ?? placed.find((item) => item?.id === id)
    if (!step) return
    setMoves((value) => value + 1)
    setBank((list) => list.filter((item) => item.id !== id))
    setPlaced((list) => {
      const next = list.map((item) => (item?.id === id ? null : item))
      next[slot] = step
      if (next.every(Boolean)) {
        const correct = next.filter((item, index) => item?.id === steps[index]?.id).length
        const ratio = correct / steps.length
        window.setTimeout(() => onDone(ratio === 1 ? 3 : ratio >= 0.7 ? 2 : ratio >= 0.4 ? 1 : 0), 200)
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
            className="step-card"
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
            className="option"
            draggable
            onDragStart={() => setDrag(item.id)}
            onClick={() => setDrag(item.id)}
          >
            {item.art} {item.label}
          </button>
        ))}
      </div>
      <p className="tiny">{moves}</p>
    </div>
  )
}
