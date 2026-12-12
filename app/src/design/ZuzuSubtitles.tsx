import { memo, useEffect, useState } from 'react'
import { haptic } from '../haptics'

type Props = {
  text: string
  /** Characters revealed per tick. */
  speedMs?: number
  className?: string
  onDone?: () => void
}

/**
 * Soft iterative subtitles under Zuzu — types letter-by-letter as he speaks.
 */
export const ZuzuSubtitles = memo(function ZuzuSubtitles({
  text,
  speedMs = 28,
  className = '',
  onDone,
}: Props) {
  const [count, setCount] = useState(0)
  const [done, setDone] = useState(false)

  useEffect(() => {
    setCount(0)
    setDone(false)
    if (!text) return
    const id = window.setInterval(() => {
      setCount((value) => {
        if (value >= text.length) {
          window.clearInterval(id)
          return value
        }
        const next = value + 1
        if (next % 3 === 0) haptic(4)
        if (next >= text.length) {
          window.clearInterval(id)
          setDone(true)
          onDone?.()
        }
        return next
      })
    }, speedMs)
    return () => window.clearInterval(id)
  }, [text, speedMs, onDone])

  if (!text) return null

  return (
    <div
      className={`zuzu-subs ${className}`.trim()}
      role="status"
      aria-live="polite"
      onClick={() => {
        setCount(text.length)
        setDone(true)
        onDone?.()
      }}
    >
      <span className="zuzu-subs-name" aria-hidden>
        Zuzu
      </span>
      <p className="zuzu-subs-text">
        {text.slice(0, count)}
        {!done ? <span className="caret">|</span> : null}
      </p>
    </div>
  )
})
