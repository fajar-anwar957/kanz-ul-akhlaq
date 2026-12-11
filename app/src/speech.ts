import type { Lang } from './types'
import { useZuzuCompanion } from './state/zuzuCompanion'

function notifySpeechStart(): void {
  try {
    useZuzuCompanion.getState().setSpeaking(true)
  } catch {
    /* store may be unavailable during early boot */
  }
}

function notifySpeechEnd(): void {
  try {
    useZuzuCompanion.getState().setSpeaking(false)
  } catch {
    /* ignore */
  }
}

export type SpeakOpts = {
  lang?: Lang
  /** Higher = cuter / more childlike. Default 1.32 */
  pitch?: number
  /** Speech rate. Default 1.08 */
  rate?: number
  onStart?: () => void
  onEnd?: () => void
  onBoundary?: (charIndex: number) => void
}

const CUTE_NAME_RE =
  /samantha|karen|moira|tessa|fiona|veena|raveena|google us english|zira|jenny|aria|michelle|susan|kathy|princess|junior|flo|siri|female|girl|child|kid/i

function pickCuteVoice(lang: Lang): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !window.speechSynthesis) return null
  const voices = window.speechSynthesis.getVoices()
  if (!voices.length) return null
  const want = lang === 'ur' ? 'ur' : 'en'
  const matched = voices.filter((v) => v.lang.toLowerCase().startsWith(want))
  const pool = matched.length ? matched : voices
  const natural = pool.find((v) => /samantha|karen|moira|tessa|fiona|veena|raveena|aria|jenny|zira|google us english|microsoft.*(aria|jenny|zira)/i.test(v.name))
  const cute = natural
    ?? pool.find((v) => CUTE_NAME_RE.test(v.name) && !/junior|bad|robot|compact|eloquence/i.test(v.name))
    ?? pool.find((v) => /female|woman/i.test(`${v.name} ${v.voiceURI}`))
    ?? pool[0]
  return cute ?? null
}

let current: SpeechSynthesisUtterance | null = null

/** Session-level keys that already played. Survives re-renders; resets on full reload. */
const spokenKeys = new Set<string>()
const failedKeys = new Set<string>()
let welcomeSpoken = false

export function stopSpeaking(): void {
  if (typeof window === 'undefined' || !window.speechSynthesis) return
  window.speechSynthesis.cancel()
  current = null
  notifySpeechEnd()
}

export function hasSpokenKey(key: string): boolean {
  return spokenKeys.has(key) || failedKeys.has(key)
}

export function hasSpokenWelcome(): boolean {
  return welcomeSpoken
}

export function speak(text: string, langOrOpts: Lang | SpeakOpts = 'en'): void {
  if (!text || typeof window === 'undefined' || !window.speechSynthesis) return
  const opts: SpeakOpts = typeof langOrOpts === 'string' ? { lang: langOrOpts } : langOrOpts
  const lang = opts.lang ?? 'en'
  const utter = new SpeechSynthesisUtterance(text)
  utter.lang = lang === 'ur' ? 'ur-PK' : 'en-US'
  utter.rate = opts.rate ?? (lang === 'ur' ? 0.92 : 0.96)
  utter.pitch = opts.pitch ?? 1.05
  utter.volume = 1
  const voice = pickCuteVoice(lang)
  if (voice) utter.voice = voice
  utter.onstart = () => {
    notifySpeechStart()
    opts.onStart?.()
  }
  utter.onend = () => {
    if (current === utter) current = null
    notifySpeechEnd()
    opts.onEnd?.()
  }
  utter.onerror = () => {
    if (current === utter) current = null
    notifySpeechEnd()
    opts.onEnd?.()
  }
  if (opts.onBoundary) {
    utter.onboundary = (event) => {
      if (typeof event.charIndex === 'number') opts.onBoundary?.(event.charIndex)
    }
  }
  window.speechSynthesis.cancel()
  current = utter
  window.speechSynthesis.speak(utter)
}

/** Cute Bilal host voice — higher pitch, lively rate. */
export function speakCute(text: string, opts: Omit<SpeakOpts, 'pitch' | 'rate'> & { lang?: Lang } = {}): void {
  speak(text, {
    ...opts,
    pitch: 1.06,
    rate: opts.lang === 'ur' ? 0.94 : 0.98,
  })
}

/**
 * Speak at most once per key for this browser tab session.
 * Failures are remembered so we do not retry in a loop.
 */
export function speakKeyedOnce(
  key: string,
  text: string,
  opts: Omit<SpeakOpts, 'pitch' | 'rate'> & { lang?: Lang } = {},
): boolean {
  if (!key || !text) return false
  if (spokenKeys.has(key) || failedKeys.has(key)) return false
  spokenKeys.add(key)
  const priorEnd = opts.onEnd
  try {
    speakCute(text, {
      ...opts,
      onEnd: () => {
        priorEnd?.()
      },
    })
  } catch {
    failedKeys.add(key)
    return false
  }
  return true
}

/** One welcome line for the whole game session. */
export function speakWelcomeOnce(
  text: string,
  opts: Omit<SpeakOpts, 'pitch' | 'rate'> & { lang?: Lang } = {},
): boolean {
  if (welcomeSpoken || !text) return false
  welcomeSpoken = true
  return speakKeyedOnce('session-welcome', text, opts)
}

export function primeVoices(): void {
  if (typeof window === 'undefined' || !window.speechSynthesis) return
  window.speechSynthesis.getVoices()
  window.speechSynthesis.onvoiceschanged = () => {
    window.speechSynthesis.getVoices()
  }
}

export function isSpeaking(): boolean {
  return typeof window !== 'undefined' && !!window.speechSynthesis?.speaking
}
