import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { DayPlan, Mission, Story } from '../types'

type DayState = {
  byChild: Record<string, Record<string, DayPlan>>
  savePlan: (childId: string, plan: DayPlan) => void
  patch: (childId: string, date: string, patch: Partial<DayPlan>) => void
  hardReset: () => void
}

export const useDay = create<DayState>()(
  persist(
    (set) => ({
      byChild: {},
      savePlan: (childId, plan) =>
        set((state) => ({
          byChild: {
            ...state.byChild,
            [childId]: { ...(state.byChild[childId] ?? {}), [plan.date]: plan },
          },
        })),
      patch: (childId, date, patch) =>
        set((state) => {
          const current = state.byChild[childId]?.[date]
          if (!current) return state
          return {
            byChild: {
              ...state.byChild,
              [childId]: {
                ...state.byChild[childId],
                [date]: { ...current, ...patch },
              },
            },
          }
        }),
      hardReset: () => set({ byChild: {} }),
    }),
    { name: 'kanz.day' },
  ),
)

export function readPlan(childId: string, date: string): DayPlan | null {
  return useDay.getState().byChild[childId]?.[date] ?? null
}

export function listMissions(plan: DayPlan): Mission[] {
  return plan.together ? [...plan.missions, plan.together] : plan.missions
}

export function storyOf(plan: DayPlan): Story {
  return plan.story
}
