import { useMemo, useState } from 'react'
import { GameShell } from '../shell/GameShell'
import { DUAS } from '../../data/duas'
import { useT } from '../../i18n'
import type { Stars } from '../../types'

type Card = { key: string; pair: string; label: string }

export function DuaMemoryGame() {
  const { t } = useT()
  return (
    <GameShell gameId="dua-memory" title={t('game_dua')} rules={t('rules_dua')} seconds={100}>
      {(api) => <Board pairs={api.difficulty === 1 ? 4 : api.difficulty === 2 ? 5 : 6} running={api.running} onDone={api.finish} />}
    </GameShell>
  )
}

function Board({ pairs, running, onDone }: { pairs: number; running: boolean; onDone: (stars: Stars) => void }) {
  const { lang } = useT()
  const cards = useMemo(() => {
    const picked = DUAS.slice(0, pairs)
    const deck: Card[] = picked.flatMap((dua) => [
      { key: `${dua.id}-a`, pair: dua.id, label: dua.arabic },
      { key: `${dua.id}-b`, pair: dua.id, label: dua.meaning[lang] },
    ])
    return deck.sort(() => Math.random() - 0.5)
  }, [pairs, lang])
  const [open, setOpen] = useState<string[]>([])
  const [matched, setMatched] = useState<string[]>([])
  const [tries, setTries] = useState(0)

  function tap(card: Card) {
    if (!running || matched.includes(card.pair) || open.includes(card.key)) return
    const next = [...open, card.key]
    if (next.length < 2) {
      setOpen(next)
      return
    }
    const [first] = next
    const a = cards.find((item) => item.key === first)
    const good = a?.pair === card.pair
    setTries((value) => value + 1)
    if (good) {
      const done = [...matched, card.pair]
      setMatched(done)
      setOpen([])
      if (done.length >= pairs) {
        const ratio = pairs / Math.max(pairs, tries + 1)
        onDone(ratio > 0.8 ? 3 : ratio > 0.5 ? 2 : 1)
      }
    } else {
      setOpen(next)
      window.setTimeout(() => setOpen([]), 700)
    }
  }

  return (
    <div className="finder">
      {cards.map((card) => {
        const show = open.includes(card.key) || matched.includes(card.pair)
        const isMatched = matched.includes(card.pair)
        return (
          <button
            key={card.key}
            type="button"
            className={`game-card-flip${show ? ' open' : ''}${isMatched ? ' matched' : ''}`}
            onClick={() => tap(card)}
          >
            {show ? card.label : '؟'}
          </button>
        )
      })}
    </div>
  )
}
