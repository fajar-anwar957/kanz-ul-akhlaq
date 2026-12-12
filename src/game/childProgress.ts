/**
 * Per-child progress flags (local). Does not touch agent child_profile.
 */
import type { HeroId } from '../types/data'

const TUTORIAL_KEY = 'kanz_tutorial_done_v1'

type TutorialMap = Partial<Record<HeroId, boolean>>

function read(): TutorialMap {
  try {
    const raw = localStorage.getItem(TUTORIAL_KEY)
    if (!raw) return {}
    return JSON.parse(raw) as TutorialMap
  } catch {
    return {}
  }
}

function write(map: TutorialMap): void {
  try {
    localStorage.setItem(TUTORIAL_KEY, JSON.stringify(map))
  } catch {
    /* ignore */
  }
}

export function isTutorialDone(hero: HeroId): boolean {
  return Boolean(read()[hero])
}

export function setTutorialDone(hero: HeroId, done = true): void {
  const map = read()
  map[hero] = done
  write(map)
}

export function clearTutorialDone(hero?: HeroId): void {
  if (!hero) {
    write({})
    return
  }
  const map = read()
  delete map[hero]
  write(map)
}
