export type Lang = 'en' | 'ur' | 'roman'
/** Playable kids — Yusuf, Bilal, Shamma. `mariyam` kept for older saved profiles. */
export type Hero = 'yusuf' | 'bilal' | 'shamma' | 'mariyam'
export type PlayHero = 'yusuf' | 'bilal' | 'shamma'
export const PLAY_HEROES: PlayHero[] = ['yusuf', 'bilal', 'shamma']

export function isGirlHero(hero: Hero): boolean {
  return hero === 'mariyam' || hero === 'shamma'
}
export type AgeGroup = '5-6' | '7-8' | '9-10' | '11-12'
export type Proof = 'self' | 'photo' | 'parent'
export type Mood = 'idle' | 'happy' | 'cheer' | 'talk' | 'think' | 'sad' | 'sleep'
export type Stars = 0 | 1 | 2 | 3
export type Role = 'Planner' | 'Storyteller' | 'Checker' | 'Coach' | 'Guardian' | 'Tools' | 'Memory' | 'WhatsApp' | 'Telegram' | 'Feedback'

export const VALUES = [
  'honesty',
  'kindness',
  'patience',
  'respect_for_elders',
  'helping',
  'sharing',
  'cleanliness',
  'gratitude',
  'keeping_promises',
  'kindness_to_animals',
] as const

export type ValueId = (typeof VALUES)[number]

export const FAMILY = ['ammi', 'abbu', 'dada', 'dadi', 'nana', 'nani', 'brothers', 'sisters'] as const
export const ANIMALS = ['cat', 'goat', 'hens', 'cow', 'parrot', 'plants', 'garden', 'none'] as const
export const AGES: AgeGroup[] = ['5-6', '7-8', '9-10', '11-12']

export type BankMission = {
  id: string
  title_en: string
  title_ur: string
  title_roman: string
  why_en: string
  why_ur: string
  why_roman: string
  value: string
  age_groups: string[]
  needs: string[]
  icon: string
  coins: number
  proof: Proof
  together?: boolean
}

export type Mission = {
  id: string
  title: string
  why: string
  value: string
  icon: string
  coins: number
  proof: Proof
  together: boolean
  needs: string[]
}

export type StoryOption = { text: string; next_page: number }
export type StoryPage = {
  shot: string
  place: string
  hero_mood: string
  pet_mood: string | null
  line: string
  sfx: string | null
  choice: null | { prompt: string; options: StoryOption[] }
}
export type QuizQ = { q: string; options: string[]; answer: number }
export type Story = {
  story_id: string
  title: string
  value: string
  pages: StoryPage[]
  quiz: QuizQ[]
}

export type WeekCard = { week: number; value: string; blurb: string }

export type DayPlan = {
  date: string
  missions: Mission[]
  together: Mission | null
  done: string[]
  parentDone: string[]
  swapped: string[]
  swapUsed: boolean
  moods: Record<string, string>
  photos: Record<string, string>
  story: Story
  storyDone: boolean
  quizScore: number
  games: { id: string; stars: number }[]
  prayers: string[]
  lines: string[]
  weeks: WeekCard[]
  gameId: string
}

export type LogItem = {
  at: string
  role: Role
  text: string
  day: string
  missionId?: string
}

export type Child = {
  id: string
  name: string
  hero: Hero
  ageGroup: AgeGroup
  family: string[]
  animals: string[]
  goalMinutes: number
  focusValues: string[]
  valueScores: Record<string, number>
  created: string
  parentMessage: { text: string; at: string; handled: boolean } | null
  customMissions: BankMission[]
  /** A ready library story the agent matched to the parent's latest practice note. */
  readyStory?: { id: string; value: string; at: string } | null
}

export type HadithView = {
  id: string
  arabic: string
  english: string
  reference: string
}

export type RealReward = { id: string; title: string; cost: number }
