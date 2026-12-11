/** Shared daily gift. Claim logic and the home modal both read this. */
export const DAILY_REWARD = {
  coins: 50,
  gems: 2,
  hearts: 1,
  xp: 25,
} as const

export type DailyReward = typeof DAILY_REWARD
