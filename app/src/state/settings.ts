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
  screenLimitMin: number
  screenUsedSec: number
  screenDay: string
  screenAllowanceSec: number
  realRewards: RealReward[]
  setSound: (on: boolean) => void
  setMusic: (on: boolean) => void
  setGraphics: (mode: GraphicsMode) => void
  setQualityTier: (tier: QualityTier) => void
  setCity: (city: string) => void
  setNotifications: (on: boolean) => void
  setGamesOn: (on: boolean) => void
  setScreenLimit: (min: number) => void
  tickScreen: (seconds: number, day: string) => void
  allowMore: (seconds: number) => void
  setRewards: (items: RealReward[]) => void
  hardReset: () => void
}

const initial = {
  sound: true,
  music: false,
  graphics: 'auto' as GraphicsMode,
  qualityTier: 'medium' as QualityTier,
  city: 'gujranwala',
  notifications: false,
  gamesOn: true,
  screenLimitMin: 0,
  screenUsedSec: 0,
  screenDay: '',
  screenAllowanceSec: 0,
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
              ? state.qualityTier || 'medium'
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
      setScreenLimit: (screenLimitMin) => set({ screenLimitMin: Math.max(0, Math.min(180, screenLimitMin)) }),
      tickScreen: (seconds, day) =>
        set((state) => {
          if (state.screenDay !== day) {
            return { screenDay: day, screenUsedSec: seconds, screenAllowanceSec: 0 }
          }
          return { screenUsedSec: state.screenUsedSec + seconds }
        }),
      allowMore: (seconds) => set((state) => ({ screenAllowanceSec: state.screenAllowanceSec + seconds })),
      setRewards: (realRewards) => set({ realRewards }),
      hardReset: () => set({ ...initial }),
    }),
    { name: 'kanz.settings' },
  ),
)

export function screenLocked(): boolean {
  const s = useSettings.getState()
  if (s.screenLimitMin <= 0) return false
  return s.screenUsedSec >= s.screenLimitMin * 60 + s.screenAllowanceSec
}
