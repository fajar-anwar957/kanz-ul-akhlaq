import type {
  RecipeCharacter,
  RecipeChoiceOption,
  RecipeScene,
  RecipeStep,
  SceneRecipe,
  StepType,
} from './types'
import { isSceneRecipe } from './types'
import { placeAliasMap, spotAliasMap } from './sharedContract'

const SUPPORTED_STEPS = new Set<string>([
  'go_to',
  'talk',
  'spot_the_problem',
  'choice',
  'give_item',
  'pick_up',
  'put_down',
  'clean',
  'narrate',
  'follow',
  'sit',
  'stand_up',
  'wave',
  'jump',
  'open',
  'wash_hands',
  'help_up',
])

export function mapPlaceId(place: string): string {
  const key = place.trim().toLowerCase().replace(/\s+/g, '_')
  const aliases = placeAliasMap()
  return aliases[key] ?? key
}

/** Spots that only exist in the living-room interior, not the home courtyard. */
const HOME_INTERIOR_SPOTS = new Set([
  'sofa',
  'armchair',
  'table',
  'coffee_table',
  'tv',
  'bookcase',
  'window_corner',
  'living_room_sofa',
  'living_room_armchair',
  'living_room_table',
  'door_bedroom',
  'door_kitchen',
  'door_rooms',
  'entrance',
])

/**
 * Pick the area the game should actually load for a scene.
 * Recipes often say place "home" while staging sofa/armchair — that is home_interior.
 */
export function resolvePlayablePlace(
  place: string | undefined,
  hints?: { spots?: Array<string | undefined>; characters?: Array<{ spot?: string }> },
): string {
  const mapped = mapPlaceId(place || 'home')
  if (mapped !== 'home') return mapped
  const spotNames: string[] = []
  for (const s of hints?.spots || []) {
    if (s) spotNames.push(mapSpotName(s))
  }
  for (const ch of hints?.characters || []) {
    if (ch.spot) spotNames.push(mapSpotName(ch.spot))
  }
  if (spotNames.some((s) => HOME_INTERIOR_SPOTS.has(s))) return 'home_interior'
  return mapped
}

export function mapSpotName(spot: string): string {
  const key = spot.trim().toLowerCase().replace(/\s+/g, '_')
  const aliases = spotAliasMap()
  return aliases[key] ?? key
}

function sumPoints(points: unknown): number {
  if (typeof points === 'number') return points
  if (!points || typeof points !== 'object') return 0
  let total = 0
  for (const v of Object.values(points as Record<string, unknown>)) {
    if (typeof v === 'number') total += v
  }
  return total
}

function normalizeChoiceOption(raw: Record<string, unknown>, index: number): RecipeChoiceOption {
  const text = String(raw.text ?? raw.label ?? `Choice ${index + 1}`)
  const pts = sumPoints(raw.points)
  let next = typeof raw.next === 'string' ? raw.next : undefined
  if (next && /^end/i.test(next)) next = 'end'
  return {
    id: String(raw.id ?? `opt_${index}`),
    label: text,
    points: pts,
    next,
    response:
      typeof raw.response === 'string'
        ? raw.response
        : pts > 0
          ? 'That was a kind choice.'
          : 'Let us try a kinder way next time.',
  }
}

function normalizeStep(raw: Record<string, unknown>): RecipeStep | null {
  let type = String(raw.type ?? '').toLowerCase() as StepType

  // Agent v2 "talk" with turns → flatten to a playable talk step
  if (type === 'talk' && Array.isArray(raw.turns) && !SUPPORTED_STEPS.has('talk_turns')) {
    const turns = raw.turns as Array<Record<string, unknown>>
    const npcLine = turns.find(
      (t) => t && typeof t.line === 'string' && String(t.speaker ?? '') !== 'hero',
    )
    const heroChoice = turns.find((t) => Array.isArray(t?.choices))
    if (heroChoice && Array.isArray(heroChoice.choices)) {
      // Promote embedded choices to a choice step after talk
      type = 'talk'
      const step: RecipeStep = {
        type: 'talk',
        character: String(npcLine?.speaker ?? raw.target ?? 'friend'),
        speaker: String(npcLine?.speaker ?? ''),
        text: String(npcLine?.line ?? 'Hello, friend!'),
      }
      return step
    }
    if (npcLine) {
      return {
        type: 'talk',
        character: String(npcLine.speaker ?? raw.target ?? 'friend'),
        speaker: String(npcLine.speaker ?? ''),
        text: String(npcLine.line),
      }
    }
  }

  if (!SUPPORTED_STEPS.has(type)) {
    console.warn(`[normalizeRecipe] unsupported step type "${raw.type}" — skipping`)
    return null
  }

  const step: RecipeStep = { type }
  if (typeof raw.spot === 'string') step.spot = mapSpotName(raw.spot)
  if (typeof raw.target === 'string') {
    step.target = raw.target
    // talk / follow steps in the contract use target for the character name
    if (type === 'talk' || type === 'follow') step.character = raw.target
  }
  if (typeof raw.character === 'string') step.character = raw.character
  if (typeof raw.item === 'string') step.item = raw.item
  if (typeof raw.hint === 'string') step.hint = raw.hint
  if (typeof raw.text === 'string') step.text = raw.text
  if (typeof raw.speaker === 'string') step.speaker = raw.speaker
  if (typeof raw.prompt === 'string') step.text = raw.prompt
  if (typeof raw.points === 'number') step.points = raw.points
  else if (raw.points) step.points = sumPoints(raw.points)

  if (type === 'choice' && Array.isArray(raw.options)) {
    step.options = raw.options.map((o, i) =>
      normalizeChoiceOption((o ?? {}) as Record<string, unknown>, i),
    )
  }

  // Pull first NPC line from v2 talk turns when text is missing
  if (type === 'talk' && !step.text && Array.isArray(raw.turns)) {
    for (const t of raw.turns as Array<Record<string, unknown>>) {
      if (t && typeof t.line === 'string') {
        step.text = t.line
        if (typeof t.speaker === 'string' && t.speaker !== 'hero') {
          step.character = t.speaker
          step.speaker = t.speaker
        }
        break
      }
    }
  }

  return step
}

