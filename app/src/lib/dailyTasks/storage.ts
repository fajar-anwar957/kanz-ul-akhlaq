import { todayKey } from '../date'
import {
  DEFAULT_TASKS,
  type DailyTasksStore,
  type DayRecord,
  type TaskDayState,
  type TaskStatus,
} from './types'

/** Same key as the old game site so progress carries over. */
const STORAGE_KEY = 'kanz_daily_tasks_v1'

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
    /* quota / private mode */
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
  if (!existing || !existing.tasks || typeof existing.tasks !== 'object') {
    const fresh = defaultDayRecord()
    store.byDate[dateKey] = fresh
    return fresh
  }
  // Copy-on-write so React render/useMemo never mutates frozen state in place.
  let changed = false
  const tasks = { ...existing.tasks }
  for (const t of DEFAULT_TASKS) {
    const row = tasks[t.id]
    if (!row || !row.status) {
      tasks[t.id] = { status: 'todo' }
      changed = true
    } else if (row.status !== 'todo' && row.status !== 'waiting' && row.status !== 'done') {
      tasks[t.id] = { ...row, status: 'todo' }
      changed = true
    }
  }
  if (changed) {
    const next = { tasks }
    store.byDate[dateKey] = next
    return next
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

export function dayHasDone(store: DailyTasksStore, dateKey: string): boolean {
  const day = store.byDate[dateKey]
  if (!day?.tasks) return false
  return Object.values(day.tasks).some((t) => t.status === 'done')
}

function shiftDay(d: Date, delta: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta)
}

export function computeStreak(store: DailyTasksStore, today = new Date()): number {
  const todayK = todayKey(today)
  let cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate())

  if (!dayHasDone(store, todayK)) {
    cursor = shiftDay(cursor, -1)
  }

  let streak = 0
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

export { todayKey }
