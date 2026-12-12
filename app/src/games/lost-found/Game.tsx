import { useMemo, useState } from 'react'
import { GameShell } from '../shell/GameShell'
import { AmbientFx } from '../shell/AmbientFx'
import { Button } from '../../design/Button'
import { useT } from '../../i18n'
import type { Stars } from '../../types'

const SCENES = [
  { id: 'scene_room', bg: 'home_room', items: ['👓', '✏️', '👛', '🔑', '📿'] },
  { id: 'scene_kitchen', bg: 'home_kitchen', items: ['🥄', '🥣', '🍞', '🍋', '🫖'] },
  { id: 'scene_class', bg: 'classroom', items: ['📚', '✏️', '📏', '🎒', '🖍️'] },
  { id: 'scene_masjid', bg: 'masjid_courtyard', items: ['📿', '🧢', '📖', '🧴', '🧦'] },
]

export function LostFoundGame() {
  const { t } = useT()
  return (
    <GameShell gameId="lost-found" title={t('game_lost')} rules={t('rules_lost')} seconds={100}>
      {(api) => <Scene easy={api.age === '5-6'} running={api.running} onDone={api.finish} onFeedback={api.feedback} />}
    </GameShell>
  )
}

function Scene({
  easy,
  running,
  onDone,
  onFeedback,
}: {
  easy: boolean
  running: boolean
  onDone: (stars: Stars) => void
  onFeedback: (ok: boolean) => void
}) {
  const { t } = useT()
  const [scene, setScene] = useState(0)
  const [found, setFound] = useState<number[]>([])
  const [hint, setHint] = useState<number | null>(null)
  const [wrong, setWrong] = useState(0)
  const [spark, setSpark] = useState<number | null>(null)
  const current = SCENES[scene]
  const spots = useMemo(() => current.items.map((_, index) => ({
    left: 8 + (index * 17) % 78,
    top: 18 + (index * 23) % 60,
  })), [current])

  function tap(index: number, real: boolean) {
    if (!running) return
    if (!real) {
      onFeedback(false)
      setWrong((value) => value + 1)
      return
    }
    if (found.includes(index)) return
    onFeedback(true)
    setSpark(index)
    window.setTimeout(() => setSpark(null), 700)
    const next = [...found, index]
    setFound(next)
    if (next.length >= 5) {
      if (scene + 1 < SCENES.length && wrong < 8) {
        setScene(scene + 1)
        setFound([])
        setHint(null)
      } else {
        const ratio = 1 - wrong / 12
        onDone(ratio > 0.8 ? 3 : ratio > 0.5 ? 2 : 1)
      }
    }
  }

  return (
    <div className="stack lost-found-stage">
      <AmbientFx theme="room" />
      <p>{t(current.id)} · {found.length}/5</p>
      <div className="game-progress" aria-hidden>
        <span style={{ width: `${(found.length / 5) * 100}%` }} />
      </div>
      <div className="scene-board" style={{ backgroundImage: `url(/scenes/${current.bg}_day.svg)` }}>
        <div className="scene-ambient" aria-hidden>
          <span className="game-float" /><span className="game-float" /><span className="game-float" />
        </div>
        {current.items.map((item, index) => (
          <button
            key={item}
            type="button"
            className={`hot option-press${found.includes(index) ? ' hot--found' : ''}${hint === index ? ' hot--hint' : ''}${spark === index ? ' hot--spark' : ''}`}
            style={{ left: `${spots[index].left}%`, top: `${spots[index].top}%`, animationDelay: `${index * 0.15}s` }}
            onClick={() => tap(index, true)}
          >
            {hint === index ? <span className="hot-pulse-ring" aria-hidden /> : null}
            {hint === index ? <span className="hot-pulse-ring hot-pulse-ring--delay" aria-hidden /> : null}
            <span className={found.includes(index) ? 'game-bounce' : 'game-float'}>{item}</span>
            {spark === index ? (
              <span className="hot-sparkles" aria-hidden>
                <i>✦</i><i>★</i><i>✨</i>
              </span>
            ) : null}
          </button>
        ))}
        <button type="button" className="hot option-press game-wiggle" style={{ left: '40%', top: '70%' }} onClick={() => tap(-1, false)}>🪨</button>
      </div>
      {easy ? <Button variant="ghost" className="option-press" onClick={() => setHint(found.length)}>{t('hint')}</Button> : null}
    </div>
  )
}