function normalizeCharacter(raw: Record<string, unknown>): RecipeCharacter {
  const name = String(raw.name ?? raw.id ?? 'friend')
  const spotRaw = String(raw.spot ?? 'table')
  return {
    id: name,
    spot: mapSpotName(spotRaw),
    animation: String(raw.animation ?? raw.state ?? raw.mood ?? 'idle'),
    mood: typeof raw.state === 'string' ? raw.state : typeof raw.mood === 'string' ? raw.mood : undefined,
  }
}

function normalizeScene(raw: Record<string, unknown>): RecipeScene {
  const stepsRaw = Array.isArray(raw.steps) ? raw.steps : []
  const steps: RecipeStep[] = []
  for (const s of stepsRaw) {
    const n = normalizeStep((s ?? {}) as Record<string, unknown>)
    if (n) steps.push(n)
  }
  const characters = Array.isArray(raw.characters)
    ? raw.characters.map((c) => normalizeCharacter((c ?? {}) as Record<string, unknown>))
    : []

  const dialogue = Array.isArray(raw.dialogue)
    ? raw.dialogue
        .map((line) => {
          const L = (line ?? {}) as Record<string, unknown>
          const text = typeof L.text === 'string' ? L.text : ''
          if (!text) return null
          return {
            speaker: typeof L.speaker === 'string' ? L.speaker : undefined,
            text,
            portrait: typeof L.portrait === 'string' ? L.portrait : undefined,
          }
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
    : undefined

  let activity_zone: RecipeScene['activity_zone']
  if (typeof raw.activity_zone === 'string') {
    activity_zone = raw.activity_zone
  } else if (raw.activity_zone && typeof raw.activity_zone === 'object') {
    const z = raw.activity_zone as Record<string, unknown>
    if (typeof z.id === 'string') {
      activity_zone = {
        id: z.id,
        label: typeof z.label === 'string' ? z.label : undefined,
        centre:
          z.centre && typeof z.centre === 'object'
            ? (z.centre as { x: number; y?: number; z: number })
            : undefined,
        radius: typeof z.radius === 'number' ? z.radius : undefined,
        hint: typeof z.hint === 'string' ? z.hint : undefined,
      }
    }
  }

  return {
    id: String(raw.id ?? 'scene'),
    place: typeof raw.place === 'string' ? mapPlaceId(raw.place) : undefined,
    narration: typeof raw.narration === 'string' ? raw.narration : undefined,
    goal: typeof raw.goal === 'string' ? raw.goal : undefined,
    activity_zone,
    dialogue: dialogue?.length ? dialogue : undefined,
    characters,
    steps,
    next: typeof raw.next === 'string' ? raw.next : undefined,
  }
}

/**
 * Accept either our SceneRecipe shape or the agent_contract / Gamist API shape
 * and return a game-ready SceneRecipe.
 */
export function normalizeRecipe(raw: unknown): SceneRecipe | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.recipe_id !== 'string' || !Array.isArray(r.scenes)) return null

  const place = mapPlaceId(String(r.place ?? 'home'))
  const scenes = (r.scenes as unknown[]).map((s) =>
    normalizeScene((s ?? {}) as Record<string, unknown>),
  )

  const recipe: SceneRecipe = {
    recipe_id: r.recipe_id,
    value: typeof r.value === 'string' ? r.value : undefined,
    title: typeof r.title === 'string' ? r.title : undefined,
    place,
    intro_text: typeof r.intro_text === 'string' ? r.intro_text : undefined,
    situation_text:
      typeof r.intro_text === 'string'
        ? r.intro_text
        : typeof r.situation_text === 'string'
          ? r.situation_text
          : typeof r.summary === 'string'
            ? r.summary
            : undefined,
    summary: typeof r.summary === 'string' ? r.summary : undefined,
    reflection_question:
      typeof r.reflection_question === 'string' ? r.reflection_question : undefined,
    parent_note: typeof r.parent_note === 'string' ? r.parent_note : undefined,
    max_points: typeof r.max_points === 'number' ? r.max_points : 10,
    scenes,
  }

  // Preserve inspector / review metadata (not part of the core play schema)
  const extra = recipe as SceneRecipe & Record<string, unknown>
  if (typeof r.critic_score === 'number') extra.critic_score = r.critic_score
  if (r.team_credit) extra.team_credit = r.team_credit
  if (r.agent_outputs) extra.agent_outputs = r.agent_outputs
  if (r.reasoning) extra.reasoning = r.reasoning

  if (!isSceneRecipe(recipe)) return null
  return recipe
}

export function listUnsupportedSteps(raw: unknown): string[] {
  if (!raw || typeof raw !== 'object') return ['invalid_recipe']
  const r = raw as Record<string, unknown>
  const found: string[] = []
  if (!Array.isArray(r.scenes)) return ['no_scenes']
  for (const scene of r.scenes as Array<Record<string, unknown>>) {
    const steps = Array.isArray(scene.steps) ? scene.steps : []
    for (const s of steps) {
      const type = String((s as Record<string, unknown>)?.type ?? '')
      if (!SUPPORTED_STEPS.has(type)) found.push(type || '(empty)')
    }
  }
  return found
}
