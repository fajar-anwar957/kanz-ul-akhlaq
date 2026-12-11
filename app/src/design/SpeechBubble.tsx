import { useEffect, useState } from 'react'
import { haptic } from '../haptics'
import { speak } from '../speech'
import type { Lang } from '../types'
import { useT } from '../i18n'

type Props = {
  text: string
  lang?: Lang
  portrait?: string
  mood?: string
}

export function SpeechBubble({ text, lang, portrait, mood = 'happy' }: Props) {
  const { lang: current, t } = useT()
  const voice = lang ?? current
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
          return value
        }
        const next = value + 1
        if (next % 2 === 0) haptic(5)
        if (next >= text.length) setDone(true)
        return next
      })
    }, 25)
    return () => window.clearInterval(id)
  }, [text])

  const hero = portrait ?? 'yusuf'
  return (
    <div className="bubble-row">
      <img className="portrait" src={`/portraits/${hero}_${mood}.svg`} alt="" />
      <button type="button" className="bubble" onClick={() => { setCount(text.length); setDone(true) }}>
        <span>{text.slice(0, count)}</span>
        {!done ? <span className="caret">|</span> : null}
      </button>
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
