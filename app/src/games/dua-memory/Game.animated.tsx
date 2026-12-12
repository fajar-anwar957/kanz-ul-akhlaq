import { useMemo, useState } from 'react'
import { GameShell } from '../shell/GameShell'
import { AmbientFx } from '../shell/AmbientFx'
import { DUAS } from '../../data/duas'
import { useT } from '../../i18n'
import type { Stars } from '../../types'

type Card = { key: string; pair: string; label: string }

export function DuaMemoryGame() {
  const { t } = useT()
  return (
    <GameShell gameId="dua-memory" title={t('game_dua')} rules={t('rules_dua')} seconds={100}>
      {(api) => (
        <Board
          pairs={api.difficulty === 1 ? 4 : api.difficulty === 2 ? 5 : 6}
          running={api.running}
          onDone={api.finish}
          onFeedback={api.feedback}
        />
      )}
    </GameShell>
  )
}

function Board({
  pairs,
  running,
  onDone,
  onFeedback,
}: {
  pairs: number
  running: boolean
  onDone: (stars: Stars) => void
  onFeedback: (ok: boolean) => void
}) {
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
  const [shakeKey, setShakeKey] = useState<string | null>(null)
  const [burstPair, setBurstPair] = useState<string | null>(null)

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
      onFeedback(true)
      const done = [...matched, card.pair]
      setMatched(done)
      setOpen([])
      setBurstPair(card.pair)
      window.setTimeout(() => setBurstPair(null), 700)
      if (done.length >= pairs) {
        const ratio = pairs / Math.max(pairs, tries + 1)
        onDone(ratio > 0.8 ? 3 : ratio > 0.5 ? 2 : 1)
      }
    } else {
      onFeedback(false)
      setOpen(next)
      setShakeKey(card.key)
      window.setTimeout(() => {
        setOpen([])
        setShakeKey(null)
      }, 700)
    }
  }

  return (
    <div className="memory-board">
      <AmbientFx theme="cards" />
      <div className="finder">
        {cards.map((card, index) => {
          const show = open.includes(card.key) || matched.includes(card.pair)
          const isMatched = matched.includes(card.pair)
          const shaking = shakeKey === card.key || (shakeKey && open.includes(card.key))
          const bursting = burstPair === card.pair
          return (
            <button
              key={card.key}
              type="button"
              className={`game-card-flip memory-card game-float${show ? ' open' : ''}${isMatched ? ' matched' : ''}${shaking ? ' game-card-shake' : ''}${bursting ? ' memory-card--burst' : ''}`}
              style={{ animationDelay: `${(index % 4) * 0.12}s` }}
              onClick={() => tap(card)}
            >
              {!show ? (
                <span className="memory-card-back" aria-hidden>
                  <span className="memory-card-pattern">☪</span>
                  <span className="memory-card-q">؟</span>
                </span>
              ) : (
                <span className="game-card-face">{card.label}</span>
              )}
              {bursting ? (
                <span className="memory-burst" aria-hidden>
                  <i>★</i><i>✦</i><i>★</i><i>✨</i>
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}
