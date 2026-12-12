import { memo, useEffect, useState } from 'react'
import { haptic } from '../haptics'
import { speak } from '../speech'
import type { Lang } from '../types'
import { useT } from '../i18n'

type Props = {
  text: string
  lang?: Lang
  /** Optional 2D portrait. Omit to hide (Zuzu 3D / subtitles carry the voice). */
  portrait?: string | false
  mood?: string
}

type TypedLineProps = {
  text: string
  onDone?: () => void
  onSkip?: () => void
}

const TypedLine = memo(function TypedLine({ text, onDone, onSkip }: TypedLineProps) {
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
          setDone(true)
          onDone?.()
          return value
        }
        const next = value + 1
        if (next % 2 === 0) haptic(5)
        if (next >= text.length) {
          setDone(true)
          onDone?.()
        }
        return next
      })
    }, 25)
    return () => window.clearInterval(id)
  }, [text, onDone])

  return (
    <button type="button" className="bubble" onClick={() => { setCount(text.length); setDone(true); onSkip?.() }}>
      <span>{text.slice(0, count)}</span>
      {!done ? <span className="caret">|</span> : null}
    </button>
  )
})

export function SpeechBubble({ text, lang, portrait, mood = 'happy' }: Props) {
  const { lang: current, t } = useT()
  const voice = lang ?? current
  const showPortrait = Boolean(portrait)
  return (
    <div className={`bubble-row${showPortrait ? '' : ' bubble-row--plain'}`}>
      {showPortrait ? (
        <img className="portrait" src={`/portraits/${portrait}_${mood}.svg`} alt="" />
      ) : null}
      <TypedLine key={text} text={text} />
      <button
        type="button"
        className="speaker"
        aria-label={t('read_aloud')}
        onClick={() => speak(text, voice)}
      >
        {'\u{1F50A}'}
      </button>
    </div>
  )
}
