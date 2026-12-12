/**
 * Dialogue voices via agent POST /tts (edge-tts + ElevenLabs Blondie for endings).
 * One line at a time, a shared clip cache, and no mid-line network wait when
 * the clip was warmed ahead. Plain "narrator" mid-story stays text-only;
 * blondie / storyteller / ending speak (ElevenLabs when keyed on the agent).
 */
import { gameSettings } from '../game/gameSettings'
import { gameState } from '../state/gameState'
import { AGENT_API_BASE } from '../game/agentConfig'

export type VoiceSpeaker = string

/** Speakers that use the Blondie storyteller voice (story endings). */
const STORYTELLER_RE = /^(blondie|storyteller|ending)$/i

export function isStorytellerSpeaker(speaker: string | null | undefined): boolean {
  return STORYTELLER_RE.test(String(speaker || '').trim())
}

export function isSilentNarrator(speaker: string | null | undefined): boolean {
  const who = String(speaker || '').trim()
  if (!who) return true
  if (isStorytellerSpeaker(who)) return false
  return /^narrator$/i.test(who) || who.toLowerCase() === 'narration'
}

/** Neural short names. Rate and pitch for each person are applied in agent/tts.py. */
export const CHARACTER_VOICES: Record<string, string> = {
  // Boys share bright child neural voices (server applies lively rate/pitch).
  Yusuf: 'en-GB-MaisieNeural',
  Mariyam: 'en-GB-MaisieNeural',
  Shamma: 'en-US-AnaNeural',
  Bilal: 'en-US-AnaNeural',
  Hamza: 'en-US-AnaNeural',
  Zara: 'en-US-AnaNeural',
  Ali: 'en-GB-MaisieNeural',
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
  // Ending storyteller — agent routes these to ElevenLabs Blondie when keyed.
  blondie: 'elevenlabs:XXphLKNRxvJ1Qa95KBhX',
  storyteller: 'elevenlabs:XXphLKNRxvJ1Qa95KBhX',
  ending: 'elevenlabs:XXphLKNRxvJ1Qa95KBhX',
  Blondie: 'elevenlabs:XXphLKNRxvJ1Qa95KBhX',
  Storyteller: 'elevenlabs:XXphLKNRxvJ1Qa95KBhX',
}

/** Only used when a line was not warmed and must fetch live. */
const LIVE_GIVE_UP_MS = 3000
const CACHE_LIMIT = 400
const PRELOAD_BATCH = 1

const clipCache = new Map<string, Blob>()
const pending = new Map<string, Promise<boolean>>()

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
  clearClipSafety()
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
  if (isStorytellerSpeaker(raw)) return CHARACTER_VOICES.blondie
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

