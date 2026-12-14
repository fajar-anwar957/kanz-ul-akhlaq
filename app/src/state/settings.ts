import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { RealReward } from '../types'
import type { GraphicsMode, QualityTier } from '../three/qualityTypes'

type SettingsState = {
  sound: boolean
  music: boolean
  graphics: GraphicsMode
  qualityTier: QualityTier
  city: string
  notifications: boolean
  gamesOn: boolean
  /** Optional family faith features (prayers, mosque, duas, hadith). Off in this prototype. */
  faithOn: boolean
  screenLimitMin: number
  screenUsedSec: number
  screenDay: string
  screenAllowanceSec: number
  /** YYYY-MM-DD when a parent unlocked the rest screen for the day. */
  screenUnlockDay: string
  /** Last 20-minute block that already showed a movement break. */
  movementNoted: number
  /** Set once per day when the rest screen is logged. */
  screenRestLoggedDay: string
  realRewards: RealReward[]
  setSound: (on: boolean) => void
  setMusic: (on: boolean) => void
  setGraphics: (mode: GraphicsMode) => void
  setQualityTier: (tier: QualityTier) => void
  setCity: (city: string) => void
  setNotifications: (on: boolean) => void
  setGamesOn: (on: boolean) => void
  setFaithOn: (on: boolean) => void
  setScreenLimit: (min: number) => void
  tickScreen: (seconds: number, day: string) => void
  allowMore: (seconds: number) => void
  unlockScreenDay: (day: string) => void
  noteMovement: (block: number) => void
  markRestLogged: (day: string) => void
  setRewards: (items: RealReward[]) => void
  hardReset: () => void
}

const initial = {
  sound: true,
  music: false,
  graphics: 'auto' as GraphicsMode,
  qualityTier: 'low' as QualityTier,
  city: 'gujranwala',
  notifications: false,
  gamesOn: true,
  faithOn: false,
  screenLimitMin: 0,
  screenUsedSec: 0,
  screenDay: '',
  screenAllowanceSec: 0,
  screenUnlockDay: '',
  movementNoted: 0,
  screenRestLoggedDay: '',
  realRewards: [{ id: 'park', title: 'Trip to the park', cost: 500 }],
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      ...initial,
      setSound: (sound) => set({ sound }),
      setMusic: (music) => set({ music }),
      setGraphics: (graphics) =>
        set((state) => ({
          graphics,
          qualityTier:
            graphics === 'auto'
              ? state.qualityTier || 'low'
              : graphics === 'high'
                ? 'high'
                : graphics === 'medium'
                  ? 'medium'
                  : 'low',
        })),
      setQualityTier: (qualityTier) => set({ qualityTier }),
      setCity: (city) => set({ city }),
      setNotifications: (notifications) => set({ notifications }),
      setGamesOn: (gamesOn) => set({ gamesOn }),
      setFaithOn: (faithOn) => set({ faithOn }),
      setScreenLimit: (screenLimitMin) => set({ screenLimitMin: Math.max(0, Math.min(180, screenLimitMin)) }),
      tickScreen: (seconds, day) =>
        set((state) => {
          if (state.screenDay !== day) {
            return {
              screenDay: day,
              screenUsedSec: seconds,
              screenAllowanceSec: 0,
              movementNoted: 0,
              screenRestLoggedDay: '',
            }
          }
          return { screenUsedSec: state.screenUsedSec + seconds }
        }),
      allowMore: (seconds) => set((state) => ({ screenAllowanceSec: state.screenAllowanceSec + seconds })),
      unlockScreenDay: (screenUnlockDay) => set({ screenUnlockDay }),
      noteMovement: (movementNoted) => set({ movementNoted }),
      markRestLogged: (screenRestLoggedDay) => set({ screenRestLoggedDay }),
      setRewards: (realRewards) => set({ realRewards }),
      hardReset: () => set({ ...initial }),
    }),
    { name: 'kanz.settings' },
  ),
)

export function screenLocked(): boolean {
  const s = useSettings.getState()
  if (s.screenLimitMin <= 0) return false
  if (s.screenUnlockDay && s.screenUnlockDay === (s.screenDay || '')) return false
  return s.screenUsedSec >= s.screenLimitMin * 60 + s.screenAllowanceSec
}
