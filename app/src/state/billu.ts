import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type BilluNeeds = {
  hunger: number
  fun: number
  clean: number
  sleep: number
  updatedAt: number
}

const fresh = (): BilluNeeds => ({
  hunger: 80,
  fun: 80,
  clean: 80,
  sleep: 80,
  updatedAt: Date.now(),
})

function clampNeed(n: number): number {
  return Math.max(20, Math.min(100, n))
}

type BilluState = {
  byChild: Record<string, BilluNeeds>
  read: (id: string) => BilluNeeds
  tick: (id: string) => void
  bump: (id: string, key: keyof Omit<BilluNeeds, 'updatedAt'>, amount: number) => void
  hardReset: () => void
}

export const useBillu = create<BilluState>()(
  persist(
    (set, get) => ({
      byChild: {},
      read: (id) => get().byChild[id] ?? fresh(),
      tick: (id) =>
        set((state) => {
          const current = state.byChild[id] ?? fresh()
          const hours = Math.max(0, (Date.now() - current.updatedAt) / 3600000)
          if (hours < 0.02) return state
          const next: BilluNeeds = {
            hunger: clampNeed(current.hunger - hours * 6),
            fun: clampNeed(current.fun - hours * 5),
            clean: clampNeed(current.clean - hours * 4),
            sleep: clampNeed(current.sleep - hours * 5),
            updatedAt: Date.now(),
          }
          return { byChild: { ...state.byChild, [id]: next } }
        }),
      bump: (id, key, amount) =>
        set((state) => {
          const current = state.byChild[id] ?? fresh()
          return {
            byChild: {
              ...state.byChild,
              [id]: { ...current, [key]: clampNeed(current[key] + amount), updatedAt: Date.now() },
            },
          }
        }),
      hardReset: () => set({ byChild: {} }),
    }),
    { name: 'kanz.billu' },
  ),
)

export function billuBubble(needs: BilluNeeds): 'hungry' | 'sleepy' | 'happy' {
  if (needs.hunger < 45) return 'hungry'
  if (needs.sleep < 45) return 'sleepy'
  return 'happy'
}
