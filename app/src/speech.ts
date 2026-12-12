import type { Lang } from './types'
import { useSettings } from './state/settings'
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

/**
 * Rewrite greetings so browser TTS says Assalamu alaikum clearly and sweetly
 * (display text stays correct spelling in the UI).
 */
export function prepareSpeechText(text: string, lang: Lang = 'en'): string {
  if (!text) return text
  if (lang === 'ur') {
    return text
      .replace(/السلام علیکم/g, 'اَسْسَلَامُ عَلَيْكُمْ')
      .replace(/وعلیکم السلام/g, 'وَعَلَيْكُمُ السَّلَام')
  }
  // Keep natural spelling — phonetic rewrites made Windows TTS sound like a radio station.
  return text
    .replace(/\bAssalamualaikum\b/gi, 'Assalamu alaikum')
    .replace(/\bWaalaikumassalam\b/gi, 'Wa alaikum assalam')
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
  // Prefer the softest / most childlike voices first — Zuzu should never sound flat or grown-up.
  const preferred =
    use.find((v) => /microsoft aria|aria online/i.test(v.name))
    ?? use.find((v) => /google uk english female/i.test(v.name))
    ?? use.find((v) => /samantha/i.test(v.name))
    ?? use.find((v) => /microsoft jenny|jenny/i.test(v.name))
    ?? use.find((v) => /microsoft zira|zira/i.test(v.name))
    ?? use.find((v) => /karen|moira|tessa|fiona|veena|raveena/i.test(v.name))
    ?? use.find((v) => /google us english/i.test(v.name))
    ?? use.find((v) => CUTE_NAME_RE.test(v.name))
    ?? use.find((v) => /female|woman|girl/i.test(`${v.name} ${v.voiceURI}`))
    ?? use[0]
    ?? pool[0]
  return preferred ?? null
}

/** Light punctuation breathing — no long "..." stalls that drag the pace. */
function sweetenDelivery(text: string): string {
  return text
    .replace(/!\s*/g, '! ')
    .replace(/\?\s*/g, '? ')
    .replace(/,\s+/g, ', ')
    .replace(/\.\s+/g, '. ')
    .trim()
}

let current: SpeechSynthesisUtterance | null = null
let currentAudio: HTMLAudioElement | null = null
const ttsCache = new Map<string, Blob>()

/** Session-level keys that already played. Survives re-renders; resets on full reload. */
const spokenKeys = new Set<string>()
const failedKeys = new Set<string>()
let welcomeSpoken = false
let speechUnlocked = false
let mouthOpen = 0
let mouthPulseUntil = 0
let audioCtx: AudioContext | null = null
let analyser: AnalyserNode | null = null
let analyserData: Uint8Array | null = null
let analyserSource: MediaElementAudioSourceNode | null = null

/** 0–1 mouth openness for Zuzu lip-sync (procedural / analyser). */
export function getSpeechMouthOpen(): number {
  if (typeof window === 'undefined') return 0
  if (analyser && analyserData && currentAudio && !currentAudio.paused) {
    analyser.getByteTimeDomainData(analyserData)
    let sum = 0
    for (let i = 0; i < analyserData.length; i += 1) {
      const v = (analyserData[i]! - 128) / 128
      sum += v * v
    }
    const rms = Math.sqrt(sum / analyserData.length)
    mouthOpen = Math.min(1, rms * 9)
    return mouthOpen
  }
  if (window.speechSynthesis?.speaking || (currentAudio && !currentAudio.paused)) {
    if (performance.now() < mouthPulseUntil) return Math.max(mouthOpen, 0.72)
    // Soft syllable bob while browser TTS has no analyser.
    const t = performance.now() / 1000
    return 0.22 + Math.abs(Math.sin(t * 11.5)) * 0.55 + Math.abs(Math.sin(t * 17.3)) * 0.22
  }
  return 0
}

function bumpMouth(charIndex?: number): void {
  // Vowels / word starts open wider — cheap viseme-ish pulse from TTS boundaries.
  mouthOpen = typeof charIndex === 'number' ? 0.55 + (charIndex % 5) * 0.08 : 0.85
  mouthPulseUntil = performance.now() + 90
}

/** Chrome blocks speech until a user gesture — unlock once, then auto-play works. */
export function unlockSpeech(): void {
  if (speechUnlocked || typeof window === 'undefined') return
  speechUnlocked = true
  try {
    if (window.speechSynthesis) {
      const u = new SpeechSynthesisUtterance(' ')
      u.volume = 0
      window.speechSynthesis.speak(u)
      window.speechSynthesis.cancel()
    }
  } catch {
    /* ignore */
  }
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (AC) {
      audioCtx ??= new AC()
      if (audioCtx.state === 'suspended') void audioCtx.resume()
    }
  } catch {
    /* ignore */
  }
}

