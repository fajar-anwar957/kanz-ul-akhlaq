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

  /** Soft hen cluck — procedural so we need no extra audio file. */
  playCluck(volume = 0.25): void {
    this.playTone(380 + Math.random() * 120, 0.16, volume, 'triangle', 220)
  }

  /** Soft kitten meow. */
  playMeow(volume = 0.18): void {
    this.playTone(720 + Math.random() * 80, 0.14, volume, 'sine', 420)
  }

  /** Soft friendly bark. */
  playBark(volume = 0.2): void {
    this.playTone(160 + Math.random() * 40, 0.12, volume, 'square', 90)
  }

  /** Short procedural tone (animals / UI). */
  playTone(
    freq = 440,
    duration = 0.12,
    volume = 0.2,
    type: OscillatorType = 'sine',
    endFreq?: number,
  ): void {
    if (!gameState.soundEnabled) return
    const ctx = this.ensureCtx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = type
    const now = ctx.currentTime
    osc.frequency.setValueAtTime(freq, now)
    if (endFreq != null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), now + duration)
    }
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.001, volume * gameSettings.get().sfxVolume),
      now + 0.02,
    )
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + duration + 0.02)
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

  private placeNodes: AudioNode[] = []
  private placeKind: string | null = null

  startAmbient(): void {
    if (!gameState.soundEnabled || this.ambientPlaying) return
    const ctx = this.ensureCtx()
    this.ambientGain = ctx.createGain()
    this.ambientGain.gain.value = 0.22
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

    this.startPlaceAmbient('soft')
  }

  /**
   * Soft place beds — birds / kitchen hum / playground chatter / distant traffic.
   * No music. Procedural so we never depend on missing files.
   */
  startPlaceAmbient(
    kind: 'birds' | 'kitchen' | 'playground' | 'city' | 'mosque' | 'soft',
  ): void {
    if (!gameState.soundEnabled) return
    if (this.placeKind === kind && this.ambientPlaying) return
    this.stopPlaceAmbient()
    const ctx = this.ensureCtx()
    if (!this.ambientGain) {
      this.ambientGain = ctx.createGain()
      this.ambientGain.gain.value = 0.2
      this.ambientGain.connect(ctx.destination)
    }
    this.placeKind = kind
    this.ambientPlaying = true
    const master = this.ambientGain

    const noise = () => {
      const bufferSize = 2 * ctx.sampleRate
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate)
      const data = buffer.getChannelData(0)
      for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1
      const src = ctx.createBufferSource()
      src.buffer = buffer
      src.loop = true
      return src
    }

    if (kind === 'birds' || kind === 'soft') {
      // Gentle filtered air + occasional high chirps
      const n = noise()
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = kind === 'birds' ? 2400 : 800
      bp.Q.value = 0.7
      const g = ctx.createGain()
      g.gain.value = kind === 'birds' ? 0.035 : 0.025
      n.connect(bp)
      bp.connect(g)
      g.connect(master)
      try {
        n.start()
      } catch {
        /* AudioBufferSource may be unavailable before unlock */
      }
      this.placeNodes.push(n, bp, g)
      if (kind === 'birds') {
        for (const f of [3200, 3800, 4100]) {
          const osc = ctx.createOscillator()
          const og = ctx.createGain()
          osc.type = 'sine'
          osc.frequency.value = f
          og.gain.value = 0
          osc.connect(og)
          og.connect(master)
          osc.start()
          // Soft chirp envelope loop via gain automation
          const now = ctx.currentTime
          for (let i = 0; i < 8; i++) {
            const t = now + 1.5 + i * 2.7 + Math.random()
            og.gain.setValueAtTime(0, t)
            og.gain.linearRampToValueAtTime(0.04, t + 0.05)
            og.gain.exponentialRampToValueAtTime(0.001, t + 0.25)
          }
          this.placeNodes.push(osc, og)
        }
      }
    } else if (kind === 'kitchen') {
      const n = noise()
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 420
      const g = ctx.createGain()
      g.gain.value = 0.04
      n.connect(lp)
      lp.connect(g)
      g.connect(master)
      n.start()
      const hum = ctx.createOscillator()
      const hg = ctx.createGain()
      hum.type = 'sine'
      hum.frequency.value = 60
      hg.gain.value = 0.03
      hum.connect(hg)
      hg.connect(master)
      hum.start()
      this.placeNodes.push(n, lp, g, hum, hg)
    } else if (kind === 'playground') {
      const n = noise()
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 1200
      bp.Q.value = 0.5
      const g = ctx.createGain()
      g.gain.value = 0.045
      n.connect(bp)
      bp.connect(g)
      g.connect(master)
      n.start()
      this.placeNodes.push(n, bp, g)
      for (const f of [520, 660, 780]) {
        const osc = ctx.createOscillator()
        const og = ctx.createGain()
        osc.type = 'triangle'
        osc.frequency.value = f
        og.gain.value = 0.012
        osc.connect(og)
        og.connect(master)
        osc.start()
        this.placeNodes.push(osc, og)
      }
    } else if (kind === 'city') {
      const n = noise()
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 280
      const g = ctx.createGain()
      g.gain.value = 0.055
      n.connect(lp)
      lp.connect(g)
      g.connect(master)
      n.start()
      this.placeNodes.push(n, lp, g)
    } else if (kind === 'mosque') {
      const n = noise()
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 500
      const g = ctx.createGain()
      g.gain.value = 0.03
      n.connect(lp)
      lp.connect(g)
      g.connect(master)
      n.start()
      const drone = ctx.createOscillator()
      const dg = ctx.createGain()
      drone.type = 'sine'
      drone.frequency.value = 110
      dg.gain.value = 0.02
      drone.connect(dg)
      dg.connect(master)
      drone.start()
      this.placeNodes.push(n, lp, g, drone, dg)
    }
  }

  stopPlaceAmbient(): void {
    for (const n of this.placeNodes) {
      try {
        if ('stop' in n && typeof (n as AudioScheduledSourceNode).stop === 'function') {
          ;(n as AudioScheduledSourceNode).stop()
        }
      } catch {
        /* already stopped */
      }
      try {
        n.disconnect()
      } catch {
        /* */
      }
    }
    this.placeNodes = []
    this.placeKind = null
  }

  stopAmbient(): void {
    this.stopPlaceAmbient()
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

  /** Short door creak/click — procedural. */
  playDoor(volume = 0.4): void {
    if (!gameState.soundEnabled) return
    const ctx = this.ensureCtx()
    const now = ctx.currentTime
    const vol = volume * gameSettings.get().sfxVolume
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'square'
    osc.frequency.setValueAtTime(180, now)
    osc.frequency.exponentialRampToValueAtTime(90, now + 0.12)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, vol), now + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.2)
    this.play('click', volume * 0.35)
  }

  /** Soft cushion sit thump. */
  playSit(volume = 0.35): void {
    if (!gameState.soundEnabled) return
    const ctx = this.ensureCtx()
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(120, now)
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.15)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.001, volume * gameSettings.get().sfxVolume),
      now + 0.02,
    )
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.22)
  }

  /** Light pickup blip. */
  playPickup(volume = 0.4): void {
    if (!gameState.soundEnabled) return
    const ctx = this.ensureCtx()
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(520, now)
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.1)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.001, volume * gameSettings.get().sfxVolume),
      now + 0.015,
    )
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.15)
  }

  /** Soft cow low — for yard animals. */
  playMoo(volume = 0.22): void {
    if (!gameState.soundEnabled) return
    const ctx = this.ensureCtx()
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(140, now)
    osc.frequency.exponentialRampToValueAtTime(90, now + 0.35)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.001, volume * gameSettings.get().sfxVolume),
      now + 0.05,
    )
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.4)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.42)
  }
}

export const sound = new SoundManager()
