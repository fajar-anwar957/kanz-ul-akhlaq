import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type WorldBag = {
  mirror: string[]
  owned: string[]
  room: Record<string, string>
  garden: Record<string, string>
  kurta: string
  capColor: string
  capOn: boolean
  food: Record<string, number>
}

export const emptyWorld = (): WorldBag => ({
  mirror: [],
  owned: [],
  room: {},
  garden: {},
  kurta: '#ffffff',
  capColor: '#3B2A6B',
  capOn: false,
  food: { milk: 2, fish: 2, grass: 1 },
})

type WorldState = {
  byChild: Record<string, WorldBag>
  read: (id: string) => WorldBag
  write: (id: string, bag: WorldBag) => void
  hardReset: () => void
}

export const useWorld = create<WorldState>()(
  persist(
    (set, get) => ({
      byChild: {},
      read: (id) => get().byChild[id] ?? emptyWorld(),
      write: (id, bag) => set((state) => ({ byChild: { ...state.byChild, [id]: bag } })),
      hardReset: () => set({ byChild: {} }),
    }),
    { name: 'kanz.world' },
  ),
)