function attachAnalyser(audio: HTMLAudioElement): void {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    audioCtx ??= new AC()
    if (audioCtx.state === 'suspended') void audioCtx.resume()
    analyser ??= audioCtx.createAnalyser()
    analyser.fftSize = 256
    analyserData = new Uint8Array(analyser.frequencyBinCount)
    // One MediaElementSource per element — recreate when audio element changes.
    if (analyserSource) {
      try {
        analyserSource.disconnect()
      } catch {
        /* ignore */
      }
      analyserSource = null
    }
    analyserSource = audioCtx.createMediaElementSource(audio)
    analyserSource.connect(analyser)
    analyser.connect(audioCtx.destination)
  } catch {
    /* autoplay / CORS / already connected */
  }
}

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

function speechAllowed(): boolean {
  try {
    return useSettings.getState().sound !== false
  } catch {
    return true
  }
}

export function speak(text: string, langOrOpts: Lang | SpeakOpts = 'en'): void {
  if (!text || typeof window === 'undefined' || !window.speechSynthesis) return
  if (!speechAllowed()) return
  const opts: SpeakOpts = typeof langOrOpts === 'string' ? { lang: langOrOpts } : langOrOpts
  const lang = opts.lang ?? 'en'
  unlockSpeech()
  stopAudioElement()
  const spoken = sweetenDelivery(prepareSpeechText(text, lang))
  const utter = new SpeechSynthesisUtterance(spoken)
  utter.lang = lang === 'ur' ? 'ur-PK' : 'en-US'
  // Keep rate/pitch near natural — high pitch is what made Windows TTS sound like radio.
  utter.rate = opts.rate ?? (lang === 'ur' ? 0.98 : 1.02)
  utter.pitch = Math.min(Math.max(opts.pitch ?? 1.08, 0.9), 1.2)
  utter.volume = 1
  const voice = pickCuteVoice(lang)
  if (voice) utter.voice = voice
  utter.onstart = () => {
    notifySpeechStart()
    bumpMouth(0)
    opts.onStart?.()
  }
  utter.onend = () => {
    if (current === utter) current = null
    mouthOpen = 0
    notifySpeechEnd()
    opts.onEnd?.()
  }
  utter.onerror = () => {
    if (current === utter) current = null
    mouthOpen = 0
    notifySpeechEnd()
    opts.onEnd?.()
  }
  utter.onboundary = (event) => {
    if (typeof event.charIndex === 'number') {
      bumpMouth(event.charIndex)
      opts.onBoundary?.(event.charIndex)
    }
  }
  window.speechSynthesis.cancel()
  current = utter
  window.speechSynthesis.speak(utter)
}

async function speakWithZuzuTts(text: string, lang: Lang, opts: SpeakOpts): Promise<boolean> {
  if (!speechAllowed()) return false
  const blob = await fetchZuzuTts(text, lang)
  if (!blob || typeof window === 'undefined') return false
  unlockSpeech()
  stopAudioElement()
  if (window.speechSynthesis) window.speechSynthesis.cancel()
  current = null
  const url = URL.createObjectURL(blob)
  const audio = new Audio(url)
  currentAudio = audio
  attachAnalyser(audio)
  audio.onplay = () => {
    notifySpeechStart()
    bumpMouth(0)
    opts.onStart?.()
  }
  const finish = () => {
    URL.revokeObjectURL(url)
    if (currentAudio === audio) currentAudio = null
    mouthOpen = 0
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

let cuteToken = 0

/**
 * Natural Zuzu voice.
 * Prefer agent edge-tts (clear). Browser TTS is fallback only — never both at once
 * (that stack sounded like a radio broadcast).
 */
export function speakCute(text: string, opts: Omit<SpeakOpts, 'pitch' | 'rate'> & { lang?: Lang } = {}): void {
  if (!text || !speechAllowed()) return
  const lang = opts.lang ?? 'en'
  unlockSpeech()
  stopSpeaking()
  const token = ++cuteToken

  const runBrowser = () => {
    if (token !== cuteToken) return
    speak(text, {
      ...opts,
      lang,
      pitch: lang === 'en' ? 1.1 : 1.06,
      rate: lang === 'ur' ? 0.98 : 1.02,
    })
  }

  const run = () => {
    if (token !== cuteToken) return
    void speakWithZuzuTts(text, lang, opts).then((ok) => {
      if (token !== cuteToken) return
      if (ok) return
      // Agent unavailable / autoplay blocked — soft browser fallback only.
      runBrowser()
    })
  }

  if (typeof window !== 'undefined' && window.speechSynthesis && !window.speechSynthesis.getVoices().length) {
    window.speechSynthesis.getVoices()
    window.setTimeout(run, 120)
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
  // Warm unlock on first real pointer so splash speech can play.
  const warm = () => {
    unlockSpeech()
    window.removeEventListener('pointerdown', warm)
  }
  window.addEventListener('pointerdown', warm, { once: true, passive: true })
}

export function isSpeaking(): boolean {
  if (typeof window !== 'undefined' && currentAudio && !currentAudio.paused) return true
  return typeof window !== 'undefined' && !!window.speechSynthesis?.speaking
}