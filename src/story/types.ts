/**
 * Episode format version 3 — cartoon intro + problem card + playable steps.
 * Agent pipeline produces exactly this shape; older recipes (version ≤ 2) use RecipePlayer.
 */

export type CutsceneCamera =
  | 'wide'
  | 'two_shot'
  | 'closeup'
  | 'over_shoulder'
  | 'pan'

/** Emotions the story player can ask of npcs (npcActor.playEmotion). */
export type StoryEmotionName = 'cry' | 'worried' | 'happy' | 'angry' | 'thinking'

export interface CutsceneActor {
  id: string
  spot?: string
  anim?: string
  /** Face this cast member / "hero" / "listener" while speaking or reacting. */
  face?: string
}

export interface CutsceneLine {
  speaker: string
  text: string
  portrait?: string
}

export interface CutsceneShot {
  camera: CutsceneCamera
  /** Seconds this shot holds when there is no voice (default ~ reading time). */
  duration?: number
  actors?: CutsceneActor[]
  /** First spoken line (compat). Prefer `lines` when several people speak. */
  line?: CutsceneLine
  /** All spoken lines for this camera setup, in order. */
  lines?: CutsceneLine[]
  /** Primary framing subject (cast id or "hero"). */
  look_at?: string
  /** Secondary subject for two_shot / over_shoulder. */
  look_at_b?: string
  /** Pan start/end focus (cast ids). */
  pan_from?: string
  pan_to?: string
}

export interface Cutscene {
  shots: CutsceneShot[]
}

export interface ProblemCard {
  title: string
  goal: string
}

export interface EpisodeCastMember {
  name: string
  id?: string
  role_in_story?: string
  goal?: string
  feeling?: string
  secret?: string
  spot?: string
  anim?: string
}

export interface EpisodeChoiceOption {
  id: string
  label: string
  /** Emoji or short mark drawn on the choice card. */
  icon?: string
  points?: number
  next?: string
  response?: string
  ending?: string
  /** Value score deltas from library episodes, e.g. { honesty: 2 }. */
  set?: Record<string, number>
}

export interface EpisodePropSpawn {
  id: string
  /** Catalog id from public/props/props.json */
  prop: string
  /** Spot, object, or another prop id to attach/hide inside */
  at: string
}

export interface EpisodeDialogueLine {
  speaker?: string
  text: string
  portrait?: string
  /** Optional face for the speaker: happy, sad, cry, worried, angry, thinking. */
  emotion?: string
}

export type EpisodeStepType =
  | 'go_to'
  | 'talk'
  | 'find'
  | 'inspect'
  | 'activity'
  | 'sit'
  | 'stand'
  | 'stand_up'
  | 'jump'
  | 'wave'
  | 'give'
  | 'give_item'
  | 'pick_up'
  | 'place'
  | 'put_down'
  | 'follow'
  | 'choice'
  | 'narrate'
  | 'spot_the_problem'

/** A reply the hero can choose during a talk (kind, curious or unkind). */
export interface EpisodeSayOption {
  id: string
  text: string
  tone?: string
  icon?: string
  /** What the other character says back, and how they feel. */
  reaction?: { speaker?: string; text: string; emotion?: string }
  /** Show the replies again after this one (used for unkind replies). */
  retry?: boolean
}

/** Something the child can choose to do in a scene ("Go to Shamma and ask"). */
export interface EpisodeSceneAction {
  id: string
  label: string
  icon?: string
  target?: string
  lines?: EpisodeDialogueLine[]
  clue?: string
  /** True for the action that moves the story on (it labels the main card). */
  advances?: boolean
}

export interface EpisodeStep {
  type: EpisodeStepType
  spot?: string
  character?: string
  target?: string
  item?: string
  hint?: string
  /** Director lesson steps: help, comfort, give, bring, fix, switch_off, share, sit_with, talk. */
  lesson?: string
  text?: string
  prompt?: string
  speaker?: string
  options?: EpisodeChoiceOption[]
  points?: number
  /** Talk lines played inside the conversation. */
  lines?: EpisodeDialogueLine[]
  /** Find: hiding spots to search. */
  spots?: string[]
  /** Find: which spot has the item. */
  correct?: string
  /** Find: spots that show a clue popup. */
  clue_spots?: string[]
  clue_text?: string
  /** Find: per-spot clue text (library clues[].at → text). */
  clue_texts?: Record<string, string>
  /** Sit: required seated duration before the step completes. */
  hold_seconds?: number
  /** Inspect: description shown when inspected. */
  reveal_text?: string
  object?: string
  at?: string
  to?: string
  /** Talk / wave / give partner (library episodes use `with`). */
  with?: string
  say_options?: EpisodeSayOption[]
  /** Activity: registered feature id. */
  feature?: string
  feature_id?: string
  activity?: string
}

export interface EpisodeSceneCharacter {
  name?: string
  id?: string
  spot: string
  state?: string
  animation?: string
  anim?: string
  feeling?: string
}

export interface EpisodeScene {
  id: string
  place?: string
  goal?: string
  narration?: string
  characters?: EpisodeSceneCharacter[]
  dialogue?: EpisodeDialogueLine[]
  steps?: EpisodeStep[]
  next?: string
  is_ending?: boolean
  actions?: EpisodeSceneAction[]
}

export interface EpisodeEnding {
  id: string
  title?: string
  text: string
  condition?: string | Record<string, unknown> | null
  outro_cutscene?: Cutscene
}

export interface EpisodeV3 {
  version: 3
  recipe_id: string
  episode_id?: string
  hero?: string
  value?: string
  secondary_values?: string[]
  title?: string
  place: string
  zone?: string
  goal?: string
  intro_text?: string
  cast?: EpisodeCastMember[]
  intro_cutscene?: Cutscene
  problem_card?: ProblemCard
  scenes: EpisodeScene[]
  endings?: EpisodeEnding[]
  reflection_question?: string
  parent_note?: string
  real_life_mission?: string
  hadith_ids?: string[]
  props?: EpisodePropSpawn[]
  variables?: Record<string, number>
  twist?: { scene_id?: string; description?: string }
  main_mechanic?: string
  characters?: EpisodeSceneCharacter[]
}

export function isEpisodeV3(value: unknown): value is EpisodeV3 {
  if (!value || typeof value !== 'object') return false
  const r = value as Record<string, unknown>
  const ver = Number(r.version ?? 0)
  const id = r.recipe_id || r.episode_id
  return ver >= 3 && typeof id === 'string' && Array.isArray(r.scenes)
}
