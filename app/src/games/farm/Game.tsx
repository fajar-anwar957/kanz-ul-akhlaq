import { useEffect, useState } from 'react'
import { GameShell } from '../shell/GameShell'
import { AmbientFx } from '../shell/AmbientFx'
import { useT } from '../../i18n'
import type { Stars } from '../../types'

const ANIMALS = [
  { id: 'goat', food: 'grass', emoji: '🐐' },
  { id: 'hens', food: 'grain', emoji: '🐔' },
  { id: 'calf', food: 'water', emoji: '🐄' },
  { id: 'billu', food: 'fish', emoji: '🐱' },
]

export function FarmGame() {
  const { t } = useT()
  return (
    <GameShell gameId="farm" title={t('game_farm')} rules={t('rules_farm')} seconds={80}>
      {(api) => (
        <Farm
          seconds={api.difficulty === 1 ? 28 : api.difficulty === 2 ? 20 : 14}
          running={api.running}
          onDone={api.finish}
          onFeedback={api.feedback}
        />
      )}
    </GameShell>
  )
}

function Farm({
  seconds,
  running,
  onDone,
  onFeedback,
}: {
  seconds: number
  running: boolean
  onDone: (stars: Stars) => void
  onFeedback: (ok: boolean) => void
}) {
  const { t } = useT()
  const [left, setLeft] = useState<Record<string, number>>(() => Object.fromEntries(ANIMALS.map((item) => [item.id, seconds])))
  const [happy, setHappy] = useState<string[]>([])
  const [drag, setDrag] = useState<string | null>(null)
  const [celebrate, setCelebrate] = useState<string | null>(null)

  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => {
      setLeft((current) => {
        const next = { ...current }
        ANIMALS.forEach((item) => {
          if (!happy.includes(item.id)) next[item.id] = Math.max(0, (next[item.id] ?? 0) - 1)
        })
        return next
      })
    }, 1000)
    return () => window.clearInterval(id)
  }, [running, happy])

  useEffect(() => {
    if (happy.length === ANIMALS.length) onDone(3)
    else if (ANIMALS.every((item) => happy.includes(item.id) || (left[item.id] ?? 0) === 0) && ANIMALS.some((item) => (left[item.id] ?? 0) === 0)) {
      const saved = happy.length
      onDone(saved >= 3 ? 2 : saved >= 2 ? 1 : 0)
    }
  }, [happy, left, onDone])

  function drop(id: string) {
    const animal = ANIMALS.find((item) => item.id === id)
    if (!animal || !drag || happy.includes(id)) return
    if (drag === animal.food) {
      onFeedback(true)
      setHappy((list) => [...list, id])
      setCelebrate(id)
      window.setTimeout(() => setCelebrate(null), 800)
    } else {
      onFeedback(false)
    }
    setDrag(null)
  }

  return (
    <div className="stack farm-stage">
      <AmbientFx theme="farm" />
      <div className="grid-2">
        {ANIMALS.map((item, index) => {
          const hungry = !happy.includes(item.id) && (left[item.id] ?? 0) <= Math.max(5, seconds * 0.35)
          const isHappy = happy.includes(item.id)
          return (
            <button
              key={item.id}
              type="button"
              className={`option option-press farm-animal${isHappy ? ' farm-animal--happy' : ''}${drag ? ' farm-animal--ready' : ''}${hungry ? ' farm-animal--hungry' : ''}`}
              style={{ animationDelay: `${index * 0.14}s` }}
              onDragOver={(event) => event.preventDefault()}
              onDrop={() => drop(item.id)}
              onClick={() => drop(item.id)}
            >
              <span className={`farm-animal-emoji${isHappy ? ' game-bounce' : ' game-wiggle'}`} aria-hidden>
                {item.emoji}
              </span>
              <span className="farm-animal-label">
                {t(`${item.id}_name`)} {isHappy ? '✓' : `${left[item.id] ?? 0}s`}
              </span>
              {celebrate === item.id ? (
                <span className="farm-celebrate" aria-hidden>
                  <i>❤️</i><i>✨</i><i>💛</i><i>⭐</i>
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
      <div className="grid-2">
        {['grass', 'grain', 'water', 'fish'].map((food, index) => (
          <button
            key={food}
            type="button"
            className={`option option-press farm-food game-float${drag === food ? ' selected' : ''}`}
            style={{ animationDelay: `${index * 0.1}s` }}
            draggable
            onDragStart={() => setDrag(food)}
            onClick={() => setDrag(food)}
          >
            {t(`food_${food}`)}
          </button>
        ))}
      </div>
    </div>
  )
}
