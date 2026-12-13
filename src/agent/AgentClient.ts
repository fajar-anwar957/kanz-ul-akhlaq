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
  /**
   * Child path: the story already saved for this child (`from_prepare` on
   * /session/start). If there isn't one, the agent fails, or it takes longer
   * than 20 seconds, the next unplayed /library episode is used instead.
   */
  startTodayStory(
    hero: HeroId,
    childId?: string,
  ): Promise<{ recipe: SceneRecipe; place: string; source: 'prepared' | 'library' }>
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

/**
 * Backup library stories (v3 cartoon episodes) bundled into the game, so a
 * backup story still plays with the new cutscenes, walking and cards even when
 * the agent is down or returns an error.
 */
const BACKUP_EPISODES = import.meta.glob('../../agent/library/episodes/*.json', {
  import: 'default',
})

async function loadBackupEpisode(): Promise<SceneRecipe | null> {
  const loaders = Object.values(BACKUP_EPISODES)
  if (!loaders.length) return null
  const start = Math.floor(Math.random() * loaders.length)
  for (let i = 0; i < loaders.length; i++) {
    try {
      const raw = await loaders[(start + i) % loaders.length]()
      const story = asPlayableStory(JSON.parse(JSON.stringify(raw)))
      if (story) return toSceneRecipe(story)
    } catch {
      /* try the next one */
    }
  }
  return null
}

async function loadFallbackRecipe(): Promise<SceneRecipe> {
  const episode = await loadBackupEpisode()
  if (episode) return episode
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

/** v3 episodes keep all their fields; older recipes go through normalizeRecipe. */
function toPlayableRecipe(raw: unknown): SceneRecipe | null {
  if (raw && typeof raw === 'object' && Number((raw as { version?: unknown }).version ?? 0) >= 3) {
    const story = asPlayableStory(raw)
    return story ? toSceneRecipe(story) : null
  }
  return normalizeRecipe(raw)
}

/** How long "Play today's story" waits for the prepared story before the library. */
const TODAY_STORY_MS = 20_000

const LIBRARY_PLAYED_KEY = 'kanz.libraryPlayed'

type RewardNote = {
  baseUrl: string
  question?: string
  hadithIds: string[]
}

let rewardNote: RewardNote | null = null

export interface NotedHadith {
  arabic: string
  english: string
  reference: string
}

/** Remember reflection + hadith ids so the reward screen can show them. */
export function noteStoryReward(recipe: unknown, baseUrl: string): void {
  const r = recipe && typeof recipe === 'object' ? (recipe as Record<string, unknown>) : {}
  const ids = Array.isArray(r.hadith_ids) ? r.hadith_ids.map((id) => String(id)) : []
  rewardNote = {
    baseUrl: String(baseUrl || '').replace(/\/$/, ''),
    question: typeof r.reflection_question === 'string' ? r.reflection_question : undefined,
    hadithIds: ids,
  }
}

export function peekStoryQuestion(): string {
  return rewardNote?.question?.trim() || ''
}

/** Hadith text only when /hadith says it is verified, or it is in ahadees.pdf. */
export async function fetchNotedHadith(): Promise<NotedHadith | null> {
  const note = rewardNote
  const ids = note?.hadithIds?.length ? note.hadithIds : ['pdf_honesty']
  for (const id of ids) {
    if (note?.baseUrl) {
      try {
        const res = await fetchWithTimeout(
          `${note.baseUrl}/hadith/${encodeURIComponent(id)}`,
          { method: 'GET' },
          8000,
        )
        if (res.ok) {
          const data = (await res.json()) as NotedHadith & { verified?: boolean }
          if (data.verified !== false && data.arabic && data.english) {
            return {
              arabic: String(data.arabic),
              english: String(data.english),
              reference: String(data.reference || ''),
            }
          }
        }
      } catch {
        /* try the pdf copy */
      }
    }
    const local = await hadithFromAhadees(id)
    if (local) return local
  }
  return null
}

let ahadeesCache: Array<{
  id: string
  arabic?: string
  english?: string
  reference?: string
  verified?: boolean
}> | null = null

/** Verified lines from ahadees.pdf, so the story can show one before the agent restarts. */
export async function hadithFromAhadees(id: string): Promise<NotedHadith | null> {
  try {
    if (!ahadeesCache) {
      const res = await fetch('/hadith/ahadees.json')
      if (!res.ok) return null
      const data = (await res.json()) as { entries?: typeof ahadeesCache }
      ahadeesCache = Array.isArray(data.entries) ? data.entries : []
    }
    const row = ahadeesCache.find((entry) => entry.id === id && entry.verified !== false)
    if (!row?.arabic || !row.english) return null
    return {
      arabic: row.arabic,
      english: row.english,
      reference: row.reference || '',
    }
  } catch {
    return null
  }
}

function readPlayedLibraryIds(): string[] {
  try {
    const raw = localStorage.getItem(LIBRARY_PLAYED_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(parsed) ? parsed.map((id) => String(id)) : []
  } catch {
    return []
  }
}

function rememberPlayedLibraryId(id: string): void {
  const ids = readPlayedLibraryIds()
  if (!ids.includes(id)) ids.push(id)
  try {
    localStorage.setItem(LIBRARY_PLAYED_KEY, JSON.stringify(ids))
  } catch {
    /* private mode */
  }
}

function storyPlaceOf(raw: Record<string, unknown>): string {
  const scenes = Array.isArray(raw.scenes) ? raw.scenes : []
  const first = scenes[0]
  const fromScene =
    first && typeof first === 'object' ? (first as Record<string, unknown>).place : undefined
  const place = typeof fromScene === 'string' && fromScene ? fromScene : raw.place
  return typeof place === 'string' && place ? place : 'home'
}

function asPlayableStory(data: unknown): Record<string, unknown> | null {
  if (!data || typeof data !== 'object') return null
  const root = data as Record<string, unknown>
  const inner =
    root.recipe && typeof root.recipe === 'object' && !Array.isArray(root.recipe)
      ? (root.recipe as Record<string, unknown>)
      : root
  if (root.from_prepare === true) inner.from_prepare = true
  const id = inner.recipe_id || inner.episode_id
  if (typeof id !== 'string' || !Array.isArray(inner.scenes) || inner.scenes.length === 0) return null
  if (typeof inner.recipe_id !== 'string') inner.recipe_id = id
  if (typeof inner.place !== 'string' || !inner.place) inner.place = storyPlaceOf(inner)
  return inner
}

function toSceneRecipe(raw: Record<string, unknown>): SceneRecipe {
  const recipe = { ...(raw as unknown as SceneRecipe) }
  recipe.recipe_id = String(raw.recipe_id || raw.episode_id || recipe.recipe_id)
  recipe.place = storyPlaceOf(raw)
  return recipe
}

async function fetchPreparedStory(
  root: string,
  hero: HeroId,
  childId: string,
): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetchWithTimeout(
      `${root}/session/start`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ child_id: childId, hero }),
      },
      TODAY_STORY_MS,
    )
    if (!res.ok) return null
    const data = (await res.json()) as unknown
    const recipe = asPlayableStory(data)
    if (!recipe || recipe.from_prepare !== true) return null
    return recipe
  } catch {
    return null
  }
}

