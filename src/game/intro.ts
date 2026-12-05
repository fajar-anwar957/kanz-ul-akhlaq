import type { UIController } from '../ui/ui'
import { sound } from '../audio/sound'

export interface IntroController {
  start(): void
  skip(): void
  update(dt: number): boolean
  dispose(): void
  /** Resume intro audio after a user gesture (autoplay policies). */
  ensureAudio(): void
  readonly done: boolean
}

interface IntroConfig {
  video: string
  sound: string
  titleFadeStart: number
  titleFadeDuration: number
  playFadeDelay?: number
}

const INTRO_BASE = '/intro/'

const DEFAULT_CONFIG: IntroConfig = {
  video: 'intro.mp4',
  sound: 'intro_theme.mp3',
  titleFadeStart: 1.5,
  titleFadeDuration: 1.0,
  playFadeDelay: 0.45,
}

/**
 * Full-screen video intro (no 3D). Tuned via /intro/intro.json.
 */
export async function createIntro(ui: UIController): Promise<IntroController> {
  const config = await loadIntroConfig()
  const videoSrc = resolveIntroAsset(config.video)
  const soundSrc = resolveIntroAsset(config.sound)

  let elapsed = 0
  let done = false
  let titleShown = false
  let playShown = false
  let active = false
  let audioStarted = false
  const playAt = config.titleFadeStart + config.titleFadeDuration + (config.playFadeDelay ?? 0.45)

  function start(): void {
    active = true
    done = false
    elapsed = 0
    titleShown = false
    playShown = false
    audioStarted = false

    ui.showIntro({
      videoSrc,
      titleFadeDuration: config.titleFadeDuration,
    })
    void tryPlayAudio(0)
  }

  function ensureAudio(): void {
    if (!active || done) return
    sound.resume()
    ui.resumeIntroVideo()
    if (!audioStarted || !sound.isIntroThemePlaying()) {
      void tryPlayAudio(elapsed)
    }
  }

  async function tryPlayAudio(offsetSec: number): Promise<void> {
    await sound.playIntroTheme(soundSrc, offsetSec)
    audioStarted = sound.isIntroThemePlaying()
  }

  function skip(): void {
    finish()
  }

  function finish(): void {
    if (done) return
    done = true
    active = false
    sound.stopIntroTheme()
    ui.stopIntroMedia()
    if (!titleShown) {
      titleShown = true
      ui.revealIntroTitle()
    }
    if (!playShown) {
      playShown = true
      ui.revealIntroPlay()
    }
  }

  function update(dt: number): boolean {
    if (!active || done) return done
    elapsed += dt

    if (!titleShown && elapsed >= config.titleFadeStart) {
      titleShown = true
      ui.revealIntroTitle()
    }
    if (!playShown && elapsed >= playAt) {
      playShown = true
      ui.revealIntroPlay()
    }
    return done
  }

  function dispose(): void {
    sound.stopIntroTheme()
    ui.stopIntroMedia()
    active = false
  }

  return {
    start,
    skip,
    update,
    dispose,
    ensureAudio,
    get done() {
      return done
    },
  }
}

async function loadIntroConfig(): Promise<IntroConfig> {
  try {
    const res = await fetch(`${INTRO_BASE}intro.json`)
    if (!res.ok) throw new Error(`intro.json ${res.status}`)
    const raw = (await res.json()) as Partial<IntroConfig>
    return { ...DEFAULT_CONFIG, ...raw }
  } catch (err) {
    console.warn('Could not load /intro/intro.json, using defaults.', err)
    return DEFAULT_CONFIG
  }
}

function resolveIntroAsset(file: string): string {
  if (file.startsWith('/') || file.startsWith('http')) return file
  return `${INTRO_BASE}${file}`
}
