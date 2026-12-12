import { create } from 'zustand'
import type { Mood } from '../types'
import type { ZuzuGesture } from '../three/Zuzu3D'

export type ZuzuReact =
  | 'wave'
  | 'talk'
  | 'cheer'
  | 'think'
  | 'point'
  | 'jump'
  | 'sad'
  | 'surprised'
  | 'correct'
  | 'incorrect'
  | 'idle'
  | 'enter'

type ZuzuCompanionState = {
  gesture: ZuzuGesture
  mood: Mood
  speaking: boolean
  /** Brief flash for CSS feedback near the companion / game stage. */
  flash: 'none' | 'good' | 'bad' | 'reward'
  chatOpen: boolean
  setSpeaking: (speaking: boolean) => void
  setGesture: (gesture: ZuzuGesture, holdMs?: number) => void
  setMood: (mood: Mood) => void
  react: (kind: ZuzuReact, holdMs?: number) => void
  setFlash: (flash: ZuzuCompanionState['flash'], holdMs?: number) => void
  resetIdle: () => void
  openChat: () => void
  closeChat: () => void
  toggleChat: () => void
}

let gestureTimer = 0
let flashTimer = 0

function clearGestureTimer() {
  if (gestureTimer) {
    window.clearTimeout(gestureTimer)
    gestureTimer = 0
  }
}

function clearFlashTimer() {
  if (flashTimer) {
    window.clearTimeout(flashTimer)
    flashTimer = 0
  }
}

export const useZuzuCompanion = create<ZuzuCompanionState>()((set, get) => ({
  gesture: 'none',
  mood: 'idle',
  speaking: false,
  flash: 'none',
  chatOpen: false,

  openChat: () => set({ chatOpen: true }),
  closeChat: () => set({ chatOpen: false }),
  toggleChat: () => set({ chatOpen: !get().chatOpen }),

  setSpeaking: (speaking) => {
    if (speaking) {
      clearGestureTimer()
      set({ speaking: true, gesture: 'talk', mood: 'talk' })
      return
    }
    // Return to calm idle after speech unless a timed reaction is holding the pose.
    set({ speaking: false })
    if (!gestureTimer) {
      set({ gesture: 'none', mood: 'idle' })
    }
  },

  setGesture: (gesture, holdMs) => {
    // Do not interrupt Talking while real speech audio is playing.
    if (get().speaking && gesture !== 'talk') return
    clearGestureTimer()
    set({
      gesture,
      mood:
        gesture === 'talk' ? 'talk'
          : gesture === 'sad' ? 'sad'
            : gesture === 'think' ? 'think'
              : gesture === 'cheer' || gesture === 'jump' ? 'cheer'
                : 'idle',
    })
    if (holdMs && holdMs > 0) {
      gestureTimer = window.setTimeout(() => {
        gestureTimer = 0
        if (!get().speaking) set({ gesture: 'none', mood: 'idle' })
      }, holdMs)
    }
  },

  setMood: (mood) => set({ mood }),

  react: (kind, holdMs) => {
    const map: Record<ZuzuReact, { gesture: ZuzuGesture; mood: Mood; ms: number; flash?: ZuzuCompanionState['flash'] }> = {
      wave: { gesture: 'wave', mood: 'happy', ms: 1600 },
      talk: { gesture: 'talk', mood: 'talk', ms: 0 },
      cheer: { gesture: 'cheer', mood: 'cheer', ms: 2200, flash: 'good' },
      think: { gesture: 'think', mood: 'think', ms: 2000 },
      point: { gesture: 'point', mood: 'happy', ms: 1800 },
      jump: { gesture: 'jump', mood: 'cheer', ms: 1600, flash: 'reward' },
      sad: { gesture: 'sad', mood: 'sad', ms: 1800 },
      surprised: { gesture: 'surprised', mood: 'cheer', ms: 1400 },
      correct: { gesture: 'cheer', mood: 'cheer', ms: 1600, flash: 'good' },
      incorrect: { gesture: 'sad', mood: 'sad', ms: 1400, flash: 'bad' },
      idle: { gesture: 'none', mood: 'idle', ms: 0 },
      enter: { gesture: 'wave', mood: 'happy', ms: 1800 },
    }
    const next = map[kind]
    if (next.flash) get().setFlash(next.flash, 900)
    if (kind === 'talk') {
      get().setGesture('talk')
      return
    }
    if (kind === 'idle') {
      clearGestureTimer()
      if (!get().speaking) set({ gesture: 'none', mood: 'idle' })
      return
    }
    get().setGesture(next.gesture, holdMs ?? next.ms)
  },

  setFlash: (flash, holdMs = 800) => {
    clearFlashTimer()
    set({ flash })
    if (flash === 'none') return
    flashTimer = window.setTimeout(() => {
      flashTimer = 0
      set({ flash: 'none' })
    }, holdMs)
  },

  resetIdle: () => {
    clearGestureTimer()
    if (!get().speaking) set({ gesture: 'none', mood: 'idle', flash: 'none' })
  },
}))
