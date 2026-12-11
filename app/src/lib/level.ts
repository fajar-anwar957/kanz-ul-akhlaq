export function levelFromXp(xp: number): { level: number; into: number; need: number } {
  let level = 1
  let remain = Math.max(0, xp)
  while (remain >= 100 * level) {
    remain -= 100 * level
    level += 1
    if (level > 99) break
  }
  return { level, into: remain, need: 100 * level }
}

export function starsFromRatio(ratio: number): 0 | 1 | 2 | 3 {
  if (ratio >= 0.85) return 3
  if (ratio >= 0.6) return 2
  if (ratio >= 0.3) return 1
  return 0
}
