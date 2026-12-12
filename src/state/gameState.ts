import type { HeroId, RecipeDef } from '../types/data'

export type GamePhase =
  | 'loading'
  | 'intro'
  | 'menu'
  | 'settings'
  | 'hero'
  | 'map'
  | 'playing'
  | 'dialogue'
  | 'choice'
  | 'reward'
  | 'paused'

class GameState {
  phase: GamePhase = 'loading'
  previousPhase: GamePhase = 'menu'
  hero: HeroId | null = null
  stars = 0
  soundEnabled = true
  currentAreaId: string | null = null
  currentTask = ''
  /** Last place welcome line — restored when a story/activity stops owning the banner. */
  placeWelcome = ''
  activeRecipe: RecipeDef | null = null
  dialogueIndex = 0
  sceneCompleted = false
  pendingChoiceResponse: string | null = null
  lastEarnedStars = 0
  lastLearnedValue = ''

  setPhase(phase: GamePhase): void {
    if (phase !== 'paused' && phase !== 'settings') {
      this.previousPhase = this.phase
    }
    this.phase = phase
  }

  setHero(hero: HeroId): void {
    this.hero = hero
  }

  addStars(n: number): void {
    this.stars += n
    this.lastEarnedStars = n
  }

  resetForNewPlay(): void {
    this.stars = 0
    this.currentTask = ''
    this.placeWelcome = ''
    this.activeRecipe = null
    this.dialogueIndex = 0
    this.sceneCompleted = false
    this.pendingChoiceResponse = null
    this.lastEarnedStars = 0
    this.lastLearnedValue = ''
  }
}

export const gameState = new GameState()
