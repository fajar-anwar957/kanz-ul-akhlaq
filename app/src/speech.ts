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

const MALE_VOICE_RE =
  /david|mark|male|thomas|guy|ryan|steffan|brian|christopher|davis|connor|prabhat|james|george|aaron|fred|alex|daniel|arthur|rishi/i

const ROBOT_VOICE_RE =
  /compact|eloquence|remote|desktop|espeak|festival|robot|microsoft david|microsoft mark|microsoft george/i

const CUTE_NAME_RE =
  /zira|jenny|samantha|karen|moira|tessa|fiona|veena|raveena|aria|google uk english female|google us english|microsoft.*(zira|jenny|aria)|female|girl|child|kid|princess/i

function pickCuteVoice(lang: Lang): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !window.speechSynthesis) return null
  const voices = window.speechSynthesis.getVoices()
  if (!voices.length) return null
  const want = lang === 'ur' ? 'ur' : 'en'
  const matched = voices.filter((v) => v.lang.toLowerCase().startsWith(want))
  const pool = matched.length ? matched : voices
  const soft = pool.filter((v) => !MALE_VOICE_RE.test(v.name) && !ROBOT_VOICE_RE.test(`${v.name} ${v.voiceURI}`))
  const use = soft.length ? soft : pool.filter((v) => !ROBOT_VOICE_RE.test(v.name))
  const preferred =
    use.find((v) => /google uk english female/i.test(v.name))
    ?? use.find((v) => /google us english/i.test(v.name))
    ?? use.find((v) => /microsoft zira|zira/i.test(v.name))
    ?? use.find((v) => /samantha|karen|moira|tessa|fiona|jenny|aria/i.test(v.name))
    ?? use.find((v) => CUTE_NAME_RE.test(v.name))
    ?? use.find((v) => /female|woman/i.test(`${v.name} ${v.voiceURI}`))
    ?? use[0]
    ?? pool[0]
  return preferred ?? null
}

let current: SpeechSynthesisUtterance | null = null
let currentAudio: HTMLAudioElement | null = null
const ttsCache = new Map<string, Blob>()

/** Session-level keys that already played. Survives re-renders; resets on full reload. */
const spokenKeys = new Set<string>()
const failedKeys = new Set<string>()
let welcomeSpoken = false

function cacheKey(text: string, lang: Lang, speaker: string): string {
  return `${speaker}:${lang}:${text}`
}

async function fetchZuzuTts(text: string, lang: Lang): Promise<Blob | null> {
  const key = cacheKey(text, lang, 'zuzu')
  const hit = ttsCache.get(key)
  if (hit) return hit
  try {
    const res = await fetch('/agent-api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, speaker: 'zuzu', language: lang }),
    })
    if (!res.ok) return null
    const blob = await res.blob()
    if (blob.size > 0) ttsCache.set(key, blob)
    return blob
  } catch {
    return null
  }
}

function stopAudioElement(): void {
  if (!currentAudio) return
  currentAudio.pause()
  currentAudio.src = ''
  currentAudio = null
}

export function stopSpeaking(): void {
  if (typeof window === 'undefined') return
  stopAudioElement()
  if (window.speechSynthesis) window.speechSynthesis.cancel()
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
  stopAudioElement()
  const utter = new SpeechSynthesisUtterance(text)
  utter.lang = lang === 'ur' ? 'ur-PK' : 'en-US'
  utter.rate = opts.rate ?? (lang === 'ur' ? 0.9 : 0.9)
  const pitch = Math.min(opts.pitch ?? 1.18, 1.4)
  utter.pitch = pitch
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

async function speakWithZuzuTts(text: string, lang: Lang, opts: SpeakOpts): Promise<boolean> {
  const blob = await fetchZuzuTts(text, lang)
  if (!blob || typeof window === 'undefined') return false
  stopSpeaking()
  const url = URL.createObjectURL(blob)
  const audio = new Audio(url)
  currentAudio = audio
  audio.onplay = () => {
    notifySpeechStart()
    opts.onStart?.()
  }
  const finish = () => {
    URL.revokeObjectURL(url)
    if (currentAudio === audio) currentAudio = null
    notifySpeechEnd()
    opts.onEnd?.()
  }
  audio.onended = finish
  audio.onerror = finish
  try {
    await audio.play()
    return true
  } catch {
    finish()
    return false
  }
}

/**
 * Cute childish Zuzu voice.
 * Prefer browser speechSynthesis (clearer on Chrome) over agent TTS, which often sounds robotic.
 */
export function speakCute(text: string, opts: Omit<SpeakOpts, 'pitch' | 'rate'> & { lang?: Lang } = {}): void {
  const lang = opts.lang ?? 'en'
  // Wait briefly for Chrome voices to load, then speak with a soft childlike voice.
  const run = () => {
    speak(text, {
      ...opts,
      lang,
      pitch: lang === 'en' ? 1.28 : 1.14,
      rate: lang === 'ur' ? 0.9 : 0.88,
    })
  }
  if (typeof window !== 'undefined' && window.speechSynthesis && !window.speechSynthesis.getVoices().length) {
    window.speechSynthesis.onvoiceschanged = () => {
      window.speechSynthesis.onvoiceschanged = null
      run()
    }
    window.speechSynthesis.getVoices()
    window.setTimeout(run, 180)
    return
  }
  run()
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
  if (typeof window !== 'undefined' && currentAudio && !currentAudio.paused) return true
  return typeof window !== 'undefined' && !!window.speechSynthesis?.speaking
}