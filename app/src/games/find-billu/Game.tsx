import { useMemo, useState } from 'react'
import { GameShell } from '../shell/GameShell'
import { useT } from '../../i18n'
import type { Stars } from '../../types'

const THINGS = ['📦', '🛋️', '🪴', '📚', '👟', '🫖', '🧺', '🪞', '🎒']

export function FindBilluGame() {
  const { t } = useT()
  return (
    <GameShell gameId="find-billu" title={t('game_find')} rules={t('rules_find')} seconds={70}>
      {(api) => (
        <Board
          count={api.difficulty === 1 ? 4 : api.difficulty === 2 ? 6 : 9}
          running={api.running}
          onDone={api.finish}
          onFeedback={api.feedback}
        />
      )}
    </GameShell>
  )
}

function Board({
  count,
  running,
  onDone,
  onFeedback,
}: {
  count: number
  running: boolean
  onDone: (stars: Stars) => void
  onFeedback: (ok: boolean) => void
}) {
  const items = useMemo(() => THINGS.slice(0, count), [count])
  const [hide, setHide] = useState(() => Math.floor(Math.random() * count))
  const [wrong, setWrong] = useState(0)
  const [open, setOpen] = useState<number | null>(null)
  const [burst, setBurst] = useState<number | null>(null)

  return (
    <div className="finder">
      {items.map((item, index) => (
        <button
          key={item}
          type="button"
          className={`finder-tile${open === index ? ' finder-tile--open' : ''}${burst === index ? ' finder-tile--found' : ''}${open === index && index !== hide ? ' game-card-shake' : ''}`}
          onClick={() => {
            if (!running) return
            setOpen(index)
            if (index === hide) {
              onFeedback(true)
              setBurst(index)
              onDone(wrong === 0 ? 3 : wrong < 3 ? 2 : 1)
            } else {
              onFeedback(false)
              setWrong((value) => value + 1)
              if (count > 6) setHide(Math.floor(Math.random() * count))
            }
          }}
        >
          {open === index ? (index === hide ? '🐱' : item) : '❓'}
        </button>
      ))}
    </div>
  )
}
