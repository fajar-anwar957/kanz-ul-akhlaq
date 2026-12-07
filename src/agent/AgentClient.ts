import {
  AGENT_API_BASE,
  AGENT_HEALTH_TIMEOUT_MS,
  AGENT_TIMEOUT_MS,
  DEFAULT_CHILD_ID,
} from '../game/agentConfig'
import { normalizeRecipe } from './normalizeRecipe'
import type {
  HeroId,
  PlayEvent,
  SceneRecipe,
  SessionEndResponse,
  SessionStartResponse,
} from './types'

export type AgentStatus = 'live' | 'offline' | 'unknown' | 'agent' | 'backup'

/** Plain-English reason for the status badge and Inspector. */
export type FallbackCause =
  | 'ok'
  | 'not_running'
  | 'timeout'
  | 'http_error'
  | 'groq_limit'
  | 'schema'
  | 'validation'
  | 'cors'
  | 'unknown'

export interface AgentClient {
  baseUrl: string
  getStatus(): AgentStatus
  getStatusDetail(): { status: AgentStatus; reason: string; cause: FallbackCause }
  health(): Promise<boolean>
  prepareSession(hero: HeroId, childId?: string): Promise<{ ok: boolean; prepared: boolean }>
  startSession(
    hero: HeroId,
    childId?: string,
  ): Promise<{ recipe: SceneRecipe; fromFallback: boolean; cause: FallbackCause; reason: string }>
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
let lastCause: FallbackCause = 'unknown'
let lastReason = 'Checking the agent…'

/** Backoff when /session/prepare or /session/start fails: 2s → 5s → 15s → stop. */
const SESSION_BACKOFF_MS = [2000, 5000, 15000] as const

type SessionGate = {
  failCount: number
  nextAllowedAt: number
  stopped: boolean
}

const prepareGate: SessionGate = { failCount: 0, nextAllowedAt: 0, stopped: false }
const startGate: SessionGate = { failCount: 0, nextAllowedAt: 0, stopped: false }

function sessionGateAllows(gate: SessionGate): boolean {
  if (gate.stopped) return false
  return Date.now() >= gate.nextAllowedAt
}

function sessionGateOk(gate: SessionGate): void {
  gate.failCount = 0
  gate.nextAllowedAt = 0
  gate.stopped = false
}

function sessionGateFail(gate: SessionGate, label: string): void {
  const delay = SESSION_BACKOFF_MS[gate.failCount]
  gate.failCount += 1
  if (delay == null) {
    gate.stopped = true
    console.warn(`[AgentClient] ${label}: backoff exhausted — stopping retries`)
    return
  }
  gate.nextAllowedAt = Date.now() + delay
  console.warn(`[AgentClient] ${label}: backing off ${delay / 1000}s (attempt ${gate.failCount})`)
}

export function plainReason(cause: FallbackCause, detail?: string): string {
  switch (cause) {
    case 'ok':
      return 'Agent story ready'
    case 'not_running':
      return 'Agent not running'
    case 'timeout':
      return 'Agent took too long — using backup'
    case 'groq_limit':
      return 'Groq limit reached, using backup'
    case 'schema':
      return 'Story failed the checks, using backup'
    case 'validation':
      return 'Story failed the checks, using backup'
    case 'cors':
      return 'Cannot reach agent (blocked) — using backup'
    case 'http_error':
      return detail ? `Agent error (${detail}), using backup` : 'Agent error, using backup'
    default:
      return detail || 'Using backup story'
  }
}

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

function classifyError(err: unknown, httpStatus?: number, bodyText?: string): FallbackCause {
  const msg = `${String(err)} ${bodyText || ''}`.toLowerCase()
  if (httpStatus === 429 || msg.includes('429') || msg.includes('rate limit') || msg.includes('tpd')) {
    return 'groq_limit'
  }
  if (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('load failed') ||
    msg.includes('connection refused') ||
    msg.includes('err_connection')
  ) {
    return 'not_running'
  }
  if (msg.includes('abort') || msg.includes('timeout') || msg.includes('timed out')) {
    return 'timeout'
  }
  if (msg.includes('cors') || msg.includes('cross-origin')) {
    return 'cors'
  }
  if (msg.includes('schema') || msg.includes('unexpected recipe') || msg.includes('normalize')) {
    return 'schema'
  }
  if (msg.includes('validation') || msg.includes('world validation') || msg.includes('critic rejected')) {
    return 'validation'
  }
  if (httpStatus && httpStatus >= 400) return 'http_error'
  return 'unknown'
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

    getStatusDetail() {
      return { status: lastStatus, reason: lastReason, cause: lastCause }
    },

    async health(): Promise<boolean> {
      try {
        const res = await fetchWithTimeout(`${root}/health`, { method: 'GET' }, AGENT_HEALTH_TIMEOUT_MS)
        const ok = res.ok
        if (ok) {
          lastStatus = 'live'
          lastCause = 'ok'
          lastReason = 'Agent is online'
        } else {
          lastStatus = 'offline'
          lastCause = 'http_error'
          lastReason = plainReason('http_error', String(res.status))
        }
        return ok
      } catch (err) {
        lastStatus = 'offline'
        lastCause = classifyError(err)
        lastReason = plainReason(lastCause)
        return false
      }
    },

    async prepareSession(hero: HeroId, childId = DEFAULT_CHILD_ID) {
      if (!sessionGateAllows(prepareGate)) {
        return { ok: false, prepared: false }
      }
      try {
        const res = await fetchWithTimeout(
          `${root}/session/prepare`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ child_id: childId, hero }),
          },
          AGENT_TIMEOUT_MS,
        )
        if (!res.ok) {
          sessionGateFail(prepareGate, 'session/prepare')
          return { ok: false, prepared: false }
        }
        const data = (await res.json()) as { prepared?: boolean; ok?: boolean }
        sessionGateOk(prepareGate)
        return { ok: true, prepared: Boolean(data.prepared ?? data.ok) }
      } catch {
        sessionGateFail(prepareGate, 'session/prepare')
        return { ok: false, prepared: false }
      }
    },

    async startSession(
      hero: HeroId,
      childId = DEFAULT_CHILD_ID,
    ): Promise<{ recipe: SceneRecipe; fromFallback: boolean; cause: FallbackCause; reason: string }> {
      if (!sessionGateAllows(startGate)) {
        const cause: FallbackCause = 'http_error'
        lastStatus = 'backup'
        lastCause = cause
        lastReason = 'Agent retries paused — using backup'
        const recipe = await loadFallbackRecipe()
        return { recipe, fromFallback: true, cause, reason: lastReason }
      }
      try {
        const res = await fetchWithTimeout(`${root}/session/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ child_id: childId, hero }),
        })
        const bodyText = await res.text()
        if (!res.ok) {
          const cause = classifyError(`session/start ${res.status}`, res.status, bodyText)
          throw Object.assign(new Error(`session/start ${res.status}: ${bodyText.slice(0, 240)}`), {
            cause,
          })
        }
        let data: SessionStartResponse & {
          fallback_used?: boolean
          fallback_reason?: string
          recipe?: unknown
        }
        try {
          data = JSON.parse(bodyText) as typeof data
        } catch {
          throw Object.assign(new Error('session/start: bad JSON'), { cause: 'schema' as FallbackCause })
        }
        const recipe = normalizeRecipe(data.recipe ?? data)
        if (!recipe) {
          throw Object.assign(new Error('session/start: unexpected recipe shape'), {
            cause: 'schema' as FallbackCause,
          })
        }
        sessionGateOk(startGate)
        const fromFallback = Boolean(
          data.fallback_used || String(recipe.recipe_id || '').startsWith('fallback'),
        )
        if (fromFallback) {
          const fr = String(data.fallback_reason || '')
          const cause = classifyError(fr || 'fallback', undefined, fr)
          lastStatus = 'backup'
          lastCause = cause === 'unknown' && fr ? 'validation' : cause
          lastReason = plainReason(lastCause, fr.slice(0, 80))
          return { recipe, fromFallback: true, cause: lastCause, reason: lastReason }
        }
        lastStatus = 'agent'
        lastCause = 'ok'
        lastReason = 'Agent story ready'
        return { recipe, fromFallback: false, cause: 'ok', reason: lastReason }
      } catch (err) {
        sessionGateFail(startGate, 'session/start')
        const cause =
          (err as { cause?: FallbackCause }).cause || classifyError(err)
        const reason = plainReason(cause)
        console.warn('[AgentClient] API unavailable — using fallback recipe.', err)
        lastStatus = 'backup'
        lastCause = cause
        lastReason = reason
        const recipe = await loadFallbackRecipe()
        return { recipe, fromFallback: true, cause, reason }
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
        const data = (await res.json()) as {
          recipe?: unknown
          team_credit?: unknown
          agent_outputs?: unknown
          reasoning?: unknown
          critic_score?: number
          fallback_used?: boolean
        }
        const merged = {
          ...((data.recipe as object) || {}),
          ...(typeof data.recipe === 'object' && data.recipe ? {} : data),
          team_credit: data.team_credit ?? (data.recipe as { team_credit?: unknown })?.team_credit,
          agent_outputs:
            data.agent_outputs ?? (data.recipe as { agent_outputs?: unknown })?.agent_outputs,
          reasoning: data.reasoning ?? (data.recipe as { reasoning?: unknown })?.reasoning,
          critic_score: data.critic_score ?? (data.recipe as { critic_score?: number })?.critic_score,
        }
        const recipe = normalizeRecipe(data.recipe ? { ...(data.recipe as object), ...merged } : data)
        if (!recipe) return null
        lastStatus = data.fallback_used ? 'backup' : 'agent'
        lastCause = data.fallback_used ? 'validation' : 'ok'
        lastReason = data.fallback_used ? 'Reviewed backup recipe' : 'Reviewed agent story'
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
