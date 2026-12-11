import { create } from 'zustand'
import { DAILY_REWARD } from '../lib/dailyReward'
import { persist } from 'zustand/middleware'

export type RewardBag = {
  coins: number
  gems: number
  hearts: number
  xp: number
  streak: number
  lastStreakDate: string
  freeze: number
  lastGiftStreak: number
  badges: string[]
  redeemed: string[]
  bestRunner: number
  prayerStreak: number
  lastFullPrayer: string
  familyDeeds: number
  partyDone: boolean
  carePoints: number
  missionPoints: number
  billuStage: number
  lastDaily: string
  visitedPlaces: string[]
}

export const emptyBag = (): RewardBag => ({
  coins: 120,
  gems: 12,
  hearts: 5,
  xp: 80,
  streak: 1,
  lastStreakDate: '',
  freeze: 0,
  lastGiftStreak: 0,
  badges: [],
  redeemed: [],
  bestRunner: 0,
  prayerStreak: 0,
  lastFullPrayer: '',
  familyDeeds: 0,
  partyDone: false,
  carePoints: 0,
  missionPoints: 0,
  billuStage: 0,
  lastDaily: '',
  visitedPlaces: [],
})

function mergeBag(bag?: Partial<RewardBag>): RewardBag {
  const base = emptyBag()
  if (!bag) return base
  return {
    ...base,
    ...bag,
    gems: typeof bag.gems === 'number' ? bag.gems : base.gems,
    hearts: typeof bag.hearts === 'number' ? bag.hearts : base.hearts,
    visitedPlaces: bag.visitedPlaces ?? base.visitedPlaces,
    lastDaily: bag.lastDaily ?? base.lastDaily,
  }
}

type RewardState = {
  byChild: Record<string, RewardBag>
  bag: (id: string) => RewardBag
  write: (id: string, bag: RewardBag) => void
  hardReset: () => void
  addCoins: (id: string, n: number) => void
  addGems: (id: string, n: number) => void
  spendHeart: (id: string) => boolean
  markVisited: (id: string, place: string) => void
  claimDaily: (id: string, day: string) => boolean
}

export const useRewards = create<RewardState>()(
  persist(
    (set, get) => ({
      byChild: {},
      bag: (id) => mergeBag(get().byChild[id]),
      write: (id, bag) => set((state) => ({ byChild: { ...state.byChild, [id]: bag } })),
      hardReset: () => set({ byChild: {} }),
      addCoins: (id, n) => {
        const bag = mergeBag(get().byChild[id])
        bag.coins = Math.max(0, bag.coins + n)
        bag.xp = Math.max(0, bag.xp + Math.max(0, n))
        get().write(id, bag)
        if (n > 0) window.dispatchEvent(new CustomEvent('kanz-coins', { detail: Math.min(8, n) }))
      },
      addGems: (id, n) => {
        const bag = mergeBag(get().byChild[id])
        bag.gems = Math.max(0, bag.gems + n)
        get().write(id, bag)
      },
      spendHeart: (id) => {
        const bag = mergeBag(get().byChild[id])
        if (bag.hearts <= 0) return false
        bag.hearts -= 1
        get().write(id, bag)
        return true
      },
      markVisited: (id, place) => {
        const bag = mergeBag(get().byChild[id])
        if (!bag.visitedPlaces.includes(place)) {
          bag.visitedPlaces = [...bag.visitedPlaces, place]
          bag.xp += 15
          bag.coins += 10
          get().write(id, bag)
          window.dispatchEvent(new CustomEvent('kanz-coins', { detail: 4 }))
        }
      },
      claimDaily: (id, day) => {
        const bag = mergeBag(get().byChild[id])
        if (bag.lastDaily === day) return false
        bag.lastDaily = day
        bag.coins += DAILY_REWARD.coins
        bag.gems += DAILY_REWARD.gems
        bag.hearts = Math.min(5, bag.hearts + DAILY_REWARD.hearts)
        bag.xp += DAILY_REWARD.xp
        get().write(id, bag)
        window.dispatchEvent(new CustomEvent('kanz-coins', { detail: 8 }))
        return true
      },
    }),
    { name: 'kanz.rewards' },
  ),
)
