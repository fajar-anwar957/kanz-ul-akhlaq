/**
 * Scene recipe format for the game engine (Gamist session/start + agent/shared schema).
 */

export type HeroId = 'yusuf' | 'mariyam'

export type StepType =
  | 'go_to'
  | 'talk'
  | 'spot_the_problem'
  | 'choice'
  | 'give_item'
  | 'pick_up'
  | 'put_down'
  | 'clean'
  | 'narrate'
  | 'follow'
  | 'sit'
  | 'stand_up'
  | 'stand'
  | 'wave'
  | 'jump'
  | 'open'
  | 'wash_hands'
  | 'help_up'
  | 'find'
  | 'inspect'
  | 'activity'
  | 'give'
  | 'place'

export interface RecipeCharacter {
  id: string
  /** Spot name in the place (not coordinates). */
  spot: string
  /** Idle | Talking | Wave (and aliases). */
  animation?: string
  mood?: string
}

export interface RecipeChoiceOption {
  id: string
  label: string
  points?: number
  /** Next scene id, or "end". */
  next?: string
  response?: string
}

export interface RecipeStep {
  type: StepType
  spot?: string
  character?: string
  target?: string
  item?: string
  hint?: string
  text?: string
  prompt?: string
  speaker?: string
  options?: RecipeChoiceOption[]
  points?: number
  lines?: Array<{ speaker?: string; text: string; portrait?: string }>
  spots?: string[]
  correct?: string
  clue_spots?: string[]
  clue_text?: string
  feature?: string
  feature_id?: string
  activity?: string
}

export interface ActivityZoneRef {
  id: string
  label?: string
  centre?: { x: number; y?: number; z: number }
  radius?: number
  hint?: string
}

export interface RecipeScene {
  id: string
  place?: string
  narration?: string
  /** Short child-facing goal shown at the top of the HUD. */
  goal?: string
  /** Named area inside the place — characters/objects stay inside this zone. */
  activity_zone?: string | ActivityZoneRef
  dialogue?: Array<{ speaker?: string; text: string; portrait?: string }>
  characters?: RecipeCharacter[]
  steps?: RecipeStep[]
  next?: string
}

export interface SceneRecipe {
  /** 1–2 = legacy RecipePlayer; ≥3 = story EpisodePlayer (cartoon cutscenes). */
  version?: number
  recipe_id: string
  activity_type?: string
  value?: string
  value_arabic?: string
  title?: string
  place: string
  goal?: string
  intro_text?: string
  summary?: string
  situation_text?: string
  reflection_question?: string
  parent_note?: string
  max_points?: number
  characters?: RecipeCharacter[]
  cast?: Array<{
    name: string
    role_in_story?: string
    goal?: string
    feeling?: string
    secret?: string
    spot?: string
    anim?: string
  }>
  intro_cutscene?: {
    shots: Array<Record<string, unknown>>
  }
  problem_card?: { title: string; goal: string }
  endings?: Array<{
    id: string
    title?: string
    text: string
    condition?: unknown
    outro_cutscene?: { shots: Array<Record<string, unknown>> }
  }>
  scenes: RecipeScene[]
  story_id?: string
  difficulty?: string
}

export interface SessionStartResponse {
  recipe_id?: string
  recipe?: SceneRecipe
  [key: string]: unknown
}

export interface SessionEndResponse {
  reflection_text: string
  points: number
  question?: string
}

export interface PlayEvent {
  t: number
  type: string
  step?: string
  choice_id?: string
  target?: string
  hints_used?: number
  detail?: string
}

export function isSceneRecipe(value: unknown): value is SceneRecipe {
  if (!value || typeof value !== 'object') return false
  const r = value as Record<string, unknown>
  return typeof r.recipe_id === 'string' && typeof r.place === 'string' && Array.isArray(r.scenes)
}
