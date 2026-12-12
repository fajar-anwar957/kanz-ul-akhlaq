import { useEffect, useRef, useState } from 'react'
import { hasSpokenKey, speakCute, speakKeyedOnce, stopSpeaking } from '../speech'
import type { Lang } from '../types'
import { useT } from '../i18n'

type Props = {
  text: string
  lang?: Lang
  /** Auto speak when text changes. Default true. */
  auto?: boolean
  /**
   * Session key — when set, this line speaks at most once per tab session.
   * Use for stall intros. Welcome should go through speakWelcomeOnce instead.
   */
  onceKey?: string
  onSpeakingChange?: (speaking: boolean) => void
}

let unlocked = false

function unlockSpeechOnce(): void {
  if (unlocked || typeof window === 'undefined') return
  unlocked = true
  try {
    const u = new SpeechSynthesisUtterance(' ')
    u.volume = 0
    window.speechSynthesis.speak(u)
    window.speechSynthesis.cancel()
  } catch {
    /* ignore */
  }
}

/**
 * Host voice caption — Zuzu (and speech.ts) sync Talking via utterance onStart/onEnd.
 * Soft subtitle mirrors the spoken line; no duplicate audio.
 */
export function BilalTalk({ text, lang, auto = true, onceKey, onSpeakingChange }: Props) {
  const { lang: current } = useT()
  const voice = lang ?? current
  const [visible, setVisible] = useState(text)
  const onSpeakRef = useRef(onSpeakingChange)
  onSpeakRef.current = onSpeakingChange
  const lastSpoken = useRef<string | null>(null)

  useEffect(() => {
    setVisible(text)
    if (!auto || !text) return

    // Prevent StrictMode double-mount and parent re-renders from replaying the same line.
    const speakId = onceKey ? `bilal:${onceKey}` : `bilal:line:${text}`
    if (onceKey && hasSpokenKey(speakId)) return
    if (!onceKey && lastSpoken.current === text) return

    let cancelled = false
    let timer = 0

    const talk = () => {
      if (cancelled) return
      if (onceKey) {
        if (!speakKeyedOnce(speakId, text, {
          lang: voice,
          onStart: () => onSpeakRef.current?.(true),
          onEnd: () => {
            if (!cancelled) onSpeakRef.current?.(false)
          },
        })) {
          return
        }
        lastSpoken.current = text
        return
      }
      lastSpoken.current = text
      speakCute(text, {
        lang: voice,
        onStart: () => onSpeakRef.current?.(true),
        onEnd: () => {
          if (!cancelled) onSpeakRef.current?.(false)
        },
      })
    }

    if (!unlocked) {
      const onFirst = () => {
        unlockSpeechOnce()
        window.removeEventListener('pointerdown', onFirst)
        if (!cancelled) talk()
      }
      window.addEventListener('pointerdown', onFirst, { once: true })
      // Single delayed attempt only — do not also speak on pointer if this already ran.
      timer = window.setTimeout(() => {
        unlockSpeechOnce()
        talk()
        window.removeEventListener('pointerdown', onFirst)
      }, 360)
      return () => {
        cancelled = true
        window.clearTimeout(timer)
        window.removeEventListener('pointerdown', onFirst)
        // Do not cancel speech on StrictMode cleanup — that causes restart loops.
        onSpeakRef.current?.(false)
      }
    }

    timer = window.setTimeout(talk, 280)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      onSpeakRef.current?.(false)
    }
  }, [text, auto, voice, onceKey])

  if (!visible) return null
  return (
    <div className="bilal-talk" role="status" aria-live="polite">
      <p className="bilal-talk-text">{visible}</p>
      <span className="bilal-talk-hint">Zuzu</span>
    </div>
  )
}

export { stopSpeaking }
