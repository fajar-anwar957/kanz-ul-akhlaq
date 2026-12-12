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

/** Background tune removed from the kids app. */
export function startMusic(): void {
  /* no-op: music.wav deleted */
}

export function stopMusic(): void {
  /* no-op */
}

export function syncMusic(_home: boolean): void {
  /* no-op */
}
