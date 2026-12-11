import { Howl } from 'howler'
import { useSettings } from './state/settings'

export type SoundName = 'tap' | 'coin' | 'success' | 'page' | 'meow'

const files: Record<SoundName, string> = {
  tap: '/audio/tap.wav',
  coin: '/audio/coin.wav',
  success: '/audio/success.wav',
  page: '/audio/page.wav',
  meow: '/audio/meow.wav',
}

const cache = new Map<SoundName, Howl>()
const ready = new Map<SoundName, boolean>()
let music: Howl | null = null
let musicOk = false

function make(src: string, loop = false, volume = 0.55): Howl {
  return new Howl({
    src: [src],
    loop,
    volume,
    preload: true,
    html5: false,
    onloaderror: () => undefined,
  })
}

function howl(name: SoundName): Howl {
  let sound = cache.get(name)
  if (!sound) {
    sound = make(files[name])
    sound.on('load', () => ready.set(name, true))
    sound.on('loaderror', () => ready.set(name, false))
    cache.set(name, sound)
  }
  return sound
}

export function play(name: SoundName): void {
  try {
    if (!useSettings.getState().sound) return
    const sound = howl(name)
    if (ready.get(name) === false) return
    sound.play()
  } catch {
    /* missing audio stays quiet */
  }
}

export function startMusic(): void {
  try {
    if (!useSettings.getState().music) return
    if (!music) {
      music = make('/audio/music.wav', true, 0.22)
      music.on('load', () => {
        musicOk = true
      })
      music.on('loaderror', () => {
        musicOk = false
      })
    }
    if (musicOk === false && music.state() === 'unloaded') return
    if (!music.playing()) music.play()
  } catch {
    /* music is optional */
  }
}

export function stopMusic(): void {
  try {
    music?.stop()
  } catch {
    /* ignore */
  }
}

export function syncMusic(home: boolean): void {
  if (home && useSettings.getState().music) startMusic()
  else stopMusic()
}
