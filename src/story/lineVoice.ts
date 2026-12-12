/**
 * Story voice helpers — thin wrappers around the shared TTS cache in audio/voice.
 * Kept so older imports keep working; new code should prefer voice.ts directly.
 */
import {
  ensureVoiceLine,
  hasVoiceLine,
  isVoiceEnabled,
  preloadSpokenLines,
  speakLine,
  stopVoice,
  warmSpokenLines,
} from '../audio/voice'

export { ensureVoiceLine, hasVoiceLine, warmSpokenLines }

/** Fetch every spoken line once. Narration is skipped (text only). */
export async function preloadVoiceLines(
  lines: Array<{ speaker: string; text: string }>,
): Promise<void> {
  await preloadSpokenLines(lines)
}

export function stopCachedVoice(): void {
  stopVoice()
}

/**
 * Play a line from the shared cache. Returns false when nothing is ready so
 * the caller can fall back to a live speakLine (which also shares that cache).
 */
export function playCachedLine(
  text: string,
  speaker: string,
  onEnd?: () => void,
): boolean {
  if (!isVoiceEnabled() || !hasVoiceLine(text, speaker)) return false
  speakLine(text, speaker, onEnd)
  return true
}
