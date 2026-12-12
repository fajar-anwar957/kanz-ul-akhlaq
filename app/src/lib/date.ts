export function todayKey(d = new Date()): string {
  const z = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`
}

export function parseKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y || 2026, (m || 1) - 1, d || 1)
}

export function addDays(key: string, n: number): string {
  const dt = parseKey(key)
  dt.setDate(dt.getDate() + n)
  return todayKey(dt)
}

export function dayOfYear(key: string): number {
  const dt = parseKey(key)
  const start = new Date(dt.getFullYear(), 0, 0)
  return Math.floor((dt.getTime() - start.getTime()) / 86400000)
}

export function weekdayIndex(key: string): number {
  const day = parseKey(key).getDay()
  return day === 0 ? 6 : day - 1
}

export function weekDates(key: string): string[] {
  const monday = addDays(key, -weekdayIndex(key))
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i))
}

export function hashString(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function timeBand(d = new Date()): 'morning' | 'afternoon' | 'evening' | 'night' {
  const h = d.getHours()
  if (h >= 5 && h < 11) return 'morning'
  if (h >= 11 && h < 16) return 'afternoon'
  if (h >= 16 && h < 19) return 'evening'
  return 'night'
}

export function formatTime(d: Date): string {
  const z = (n: number) => String(n).padStart(2, '0')
  let h = d.getHours()
  const min = z(d.getMinutes())
  const ap = h >= 12 ? 'PM' : 'AM'
  h = h % 12
  if (h === 0) h = 12
  return `${h}:${min} ${ap}`
}

export function uid(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return `${prefix}_${crypto.randomUUID()}`
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}