function lineKey(speaker: string, text: string): string {
  const who = String(speaker || '').trim()
  const cleaned = (text || '').trim()
  return cacheKey(cleaned, who, voiceForSpeaker(who))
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

/** Seed the shared cache (used by story preload). */
export function rememberVoiceBlob(text: string, speaker: string, blob: Blob): void {
  const cleaned = (text || '').trim()
  const who = String(speaker || '').trim()
  if (!cleaned || !who) return
  rememberClip(lineKey(who, cleaned), blob)
}

export function hasVoiceLine(text: string, speaker: string): boolean {
  const cleaned = (text || '').trim()
  const who = String(speaker || '').trim()
  if (!cleaned || !who) return false
  return clipCache.has(lineKey(who, cleaned))
}

/**
 * Calm playback. Cached boy clips were synthesized fast, so they play a little
 * under 1.0 and land near a natural pace. Everyone else stays just under 1.0
 * so lines are easy for a child to follow.
 */
function playbackRateFor(speaker: string): number {
  const who = String(speaker || '').trim().toLowerCase()
  if (/^(yusuf|bilal|hamza|ali|hero)$/.test(who) || who.includes('yusuf') || who.includes('bilal')) {
    return 0.78
  }
  return 0.94
}

let clipSafetyTimer: number | null = null

function clearClipSafety(): void {
  if (clipSafetyTimer != null) {
    window.clearTimeout(clipSafetyTimer)
    clipSafetyTimer = null
  }
}

function playClip(blob: Blob, token: number, done: () => void, speaker = ''): void {
  if (token !== playToken) return
  const el = sharedPlayer()
  try {
    el.pause()
  } catch {
    /* ignore */
  }
  clearClipSafety()
  if (objectUrl) URL.revokeObjectURL(objectUrl)
  objectUrl = URL.createObjectURL(blob)
  el.src = objectUrl
  el.playbackRate = playbackRateFor(speaker)
  el.volume = Math.max(0, Math.min(1, gameSettings.get().voiceVolume ?? 0.85))
  let settled = false
  const finish = () => {
    if (settled || token !== playToken) return
    settled = true
    clearClipSafety()
    el.onended = null
    el.onerror = null
    done()
  }
  el.onended = finish
  el.onerror = finish
  // Iframe autoplay / broken blobs can hang without ended/error — never block the story.
  clipSafetyTimer = window.setTimeout(finish, 10000)
  void el.play().then(
    () => {
      if (token !== playToken) {
        try {
          el.pause()
        } catch {
          /* a newer line already owns the player */
        }
        return
      }
      // Once metadata is known, tighten the safety window to clip length + pad.
      const dur = Number(el.duration)
      if (Number.isFinite(dur) && dur > 0) {
        clearClipSafety()
        const ms = Math.min(10000, Math.ceil((dur / Math.max(0.5, el.playbackRate)) * 1000) + 800)
        clipSafetyTimer = window.setTimeout(finish, ms)
      }
    },
    () => {
      finish()
    },
  )
}

async function fetchClip(text: string, speaker: string, signal?: AbortSignal): Promise<Blob | null> {
  const who = String(speaker || '').trim()
  const cleaned = (text || '').trim()
  if (!cleaned || !who) return null
  const voice = voiceForSpeaker(who)
  const res = await fetch(`${AGENT_API_BASE}/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({ text: cleaned, speaker: who, voice }),
  })
  if (!res.ok) return null
  const buf = await res.arrayBuffer()
  if (!buf.byteLength) return null
  const blob = new Blob([buf], { type: 'audio/mpeg' })
  rememberClip(cacheKey(cleaned, who, voice), blob)
  return blob
}

/**
 * Make sure a spoken line is in the shared cache before the subtitle shows.
 * Returns false for narrator / muted / failed fetch (text-only hold).
 */
export async function ensureVoiceLine(text: string, speaker: string): Promise<boolean> {
  const cleaned = (text || '').trim()
  const who = String(speaker || '').trim()
  if (!cleaned || !who || isSilentNarrator(who)) {
    return false
  }
  if (!isVoiceEnabled()) return false
  const key = lineKey(who, cleaned)
  if (clipCache.has(key)) return true
  const existing = pending.get(key)
  if (existing) return existing

  const job = (async () => {
    try {
      const blob = await fetchClip(cleaned, who)
      return !!blob
    } catch {
      return false
    } finally {
      pending.delete(key)
    }
  })()
  pending.set(key, job)
  return job
}

/** Warm many lines without blocking the story loop on the whole list. */
export async function preloadSpokenLines(
  lines: Array<{ speaker: string; text: string }>,
): Promise<void> {
  if (!isVoiceEnabled()) return
  const unique = new Map<string, { speaker: string; text: string }>()
  for (const line of lines) {
    const text = (line.text || '').trim()
    const speaker = (line.speaker || '').trim()
    if (!text || !speaker || isSilentNarrator(speaker)) continue
    unique.set(lineKey(speaker, text), { speaker, text })
  }
  const jobs = [...unique.values()]
  for (let i = 0; i < jobs.length; i += PRELOAD_BATCH) {
    await Promise.all(jobs.slice(i, i + PRELOAD_BATCH).map((l) => ensureVoiceLine(l.text, l.speaker)))
  }
}

/** Fire-and-forget warm for the next few lines while the current one plays. */
export function warmSpokenLines(lines: Array<{ speaker: string; text: string }>): void {
  if (!isVoiceEnabled() || !lines.length) return
  void Promise.all(lines.map((l) => ensureVoiceLine(l.text, l.speaker)))
}

/**
 * Speak a dialogue line. The subtitle is already on screen.
 * A second line stops the first so two clips never play together.
 * Prefer ensureVoiceLine() before calling so this never waits on the network.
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

  if (isSilentNarrator(who) || !isVoiceEnabled()) {
    stopVoice()
    onEnd?.()
    return
  }

  stopVoice()
  const token = playToken
  const key = lineKey(who, cleaned)
  let settled = false
  const done = () => {
    if (settled || token !== playToken) return
    settled = true
    clearWait()
    onEnd?.()
  }

  const cached = clipCache.get(key)
  if (cached) {
    playClip(cached, token, done, who)
    return
  }

  // In-flight preload: wait for it briefly instead of starting a second fetch.
  const inflight = pending.get(key)
  if (inflight) {
    waitTimer = window.setTimeout(() => {
      if (token !== playToken || settled) return
      done()
    }, LIVE_GIVE_UP_MS)
    void inflight.then((ok) => {
      if (token !== playToken || settled) return
      const blob = clipCache.get(key)
      if (ok && blob) {
        clearWait()
        playClip(blob, token, done, who)
        return
      }
      done()
    })
    return
  }

  let gaveUp = false
  fetchAbort = new AbortController()
  const signal = fetchAbort.signal
  waitTimer = window.setTimeout(() => {
    if (token !== playToken || settled) return
    gaveUp = true
    done()
  }, LIVE_GIVE_UP_MS)

  void (async () => {
    try {
      const blob = await fetchClip(cleaned, who, signal)
      if (token !== playToken) return
      if (!blob) {
        if (!gaveUp) done()
        return
      }
      if (gaveUp || token !== playToken) return
      clearWait()
      playClip(blob, token, done, who)
    } catch {
      if (token === playToken && !gaveUp) done()
    }
  })()
}

/** Tap-to-skip: cancel current line. */
export function skipVoiceLine(): void {
  stopVoice()
}
