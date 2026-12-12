/**
 * Dialogue voices via agent POST /tts (edge-tts).
 * One line at a time, a clip cache, and no wait longer than 3 s for audio.
 * Narration is text-only. No browser speechSynthesis. No music.
 */
import { gameSettings } from '../game/gameSettings'
import { gameState } from '../state/gameState'
import { AGENT_API_BASE } from '../game/agentConfig'

export type VoiceSpeaker = string

/** Neural short names. Rate and pitch for each person are applied in agent/tts.py. */
export const CHARACTER_VOICES: Record<string, string> = {
  Yusuf: 'en-GB-ThomasNeural',
  Mariyam: 'en-GB-MaisieNeural',
  Shamma: 'en-US-AnaNeural',
  Bilal: 'en-GB-ThomasNeural',
  Hamza: 'en-GB-ThomasNeural',
  Zara: 'en-US-AnaNeural',
  Ali: 'en-GB-ThomasNeural',
  Hiba: 'en-GB-MaisieNeural',
  Ammi: 'en-IN-NeerjaNeural',
  Abbu: 'en-IN-PrabhatNeural',
  'Dada Jan': 'en-GB-RyanNeural',
  'Dadi Jan': 'en-GB-SoniaNeural',
  'Teacher Amina': 'en-GB-LibbyNeural',
  'Uncle Saeed': 'en-US-DavisNeural',
  'Uncle Jameel': 'en-IE-ConnorNeural',
  'Professor Aslam': 'en-US-ChristopherNeural',
  'Ahmed Bhai': 'en-US-BrianNeural',
}

const CLIP_WAIT_MS = 3000
const CACHE_LIMIT = 400

const clipCache = new Map<string, Blob>()
let player: HTMLAudioElement | null = null
let playToken = 0
let objectUrl: string | null = null
let fetchAbort: AbortController | null = null
let waitTimer = 0

function sharedPlayer(): HTMLAudioElement {
  if (!player) player = new Audio()
  return player
}

function clearWait(): void {
  if (waitTimer) {
    window.clearTimeout(waitTimer)
    waitTimer = 0
  }
}

function haltPlayer(): void {
  if (!player) return
  player.onended = null
  player.onerror = null
  try {
    player.pause()
    player.removeAttribute('src')
    player.load()
  } catch {
    /* ignore */
  }
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl)
    objectUrl = null
  }
}

export function stopVoice(): void {
  playToken++
  clearWait()
  if (fetchAbort) {
    fetchAbort.abort()
    fetchAbort = null
  }
  haltPlayer()
}

export function isVoiceEnabled(): boolean {
  if (!gameState.soundEnabled) return false
  return gameSettings.get().voiceEnabled !== false
}

function voiceForSpeaker(speaker: string): string | undefined {
  const raw = String(speaker || '').trim()
  if (/^hero$/i.test(raw)) {
    const hero = gameState.hero || gameSettings.getSavedHero() || 'yusuf'
    return String(hero).toLowerCase() === 'mariyam'
      ? CHARACTER_VOICES.Mariyam
      : CHARACTER_VOICES.Yusuf
  }
  if (CHARACTER_VOICES[raw]) return CHARACTER_VOICES[raw]
  const lower = raw.toLowerCase()
  for (const [name, voice] of Object.entries(CHARACTER_VOICES)) {
    if (lower.includes(name.toLowerCase())) return voice
  }
  return undefined
}

function cacheKey(text: string, speaker: string, voice: string | undefined): string {
  return `${speaker}\n${voice || ''}\n${text}`
}

function rememberClip(key: string, blob: Blob): void {
  if (clipCache.has(key)) clipCache.delete(key)
  clipCache.set(key, blob)
  while (clipCache.size > CACHE_LIMIT) {
    const oldest = clipCache.keys().next().value
    if (oldest === undefined) break
    clipCache.delete(oldest)
  }
}

function playClip(blob: Blob, token: number, done: () => void): void {
  if (token !== playToken) return
  const el = sharedPlayer()
  try {
    el.pause()
  } catch {
    /* ignore */
  }
  if (objectUrl) URL.revokeObjectURL(objectUrl)
  objectUrl = URL.createObjectURL(blob)
  el.src = objectUrl
  el.volume = Math.max(0, Math.min(1, gameSettings.get().voiceVolume ?? 0.85))
  const finish = () => {
    if (token !== playToken) return
    el.onended = null
    el.onerror = null
    done()
  }
  el.onended = finish
  el.onerror = finish
  void el.play().then(
    () => {
      if (token !== playToken) {
        try {
          el.pause()
        } catch {
          /* a newer line already owns the player */
        }
      }
    },
    () => {
      if (token === playToken) done()
    },
  )
}

/**
 * Speak a dialogue line. The subtitle is already on screen.
 * A second line stops the first so two clips never play together.
 * If the clip is not ready within 3 s, call onEnd and leave the subtitle up.
 */
export function speakLine(
  text: string,
  speaker: VoiceSpeaker = 'narrator',
  onEnd?: () => void,
): void {
  const cleaned = (text || '').trim()
  if (!cleaned) {
    onEnd?.()
    return
  }

  const who = String(speaker || 'narrator').trim()
  const isNarrator = !who || /^narrator$/i.test(who) || who.toLowerCase() === 'narration'

  if (isNarrator || !isVoiceEnabled()) {
    stopVoice()
    onEnd?.()
    return
  }

  stopVoice()
  const token = playToken
  const voice = voiceForSpeaker(who)
  const key = cacheKey(cleaned, who, voice)
  let settled = false
  const done = () => {
    if (settled || token !== playToken) return
    settled = true
    clearWait()
    onEnd?.()
  }

  const cached = clipCache.get(key)
  if (cached) {
    playClip(cached, token, done)
    return
  }

  let gaveUp = false
  fetchAbort = new AbortController()
  const signal = fetchAbort.signal
  waitTimer = window.setTimeout(() => {
    if (token !== playToken || settled) return
    gaveUp = true
    done()
  }, CLIP_WAIT_MS)

  void (async () => {
    try {
      const res = await fetch(`${AGENT_API_BASE}/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: cleaned, speaker: who, voice }),
        signal,
      })
      if (token !== playToken) return
      if (!res.ok) {
        if (!gaveUp) done()
        return
      }
      const buf = await res.arrayBuffer()
      if (token !== playToken) return
      const blob = new Blob([buf], { type: 'audio/mpeg' })
      rememberClip(key, blob)
      if (gaveUp || token !== playToken) return
      clearWait()
      playClip(blob, token, done)
    } catch {
      if (token === playToken && !gaveUp) done()
    }
  })()
}

/** Tap-to-skip: cancel current line. */
export function skipVoiceLine(): void {
  stopVoice()
}
