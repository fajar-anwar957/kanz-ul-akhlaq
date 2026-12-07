/**
 * Player-tunable settings persisted in localStorage.
 * Applied immediately when changed.
 */
export interface GameSettings {
  walkSpeedMult: number
  runSpeedMult: number
  cameraDistance: number
  lookSensitivity: number
  invertY: boolean
  sfxVolume: number
  /** Spoken dialogue via agent /tts (edge-tts). Off = text only. */
  voiceEnabled: boolean
  voiceVolume: number
}

export const DEFAULT_SETTINGS: GameSettings = {
  walkSpeedMult: 1,
  runSpeedMult: 1,
  cameraDistance: 0.72, // 0 = near, 1 = far (mapped to zoom range) — prefer full-body
  lookSensitivity: 0.55,
  invertY: false,
  sfxVolume: 0.8,
  voiceEnabled: true,
  voiceVolume: 0.85,
}

const STORAGE_KEY = 'kanz_settings_v1'
const HERO_KEY = 'kanz_hero_v1'

type Listener = (s: GameSettings) => void

class SettingsStore {
  private value: GameSettings = { ...DEFAULT_SETTINGS }
  private listeners = new Set<Listener>()

  constructor() {
    this.load()
  }

  get(): GameSettings {
    return { ...this.value }
  }

  set(partial: Partial<GameSettings>): void {
    this.value = { ...this.value, ...partial }
    this.clamp()
    this.save()
    for (const fn of this.listeners) fn(this.get())
  }

  reset(): void {
    this.value = { ...DEFAULT_SETTINGS }
    this.save()
    for (const fn of this.listeners) fn(this.get())
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  getSavedHero(): 'yusuf' | 'mariyam' | null {
    try {
      const v = localStorage.getItem(HERO_KEY)
      if (v === 'yusuf' || v === 'mariyam') return v
    } catch {
      /* ignore */
    }
    return null
  }

  saveHero(hero: 'yusuf' | 'mariyam'): void {
    try {
      localStorage.setItem(HERO_KEY, hero)
    } catch {
      /* ignore */
    }
  }

  private clamp(): void {
    const s = this.value
    s.walkSpeedMult = clamp(s.walkSpeedMult, 0.5, 2)
    s.runSpeedMult = clamp(s.runSpeedMult, 0.5, 2)
    s.cameraDistance = clamp(s.cameraDistance, 0, 1)
    s.lookSensitivity = clamp(s.lookSensitivity, 0.15, 1.5)
    s.sfxVolume = clamp(s.sfxVolume, 0, 1)
    s.voiceVolume = clamp(s.voiceVolume ?? 0.85, 0, 1)
    s.voiceEnabled = s.voiceEnabled !== false
  }

  private load(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw) as Partial<GameSettings>
      this.value = { ...DEFAULT_SETTINGS, ...parsed }
      this.clamp()
    } catch {
      this.value = { ...DEFAULT_SETTINGS }
    }
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.value))
    } catch {
      /* ignore */
    }
  }
}

function clamp(n: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, n))
}

export const gameSettings = new SettingsStore()
