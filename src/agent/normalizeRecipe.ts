import type {
  RecipeCharacter,
  RecipeChoiceOption,
  RecipeScene,
  RecipeStep,
  SceneRecipe,
  StepType,
} from './types'
import { isSceneRecipe } from './types'

/** Map agent place names → game place / area ids. */
const PLACE_MAP: Record<string, string> = {
  home: 'home',
  home_outside: 'home',
  home_exterior: 'home',
  home_inside: 'home_interior',
  home_interior: 'home_interior',
  kitchen: 'kitchen',
  school: 'school',
  city: 'city',
  street: 'city',
  park: 'city',
  baqala: 'city',
  market: 'city',
  mosque: 'mosque',
  masjid: 'mosque',
  outdoor: 'outdoor',
  bedroom: 'bedroom',
  modern_room: 'modern_room',
}

/** Spot names used by agents → preferred spot labels in the game. */
const SPOT_MAP: Record<string, string> = {
  school_gate: 'gate',
  classroom_door: 'door',
  kitchen_table: 'table',
  park_bench: 'park',
  neighbour_door: 'street',
  garden_corner: 'courtyard',
  swing: 'park',
  home_door: 'door',
  counter: 'counter',
  sofa: 'sofa',
  gate: 'gate',
  table: 'table',
  door: 'door',
  bench: 'bench',
  street: 'street',
  park: 'park',
  market: 'market',
  courtyard: 'courtyard',
  entrance: 'entrance',
  prayer_mat: 'prayer_mat',
  mihrab: 'mihrab',
  path: 'path',
  tree: 'tree',
  bed: 'bed',
  desk: 'desk',
}

const SUPPORTED_STEPS = new Set<string>([
  'go_to',
  'talk',
  'spot_the_problem',
  'choice',
  'give_item',
  'pick_up',
  'clean',
  'narrate',
])

export function mapPlaceId(place: string): string {
  const key = place.trim().toLowerCase().replace(/\s+/g, '_')
  return PLACE_MAP[key] ?? key
}

export function mapSpotName(spot: string): string {
  const key = spot.trim().toLowerCase().replace(/\s+/g, '_')
  return SPOT_MAP[key] ?? key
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
  const type = String(raw.type ?? '').toLowerCase() as StepType
  if (!SUPPORTED_STEPS.has(type)) {
    console.warn(`[normalizeRecipe] unsupported step type "${raw.type}" — skipping`)
    return null
  }

  const step: RecipeStep = { type }
  if (typeof raw.spot === 'string') step.spot = mapSpotName(raw.spot)
  if (typeof raw.target === 'string') {
    step.target = raw.target
    // talk steps in the contract use target for the character name
    if (type === 'talk') step.character = raw.target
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

  return {
    id: String(raw.id ?? 'scene'),
    place: typeof raw.place === 'string' ? mapPlaceId(raw.place) : undefined,
    narration: typeof raw.narration === 'string' ? raw.narration : undefined,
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
