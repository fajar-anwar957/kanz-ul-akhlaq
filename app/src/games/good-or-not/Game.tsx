import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { GameShell } from '../shell/GameShell'
import { SITUATIONS } from './data'
import { useT } from '../../i18n'
import type { Stars } from '../../types'

export function GoodOrNotGame() {
  const { t } = useT()
  return (
    <GameShell gameId="good-or-not" title={t('game_good')} rules={t('rules_good')} seconds={90}>
      {(api) => <Deck difficulty={api.difficulty} age={api.age} running={api.running} onDone={api.finish} />}
    </GameShell>
  )
}

function Deck({ difficulty, age, running, onDone }: { difficulty: 1 | 2 | 3; age: string; running: boolean; onDone: (stars: Stars) => void }) {
  const { lang, t } = useT()
  const cards = useMemo(() => {
    const pool = SITUATIONS.filter((item) => item.age === 'all' || item.age === age)
    const need = difficulty === 1 ? 6 : difficulty === 2 ? 8 : 10
    return [...pool, ...SITUATIONS].slice(0, need)
  }, [age, difficulty])
  const [index, setIndex] = useState(0)
  const [right, setRight] = useState(0)
  const card = cards[index]
  if (!card) return null

  function answer(kind: boolean) {
    if (!running) return
    const good = kind === card.kind
    const nextRight = right + (good ? 1 : 0)
    setRight(nextRight)
    if (index + 1 >= cards.length) {
      const ratio = nextRight / cards.length
      onDone(ratio >= 0.85 ? 3 : ratio >= 0.6 ? 2 : ratio >= 0.3 ? 1 : 0)
    } else setIndex(index + 1)
  }

  return (
    <div className="stack">
      <div className="game-progress" aria-hidden>
        <span style={{ width: `${((index) / Math.max(1, cards.length)) * 100}%` }} />
      </div>
      <p className="tiny">{t('kind_side')} → · ← {t('not_kind')}</p>
      <motion.div
        key={card.text[lang]}
        className="good-card"
        initial={{ rotateY: -90, opacity: 0.4 }}
        animate={{ rotateY: 0, opacity: 1 }}
        transition={{ duration: 0.28 }}
        drag="x"
        dragConstraints={{ left: 0, right: 0 }}
        onDragEnd={(_, info) => {
          if (info.offset.x > 80) answer(true)
          if (info.offset.x < -80) answer(false)
        }}
      >
        <p>{card.text[lang]}</p>
      </motion.div>
      <div className="grid-2">
        <button type="button" className="option" onClick={() => answer(false)}>{t('not_kind')}</button>
        <button type="button" className="option" onClick={() => answer(true)}>{t('kind_side')}</button>
      </div>
    </div>
  )
}