async function fetchNextLibraryStory(root: string): Promise<Record<string, unknown> | null> {
  let episodes: Array<{ id: string }> = []
  try {
    const res = await fetchWithTimeout(`${root}/library`, { method: 'GET' }, 8000)
    if (!res.ok) return null
    const data = (await res.json()) as { episodes?: Array<{ id?: string }> }
    episodes = (data.episodes || [])
      .filter((ep) => ep && typeof ep.id === 'string' && ep.id)
      .map((ep) => ({ id: String(ep.id) }))
  } catch {
    return null
  }
  if (!episodes.length) return null
  const played = new Set(readPlayedLibraryIds())
  let queue = episodes.filter((ep) => !played.has(ep.id))
  if (!queue.length) {
    try {
      localStorage.removeItem(LIBRARY_PLAYED_KEY)
    } catch {
      /* ignore */
    }
    queue = episodes
  }
  const tries = queue.slice(0, 6)
  for (const ep of tries) {
    try {
      const res = await fetchWithTimeout(
        `${root}/library/${encodeURIComponent(ep.id)}`,
        { method: 'GET' },
        8000,
      )
      if (!res.ok) continue
      const story = asPlayableStory(await res.json())
      if (!story) continue
      rememberPlayedLibraryId(ep.id)
      return story
    } catch {
      /* try the next episode */
    }
  }
  return null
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
        const recipe = toPlayableRecipe(data.recipe ?? data)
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

    async startTodayStory(hero: HeroId, childId = DEFAULT_CHILD_ID) {
      const prepared = await fetchPreparedStory(root, hero, childId)
      const raw = prepared ?? (await fetchNextLibraryStory(root)) ?? (await loadFallbackRecipe())
      const recipe = toSceneRecipe(raw as Record<string, unknown>)
      noteStoryReward(recipe, root)
      return {
        recipe,
        place: recipe.place,
        source: prepared ? ('prepared' as const) : ('library' as const),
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
        const recipe = toPlayableRecipe(data.recipe ? { ...(data.recipe as object), ...merged } : data)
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
