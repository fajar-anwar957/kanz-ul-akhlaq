import { AGENT_API_BASE, AGENT_TIMEOUT_MS, DEFAULT_CHILD_ID } from '../game/agentConfig'
import { normalizeRecipe } from './normalizeRecipe'
import type {
  HeroId,
  PlayEvent,
  SceneRecipe,
  SessionEndResponse,
  SessionStartResponse,
} from './types'

export type AgentStatus = 'live' | 'offline' | 'unknown'

export interface AgentClient {
  baseUrl: string
  getStatus(): AgentStatus
  health(): Promise<boolean>
  startSession(hero: HeroId, childId?: string): Promise<{ recipe: SceneRecipe; fromFallback: boolean }>
  /** Load an exact reviewed recipe by id (from /review/recipes/{id}). */
  fetchReviewedRecipe(recipeId: string): Promise<SceneRecipe | null>
  sendEvents(recipeId: string, events: PlayEvent[]): Promise<void>
  endSession(recipeId: string): Promise<SessionEndResponse>
  getParentReport(childId?: string): Promise<unknown>
}

/** Offline backups — synced from agent/recipes/fallback/ via npm run sync-fallbacks */
const FALLBACK_LIST = [
  '/recipes/fallback/kindness.json',
  '/recipes/fallback/sharing.json',
  '/recipes/fallback/honesty.json',
  '/recipes/fallback/cleanliness.json',
  '/recipes/fallback/gratitude.json',
  '/recipes/fallback/helping.json',
  '/recipes/fallback/patience.json',
  '/recipes/fallback/respect_for_elders.json',
  '/recipes/fallback/keeping_promises.json',
  '/recipes/fallback/kindness_to_animals.json',
]

let lastStatus: AgentStatus = 'unknown'

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = AGENT_TIMEOUT_MS,
): Promise<Response> {
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: ctrl.signal })
  } finally {
    window.clearTimeout(timer)
  }
}

async function loadFallbackRecipe(): Promise<SceneRecipe> {
  const pick = FALLBACK_LIST[Math.floor(Math.random() * Math.min(10, FALLBACK_LIST.length))]
  const tried = [pick, ...FALLBACK_LIST.filter((p) => p !== pick)]
  for (const path of tried) {
    try {
      const res = await fetch(path)
      if (!res.ok) continue
      const json = (await res.json()) as unknown
      const recipe = normalizeRecipe(json)
      if (recipe) return recipe
    } catch {
      /* try next */
    }
  }
  return builtInFallback()
}

function builtInFallback(): SceneRecipe {
  return {
    recipe_id: 'fallback_inline',
    value: 'kindness',
    title: 'A kind choice',
    place: 'home',
    intro_text: 'Someone left toys on the table. What will you do?',
    situation_text: 'Someone left toys on the table. What will you do?',
    reflection_question: 'What kind thing could you do at home today?',
    max_points: 10,
    scenes: [
      {
        id: 'start',
        narration: 'Walk to the table. Toys are all over it.',
        characters: [{ id: 'Bilal', spot: 'sofa', animation: 'Wave' }],
        steps: [
          { type: 'go_to', spot: 'table' },
          {
            type: 'talk',
            character: 'Bilal',
            speaker: 'Bilal',
            text: 'Look at the toys on the table. What would a kind friend do?',
          },
          {
            type: 'choice',
            options: [
              {
                id: 'tidy',
                label: 'Tidy the toys away',
                points: 10,
                next: 'end',
                response: 'Wonderful! Tidying up keeps everyone safe.',
              },
              {
                id: 'ignore',
                label: 'Leave them there',
                points: 0,
                next: 'end',
                response: 'Leaving a mess is not kind. You can try again tomorrow!',
              },
            ],
          },
        ],
      },
    ],
  }
}

export function createAgentClient(baseUrl = AGENT_API_BASE): AgentClient {
  const root = String(baseUrl).replace(/\/$/, '')

  return {
    baseUrl: root,

    getStatus(): AgentStatus {
      return lastStatus
    },

    async health(): Promise<boolean> {
      try {
        const res = await fetchWithTimeout(`${root}/health`, { method: 'GET' }, AGENT_TIMEOUT_MS)
        const ok = res.ok
        lastStatus = ok ? 'live' : 'offline'
        return ok
      } catch {
        lastStatus = 'offline'
        return false
      }
    },

    async startSession(
      hero: HeroId,
      childId = DEFAULT_CHILD_ID,
    ): Promise<{ recipe: SceneRecipe; fromFallback: boolean }> {
      try {
        const res = await fetchWithTimeout(`${root}/session/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ child_id: childId, hero }),
        })
        if (!res.ok) throw new Error(`session/start ${res.status}`)
        const data = (await res.json()) as SessionStartResponse
        const recipe = normalizeRecipe(data.recipe ?? data)
        if (!recipe) throw new Error('session/start: unexpected recipe shape')
        lastStatus = 'live'
        const fromFallback = Boolean(
          (data as { fallback_used?: boolean }).fallback_used ||
            String(recipe.recipe_id || '').startsWith('fallback'),
        )
        return { recipe, fromFallback }
      } catch (err) {
        console.warn('[AgentClient] API unavailable — using fallback recipe.', err)
        lastStatus = 'offline'
        const recipe = await loadFallbackRecipe()
        return { recipe, fromFallback: true }
      }
    },

    async fetchReviewedRecipe(recipeId: string): Promise<SceneRecipe | null> {
      try {
        const res = await fetchWithTimeout(
          `${root}/review/recipes/${encodeURIComponent(recipeId)}`,
          { method: 'GET' },
          AGENT_TIMEOUT_MS,
        )
        if (!res.ok) throw new Error(`review/recipes ${res.status}`)
        const data = (await res.json()) as { recipe?: unknown }
        const recipe = normalizeRecipe(data.recipe ?? data)
        if (!recipe) return null
        lastStatus = 'live'
        return recipe
      } catch (err) {
        console.warn('[AgentClient] fetchReviewedRecipe failed.', err)
        return null
      }
    },

    async sendEvents(recipeId: string, events: PlayEvent[]): Promise<void> {
      try {
        const res = await fetchWithTimeout(`${root}/session/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ recipe_id: recipeId, events }),
        })
        if (!res.ok) throw new Error(`session/events ${res.status}`)
      } catch (err) {
        console.warn('[AgentClient] session/events failed.', err)
      }
    },

    async endSession(recipeId: string): Promise<SessionEndResponse> {
      try {
        const res = await fetchWithTimeout(`${root}/session/end`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ recipe_id: recipeId }),
        })
        if (!res.ok) throw new Error(`session/end ${res.status}`)
        const data = (await res.json()) as SessionEndResponse
        return {
          reflection_text: data.reflection_text ?? 'You did your best today. That matters.',
          points: typeof data.points === 'number' ? data.points : 0,
          question: data.question,
        }
      } catch (err) {
        console.warn('[AgentClient] session/end failed — local reflection.', err)
        return {
          reflection_text:
            'You practiced a kind choice today. Come back tomorrow for a new adventure!',
          points: 0,
          question: 'What kind thing could you do at home today?',
        }
      }
    },

    async getParentReport(childId = DEFAULT_CHILD_ID): Promise<unknown> {
      const res = await fetchWithTimeout(`${root}/parent/report/${encodeURIComponent(childId)}`, {
        method: 'GET',
      })
      if (!res.ok) throw new Error(`parent/report ${res.status}`)
      return res.json()
    },
  }
}
