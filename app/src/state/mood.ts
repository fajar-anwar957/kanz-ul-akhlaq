import { create } from 'zustand'
import type { Mood } from '../types'

type MoodState = {
  hero: Mood
  billu: Mood
  setHero: (mood: Mood) => void
  setBillu: (mood: Mood) => void
  setBoth: (mood: Mood) => void
}

export const useMood = create<MoodState>()((set) => ({
  hero: 'idle',
  billu: 'idle',
  setHero: (hero) => set({ hero }),
  setBillu: (billu) => set({ billu }),
  setBoth: (mood) => set({ hero: mood, billu: mood }),
}))
