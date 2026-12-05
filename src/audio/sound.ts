import { gameState } from '../state/gameState'
import { gameSettings } from '../game/gameSettings'

const SOUND_PATHS: Record<string, string> = {
  click: '/sounds/click.wav',
  pop: '/sounds/pop.wav',
  star: '/sounds/star.wav',
  reward: '/sounds/reward.wav',
  level_complete: '/sounds/level_complete.wav',
  chime: '/sounds/chime.wav',
  wrong_soft: '/sounds/wrong_soft.wav',
}

const AMBIENT_PATH = '/sounds/ambient_soft.mp3'

class SoundManager {
  private buffers = new Map<string, AudioBuffer>()
  private ctx: AudioContext | null = null
  private ambientGain: GainNode | null = null
  private ambientSource: AudioBufferSourceNode | null = null
  private ambientBuffer: AudioBuffer | null = null
  private ambientPlaying = false
  private introSource: AudioBufferSourceNode | null = null
  private introGain: GainNode | null = null
  private introBuffer: AudioBuffer | null = null
  private introPath: string | null = null

  private ensureCtx(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext()
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume()
    }
    return this.ctx
  }

  /** Call on a user gesture so intro / SFX can play under browser autoplay rules. */
  resume(): void {
    this.ensureCtx()
  }

  async preload(): Promise<void> {
    const ctx = this.ensureCtx()
    await Promise.all([
      ...Object.entries(SOUND_PATHS).map(async ([key, path]) => {
        try {
          const res = await fetch(path)
          const buf = await res.arrayBuffer()
          const decoded = await ctx.decodeAudioData(buf)
          this.buffers.set(key, decoded)
        } catch {
          console.warn(`Could not load sound: ${key}`)
        }
      }),
      this.loadAmbient(ctx),
    ])
  }

  private async loadAmbient(ctx: AudioContext): Promise<void> {
    try {
      const res = await fetch(AMBIENT_PATH)
      if (!res.ok) throw new Error(`ambient ${res.status}`)
      const arr = await res.arrayBuffer()
      this.ambientBuffer = await ctx.decodeAudioData(arr.slice(0))
    } catch {
      console.warn('Could not load ambient_soft.mp3')
    }
  }

  play(name: string, volume = 0.55): void {
    if (!gameState.soundEnabled) return
    const buffer = this.buffers.get(name)
    if (!buffer) return
    const ctx = this.ensureCtx()
    const src = ctx.createBufferSource()
    const gain = ctx.createGain()
    gain.gain.value = volume * gameSettings.get().sfxVolume
    src.buffer = buffer
    src.connect(gain)
    gain.connect(ctx.destination)
    src.start()
  }

  async playIntroTheme(path = '/intro/intro_theme.mp3', offsetSec = 0): Promise<void> {
    if (!gameState.soundEnabled) return
    if (this.introSource && this.introPath === path) {
      this.ensureCtx()
      return
    }
    this.stopIntroTheme()
    const ctx = this.ensureCtx()
    try {
      if (!this.introBuffer || this.introPath !== path) {
        const res = await fetch(path)
        if (!res.ok) throw new Error(`intro theme ${res.status}`)
        const arr = await res.arrayBuffer()
        this.introBuffer = await ctx.decodeAudioData(arr.slice(0))
        this.introPath = path
      }
      const src = ctx.createBufferSource()
      const gain = ctx.createGain()
      gain.gain.value = 0.62
      src.buffer = this.introBuffer
      src.connect(gain)
      gain.connect(ctx.destination)
      const offset = Math.max(0, Math.min(offsetSec, this.introBuffer.duration - 0.05))
      src.start(0, offset)
      this.introSource = src
      this.introGain = gain
      src.onended = () => {
        if (this.introSource === src) {
          this.introSource = null
          this.introGain = null
        }
      }
    } catch (err) {
      console.warn('Intro theme unavailable; continuing silently.', err)
    }
  }

  isIntroThemePlaying(): boolean {
    return this.introSource !== null
  }

  stopIntroTheme(): void {
    if (this.introSource) {
      try {
        this.introSource.stop()
      } catch {
        /* already stopped */
      }
      this.introSource.disconnect()
      this.introSource = null
    }
    this.introGain?.disconnect()
    this.introGain = null
  }

  startAmbient(): void {
    if (!gameState.soundEnabled || this.ambientPlaying) return
    const ctx = this.ensureCtx()
    this.ambientGain = ctx.createGain()
    this.ambientGain.gain.value = 0.28
    this.ambientGain.connect(ctx.destination)

    if (this.ambientBuffer) {
      const src = ctx.createBufferSource()
      src.buffer = this.ambientBuffer
      src.loop = true
      src.connect(this.ambientGain)
      src.start()
      this.ambientSource = src
      this.ambientPlaying = true
      return
    }

    // Fallback soft pad if the ambient file is missing
    const freqs = [220, 277, 330]
    for (const [i, f] of freqs.entries()) {
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = f
      g.gain.value = 0.08 / (i + 1)
      osc.connect(g)
      g.connect(this.ambientGain)
      osc.start()
    }
    this.ambientPlaying = true
  }

  stopAmbient(): void {
    if (this.ambientSource) {
      try {
        this.ambientSource.stop()
      } catch {
        /* already stopped */
      }
      this.ambientSource.disconnect()
      this.ambientSource = null
    }
    this.ambientGain?.disconnect()
    this.ambientGain = null
    this.ambientPlaying = false
  }

  setEnabled(enabled: boolean): void {
    gameState.soundEnabled = enabled
    if (!enabled) {
      this.stopAmbient()
      this.stopIntroTheme()
    } else if (gameState.phase === 'playing') {
      this.startAmbient()
    }
  }
}

export const sound = new SoundManager()
