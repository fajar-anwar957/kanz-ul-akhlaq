import { create } from 'zustand'

type SessionState = {
  parentUntil: number
  masha: boolean
  unlockParent: (ms?: number) => void
  lockParent: () => void
  parentOpen: () => boolean
  setMasha: (on: boolean) => void
}

export const useSession = create<SessionState>()((set, get) => ({
  parentUntil: 0,
  masha: false,
  unlockParent: (ms = 5 * 60 * 1000) => set({ parentUntil: Date.now() + ms }),
  lockParent: () => set({ parentUntil: 0 }),
  parentOpen: () => get().parentUntil > Date.now(),
  setMasha: (masha) => set({ masha }),
}))
