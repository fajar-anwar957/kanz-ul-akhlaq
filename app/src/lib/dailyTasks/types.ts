import { faithOn } from '../faith'
export type TaskStatus = 'todo' | 'waiting' | 'done'

export interface DailyTaskDef {
  id: string
  title: string
  emoji: string
}

export interface TaskDayState {
  status: TaskStatus
  /** local object URL or data URL for preview only */
  photoPreview?: string
  /** afternoon, dinner, or bed — set when a child schedules the deed */
  scheduled?: string
}

export interface DayRecord {
  tasks: Record<string, TaskDayState>
}

export interface DailyTasksStore {
  /** keyed by YYYY-MM-DD */
  byDate: Record<string, DayRecord>
}

export const STATUS_LABEL: Record<TaskStatus, string> = {
  todo: 'To do',
  waiting: 'Waiting for check',
  done: 'Done',
}

export const DEFAULT_TASKS: DailyTaskDef[] = [
  { id: 'help_mama', title: 'Help Mama today', emoji: '💛' },
  { id: 'water_plants', title: 'Water the plants', emoji: '🌱' },
  { id: 'tidy_bedroom', title: 'Tidy your bedroom', emoji: '🛏️' },
  faithOn()
    ? { id: 'say_bismillah', title: 'Say Bismillah before eating', emoji: '🍽️' }
    : { id: 'thank_for_food', title: 'Say thank you for your food', emoji: '🍽️' },
  { id: 'feed_hens', title: 'Feed the hens', emoji: '🐔' },
  { id: 'kind_words', title: 'Use kind words today', emoji: '🗣️' },
]
