import { dayOfYear } from '../lib/date'
import { FAITH_GAMES, faithOn } from '../lib/faith'

export const GAME_IDS = [
  'find-billu',
  'good-or-not',
  'wudu',
  'salah',
  'dua-memory',
  'kitchen',
  'farm',
  'runner',
  'lost-found',
  'letters',
] as const

export type GameId = (typeof GAME_IDS)[number]

/** Games shown in this build. Faith games (wudu, salah, dua) only when faith features are on. */
export function playableGames(): GameId[] {
  return GAME_IDS.filter((id) => faithOn() || !FAITH_GAMES.has(id))
}

export function unlockedGames(date: string, missionsDone: number): GameId[] {
  const list = playableGames()
  const start = dayOfYear(date) % list.length
  const count = Math.max(1, Math.min(list.length, 1 + missionsDone))
  const ids: GameId[] = []
  for (let i = 0; i < count; i += 1) ids.push(list[(start + i) % list.length])
  return ids
}

export function isGameId(value: string): value is GameId {
  return (GAME_IDS as readonly string[]).includes(value)
}
