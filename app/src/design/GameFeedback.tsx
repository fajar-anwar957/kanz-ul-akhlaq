import { useEffect, useState } from 'react'

type Kind = 'good' | 'bad' | 'reward' | null

type Props = {
  kind: Kind
  onDone?: () => void
}

/** Lightweight CSS celebration / shake overlay for mini-games. */
export function GameFeedback({ kind, onDone }: Props) {
  const [show, setShow] = useState(false)
  const [token, setToken] = useState(0)

  useEffect(() => {
    if (!kind) {
      setShow(false)
      return
    }
    setShow(true)
    setToken((value) => value + 1)
    const id = window.setTimeout(() => {
      setShow(false)
      onDone?.()
    }, kind === 'reward' ? 1400 : 850)
    return () => window.clearTimeout(id)
  }, [kind, onDone])

  if (!show || !kind) return null

  return (
    <div key={token} className={`game-feedback game-feedback--${kind}`} aria-hidden>
      {kind === 'good' || kind === 'reward' ? (
        <>
          {Array.from({ length: kind === 'reward' ? 7 : 5 }, (_, i) => (
            <span key={i} className="game-feedback-star" style={{ ['--i' as string]: i }}>
              {i % 2 === 0 ? '★' : '✦'}
            </span>
          ))}
          <span className="game-feedback-glow" />
        </>
      ) : (
        <>
          <span className="game-feedback-hint">Keep going!</span>
          <span className="game-feedback-soft-shake" />
        </>
      )}
    </div>
  )
}
