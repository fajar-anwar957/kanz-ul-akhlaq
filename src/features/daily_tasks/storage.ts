import type { DailyTasksStore, DayRecord, TaskDayState, TaskStatus } from './types'
import { DEFAULT_TASKS } from './types'

const STORAGE_KEY = 'kanz_daily_tasks_v1'

export function todayKey(d = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function emptyStore(): DailyTasksStore {
  return { byDate: {} }
}

export function loadStore(): DailyTasksStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return emptyStore()
    const parsed = JSON.parse(raw) as Partial<DailyTasksStore>
    if (!parsed || typeof parsed !== 'object' || !parsed.byDate || typeof parsed.byDate !== 'object') {
      return emptyStore()
    }
    return { byDate: parsed.byDate }
  } catch {
    return emptyStore()
  }
}

export function saveStore(store: DailyTasksStore): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store))
  } catch {
    /* quota / private mode — ignore */
  }
}

function defaultDayRecord(): DayRecord {
  const tasks: Record<string, TaskDayState> = {}
  for (const t of DEFAULT_TASKS) {
    tasks[t.id] = { status: 'todo' }
  }
  return { tasks }
}

export function getDayRecord(store: DailyTasksStore, dateKey: string): DayRecord {
  const existing = store.byDate[dateKey]
  if (!existing || !existing.tasks) {
    const fresh = defaultDayRecord()
    store.byDate[dateKey] = fresh
    return fresh
  }
  // Ensure every default task exists (handles empty / partial storage)
  for (const t of DEFAULT_TASKS) {
    if (!existing.tasks[t.id]) {
      existing.tasks[t.id] = { status: 'todo' }
    }
  }
  return existing
}

export function setTaskState(
  store: DailyTasksStore,
  dateKey: string,
  taskId: string,
  patch: Partial<TaskDayState>,
): DayRecord {
  const day = getDayRecord(store, dateKey)
  const prev = day.tasks[taskId] || { status: 'todo' as TaskStatus }
  day.tasks[taskId] = { ...prev, ...patch }
  store.byDate[dateKey] = day
  saveStore(store)
  return day
}

/** A calendar day "counts" when at least one task is Done. */
export function dayHasDone(store: DailyTasksStore, dateKey: string): boolean {
  const day = store.byDate[dateKey]
  if (!day?.tasks) return false
  return Object.values(day.tasks).some((t) => t.status === 'done')
}

function shiftDay(d: Date, delta: number): Date {
  const n = new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta)
  return n
}

/**
 * Streak = consecutive days ending at today (or yesterday if today has no Done yet)
 * where each day has ≥1 Done. A missed day resets the streak.
 */
export function computeStreak(store: DailyTasksStore, today = new Date()): number {
  const todayK = todayKey(today)
  let cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate())

  // If today has nothing Done yet, start counting from yesterday
  // (streak still "alive" until the day ends without a Done).
  if (!dayHasDone(store, todayK)) {
    cursor = shiftDay(cursor, -1)
  }

  let streak = 0
  // Walk back; stop at first miss (or empty day with no Done)
  for (let i = 0; i < 365; i++) {
    const key = todayKey(cursor)
    if (!dayHasDone(store, key)) break
    streak++
    cursor = shiftDay(cursor, -1)
  }
  return streak
}

export interface MiniDay {
  key: string
  label: string
  done: boolean
  isToday: boolean
}

/** Last 7 days inclusive of today (oldest → newest). */
export function lastSevenDays(store: DailyTasksStore, today = new Date()): MiniDay[] {
  const days: MiniDay[] = []
  const labels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  for (let i = 6; i >= 0; i--) {
    const d = shiftDay(
      new Date(today.getFullYear(), today.getMonth(), today.getDate()),
      -i,
    )
    const key = todayKey(d)
    days.push({
      key,
      label: labels[d.getDay()],
      done: dayHasDone(store, key),
      isToday: i === 0,
    })
  }
  return days
}

export function countDone(day: DayRecord): number {
  return Object.values(day.tasks).filter((t) => t.status === 'done').length
}
