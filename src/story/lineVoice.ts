/**
 * Warm episode voice clips while the loading card is up, then play them
 * without waiting on the network mid-line.
 */
import { AGENT_API_BASE } from '../game/agentConfig'
import { gameSettings } from '../game/gameSettings'
import { isVoiceEnabled, stopVoice } from '../audio/voice'

const cache = new Map<string, string>()
const pending = new Map<string, Promise<void>>()

let audio: HTMLAudioElement | null = null
let token = 0

function lineKey(speaker: string, text: string): string {
  return `${speaker.trim().toLowerCase()}|${text.trim()}`
}

async function primeOne(speaker: string, text: string): Promise<void> {
  const key = lineKey(speaker, text)
  if (!text.trim() || cache.has(key)) return
  const existing = pending.get(key)
  if (existing) return existing
  const job = (async () => {
    const ctrl = new AbortController()
    const timer = window.setTimeout(() => ctrl.abort(), 8000)
    try {
      const res = await fetch(`${AGENT_API_BASE}/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({ text: text.trim(), speaker }),
      })
      if (!res.ok) return
      const buf = await res.arrayBuffer()
      if (!buf.byteLength) return
      cache.set(key, URL.createObjectURL(new Blob([buf], { type: 'audio/mpeg' })))
    } catch {
      /* Text still shows if a clip never arrives. */
    } finally {
      window.clearTimeout(timer)
      pending.delete(key)
    }
  })()
  pending.set(key, job)
  await job
}

/** Fetch every spoken line once. Narration is skipped (text only). */
export async function preloadVoiceLines(
  lines: Array<{ speaker: string; text: string }>,
): Promise<void> {
  if (!isVoiceEnabled()) return
  const unique = new Map<string, { speaker: string; text: string }>()
  for (const line of lines) {
    const text = (line.text || '').trim()
    const speaker = (line.speaker || '').trim()
    if (!text || !speaker || /^narrator$/i.test(speaker)) continue
    unique.set(lineKey(speaker, text), { speaker, text })
  }
  const jobs = [...unique.values()]
  const batch = 4
  for (let i = 0; i < jobs.length; i += batch) {
    await Promise.all(jobs.slice(i, i + batch).map((l) => primeOne(l.speaker, l.text)))
  }
}

export function stopCachedVoice(): void {
  token++
  if (!audio) return
  try {
    audio.pause()
    audio.onended = null
    audio.onerror = null
  } catch {
    /* ignore */
  }
  audio = null
}

/**
 * Play a preloaded clip. Returns false when nothing is cached so the caller
 * can fall back to a live request.
 */
export function playCachedLine(
  text: string,
  speaker: string,
  onEnd?: () => void,
): boolean {
  const url = cache.get(lineKey(speaker, text))
  if (!url || !isVoiceEnabled()) return false
  stopVoice()
  stopCachedVoice()
  const my = token
  const el = new Audio(url)
  audio = el
  el.volume = Math.max(0, Math.min(1, gameSettings.get().voiceVolume ?? 0.85))
  el.onended = () => {
    if (my === token) {
      audio = null
      onEnd?.()
    }
  }
  el.onerror = () => {
    if (my === token) {
      audio = null
      onEnd?.()
    }
  }
  void el.play().catch(() => {
    if (my === token) onEnd?.()
  })
  return true
}
