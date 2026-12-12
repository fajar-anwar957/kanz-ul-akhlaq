import { useMemo, useState, type CSSProperties } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { GameShell } from '../shell/GameShell'
import { AmbientFx } from '../shell/AmbientFx'
import { SITUATIONS } from './data'
import { useT } from '../../i18n'
import type { Stars } from '../../types'

export function GoodOrNotGame() {
  const { t } = useT()
  return (
    <GameShell gameId="good-or-not" title={t('game_good')} rules={t('rules_good')} seconds={90}>
      {(api) => (
        <Deck
          difficulty={api.difficulty}
          age={api.age}
          running={api.running}
          onDone={api.finish}
          onFeedback={api.feedback}
        />
      )}
    </GameShell>
  )
}

function Deck({
  difficulty,
  age,
  running,
  onDone,
  onFeedback,
}: {
  difficulty: 1 | 2 | 3
  age: string
  running: boolean
  onDone: (stars: Stars) => void
  onFeedback: (ok: boolean) => void
}) {
  const { lang, t } = useT()
  const cards = useMemo(() => {
    const pool = SITUATIONS.filter((item) => item.age === 'all' || item.age === age)
    const need = difficulty === 1 ? 6 : difficulty === 2 ? 8 : 10
    return [...pool, ...SITUATIONS].slice(0, need)
  }, [age, difficulty])
  const [index, setIndex] = useState(0)
  const [right, setRight] = useState(0)
  const [flash, setFlash] = useState<'good' | 'bad' | null>(null)
  const card = cards[index]
  if (!card) return null

  function answer(kind: boolean) {
    if (!running) return
    const good = kind === card.kind
    onFeedback(good)
    setFlash(good ? 'good' : 'bad')
    const nextRight = right + (good ? 1 : 0)
    setRight(nextRight)
    window.setTimeout(() => {
      setFlash(null)
      if (index + 1 >= cards.length) {
        const ratio = nextRight / cards.length
        onDone(ratio >= 0.85 ? 3 : ratio >= 0.6 ? 2 : ratio >= 0.3 ? 1 : 0)
      } else setIndex(index + 1)
    }, 420)
  }

  return (
    <div className="stack good-or-not-stage">
      <AmbientFx theme="cards" />
      <div className="good-particles" aria-hidden>
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i} className="good-particle game-float" style={{ '--i': i } as CSSProperties} />
        ))}
      </div>
      <div className="game-progress" aria-hidden>
        <span style={{ width: `${(index / Math.max(1, cards.length)) * 100}%` }} />
      </div>
      <p className="tiny">{t('kind_side')} → · ← {t('not_kind')}</p>
      <AnimatePresence mode="wait">
        <motion.div
          key={card.text[lang]}
          className={`good-card${flash === 'good' ? ' good-card--yes' : ''}${flash === 'bad' ? ' good-card--no' : ''}`}
          initial={{ rotateY: -110, opacity: 0, scale: 0.82, y: 28 }}
          animate={{
            rotateY: 0,
            opacity: 1,
            scale: flash === 'good' ? 1.06 : flash === 'bad' ? 0.96 : 1,
            y: 0,
            x: flash === 'bad' ? [0, -8, 8, -6, 6, 0] : 0,
          }}
          exit={{ rotateY: 100, opacity: 0, scale: 0.88, y: -16 }}
          transition={{ type: 'spring', stiffness: 260, damping: 22 }}
          drag="x"
          dragConstraints={{ left: 0, right: 0 }}
          onDragEnd={(_, info) => {
            if (info.offset.x > 80) answer(true)
            if (info.offset.x < -80) answer(false)
          }}
        >
          <span className="good-card-shine" aria-hidden />
          <p>{card.text[lang]}</p>
        </motion.div>
      </AnimatePresence>
      <div className="grid-2">
        <button type="button" className="option option-press" onClick={() => answer(false)}>{t('not_kind')}</button>
        <button type="button" className="option option-press" onClick={() => answer(true)}>{t('kind_side')}</button>
      </div>
    </div>
  )
}
