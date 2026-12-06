/**
 * Natural dialogue voices via agent POST /tts (edge-tts).
 * Narration is text-only. No browser speechSynthesis fallback.
 */
import { gameSettings } from '../game/gameSettings'
import { gameState } from '../state/gameState'
import { AGENT_API_BASE } from '../game/agentConfig'

export type VoiceSpeaker = string

/** Matches agent/tts.py VOICE_MAP — listed for the client summary. */
export const CHARACTER_VOICES: Record<string, string> = {
  Yusuf: 'en-GB-MaisieNeural',
  Mariyam: 'en-GB-MaisieNeural',
  Bilal: 'en-GB-ThomasNeural',
  Shamma: 'en-GB-MaisieNeural',
  Ammi: 'en-IN-NeerjaNeural',
  Abbu: 'en-IN-PrabhatNeural',
  'Dada Jan': 'en-GB-RyanNeural',
  'Dadi Jan': 'en-IN-NeerjaNeural',
  'Aunty Amina': 'en-IN-NeerjaNeural',
  'Uncle Saeed': 'en-IN-PrabhatNeural',
  'Professor Aslam': 'en-GB-RyanNeural',
}

let audio: HTMLAudioElement | null = null
let playToken = 0
let objectUrl: string | null = null

export function stopVoice(): void {
  playToken++
  if (audio) {
    try {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    } catch {
      /* ignore */
    }
    audio = null
  }
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl)
    objectUrl = null
  }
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
  for (const [k, v] of Object.entries(CHARACTER_VOICES)) {
    if (lower.includes(k.toLowerCase())) return v
  }
  return undefined
}

/**
 * Speak a dialogue line while it is on screen.
 * Narrator / empty speaker → text only (no audio).
 * If /tts is offline → text only (never speechSynthesis).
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
  const isNarrator =
    !who ||
    /^narrator$/i.test(who) ||
    who.toLowerCase() === 'narration'

  // Narration: text only
  if (isNarrator) {
    stopVoice()
    onEnd?.()
    return
  }

  if (!isVoiceEnabled()) {
    stopVoice()
    onEnd?.()
    return
  }

  stopVoice()
  const token = playToken
  const voice = voiceForSpeaker(who)

  void (async () => {
    try {
      const res = await fetch(`${AGENT_API_BASE}/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: cleaned, speaker: who, voice }),
      })
      if (!res.ok) {
        onEnd?.()
        return
      }
      if (token !== playToken) {
        onEnd?.()
        return
      }
      const buf = await res.arrayBuffer()
      if (token !== playToken) {
        onEnd?.()
        return
      }
      const blob = new Blob([buf], { type: 'audio/mpeg' })
      objectUrl = URL.createObjectURL(blob)
      const el = new Audio(objectUrl)
      audio = el
      el.volume = Math.max(0, Math.min(1, gameSettings.get().voiceVolume ?? 0.85))
      el.onended = () => {
        if (token === playToken) {
          stopVoice()
          onEnd?.()
        }
      }
      el.onerror = () => {
        if (token === playToken) {
          stopVoice()
          onEnd?.()
        }
      }
      await el.play()
    } catch {
      // Offline /tts — stay silent (text already on screen)
      if (token === playToken) onEnd?.()
    }
  })()
}

/** Tap-to-skip: cancel current line. */
export function skipVoiceLine(): void {
  stopVoice()
}
