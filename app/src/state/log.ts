import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { LogItem } from '../types'

type LogState = {
  byChild: Record<string, LogItem[]>
  add: (childId: string, item: LogItem) => void
  addMany: (childId: string, items: LogItem[]) => void
  replace: (childId: string, items: LogItem[]) => void
  read: (childId: string) => LogItem[]
  hardReset: () => void
}

export const useLog = create<LogState>()(
  persist(
    (set, get) => ({
      byChild: {},
      add: (childId, item) =>
        set((state) => {
          const prev = state.byChild[childId] ?? []
          return { byChild: { ...state.byChild, [childId]: [...prev, item].slice(-300) } }
        }),
      addMany: (childId, items) =>
        set((state) => {
          const prev = state.byChild[childId] ?? []
          return { byChild: { ...state.byChild, [childId]: [...prev, ...items].slice(-300) } }
        }),
      replace: (childId, items) => set((state) => ({ byChild: { ...state.byChild, [childId]: items.slice(-300) } })),
      read: (childId) => get().byChild[childId] ?? [],
      hardReset: () => set({ byChild: {} }),
    }),
    { name: 'kanz.log' },
  ),
)
