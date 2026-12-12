import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Child, Lang } from '../types'

type ProfileState = {
  onboarded: boolean
  pinHash: string
  activeId: string
  language: Lang
  children: Child[]
  complete: (child: Child, pinHash: string, language: Lang) => void
  addChild: (child: Child) => void
  setActive: (id: string) => void
  setLanguage: (language: Lang) => void
  patchActive: (patch: Partial<Child>) => void
  setScores: (scores: Record<string, number>) => void
  hardReset: () => void
}

const empty = {
  onboarded: false,
  pinHash: '',
  activeId: '',
  language: 'en' as Lang,
  children: [] as Child[],
}

export const useProfile = create<ProfileState>()(
  persist(
    (set) => ({
      ...empty,
      complete: (child, pinHash, language) =>
        set({
          onboarded: true,
          pinHash,
          activeId: child.id,
          language,
          children: [child],
        }),
      addChild: (child) =>
        set((state) => ({
          children: [...state.children, child],
          activeId: child.id,
        })),
      setActive: (activeId) =>
        set((state) => {
          const child = state.children.find((item) => item.id === activeId)
          return { activeId, language: child ? state.language : state.language }
        }),
      setLanguage: (language) => set({ language }),
      patchActive: (patch) =>
        set((state) => ({
          children: state.children.map((child) => (child.id === state.activeId ? { ...child, ...patch } : child)),
        })),
      setScores: (valueScores) =>
        set((state) => ({
          children: state.children.map((child) => (child.id === state.activeId ? { ...child, valueScores } : child)),
        })),
      hardReset: () => set({ ...empty, children: [] }),
    }),
    { name: 'kanz.profile' },
  ),
)

export function activeChild(): Child | null {
  const state = useProfile.getState()
  return state.children.find((child) => child.id === state.activeId) ?? null
}
