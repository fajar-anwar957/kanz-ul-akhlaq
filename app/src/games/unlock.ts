import { dayOfYear } from '../lib/date'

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

export function unlockedGames(date: string, missionsDone: number): GameId[] {
  const start = dayOfYear(date) % GAME_IDS.length
  const count = Math.max(1, Math.min(GAME_IDS.length, 1 + missionsDone))
  const ids: GameId[] = []
  for (let i = 0; i < count; i += 1) ids.push(GAME_IDS[(start + i) % GAME_IDS.length])
  return ids
}

export function isGameId(value: string): value is GameId {
  return (GAME_IDS as readonly string[]).includes(value)
}
