import type { Child, DayPlan, HadithView, Lang, Mission, Story } from '../types'
import { useNet } from '../state/net'
import { emptyPlan, hadithFor, normalizeMission, planDraft, swapOne, weekReport, type PlanDraft } from './offline'
import { sanitizeStory } from '../story/sanitize'
import { todayPath } from './planContext'

const TIMEOUT = 6000

async function call(path: string, init?: RequestInit, timeout = TIMEOUT): Promise<Response> {
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), timeout)
  try {
    return await fetch(`/agent-api${path}`, { ...init, signal: ctrl.signal })
  } finally {
    window.clearTimeout(timer)
  }
}

function online(ok: boolean) {
  useNet.getState().setOnline(ok)
}

export async function ping(): Promise<boolean> {
  try {
    const res = await call('/health')
    online(res.ok)
    return res.ok
  } catch {
    online(false)
    return false
  }
}

export async function saveProfile(child: Child, lang: Lang): Promise<void> {
  try {
    const res = await call('/kids/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        child_id: child.id,
        name: child.name,
        hero: child.hero,
        age_group: child.ageGroup,
        family: child.family,
        animals: child.animals,
        goal_minutes: child.goalMinutes,
        focus_values: child.focusValues,
        language: lang,
      }),
    })
    online(res.ok)
  } catch {
    online(false)
  }
}

function draftFromPayload(data: unknown, child: Child, lang: Lang, date: string): PlanDraft | null {
  if (!data || typeof data !== 'object') return null
  const raw = data as Record<string, unknown>
  const missionRaw = Array.isArray(raw.missions) ? raw.missions : []
  const missions = missionRaw.map((item) => normalizeMission(item, lang)).filter((item): item is Mission => Boolean(item && !item.together)).slice(0, 3)
  const togetherRaw = raw.together ?? (Array.isArray(raw.missions) ? raw.missions.find((item) => item && typeof item === 'object' && (item as Mission).together) : null)
  const together = normalizeMission(togetherRaw, lang)
  if (missions.length < 3) return null
  const storyRaw = raw.story
  const fallback = planDraft(child, lang, date)
  const story = storyRaw && typeof storyRaw === 'object'
    ? sanitizeStory(storyRaw as Story)
    : fallback.story
  return {
    missions,
    together: together?.together ? together : fallback.together,
    story,
    gameId: typeof raw.game_id === 'string' ? raw.game_id : fallback.gameId,
    lines: Array.isArray(raw.mascot_lines) ? raw.mascot_lines.map(String) : fallback.lines,
    weeks: fallback.weeks,
    logs: fallback.logs,
    handledMessage: fallback.handledMessage,
  }
}

export type TodayBundle = { plan: DayPlan; logs: PlanDraft['logs']; handledMessage: boolean }

export async function fetchToday(child: Child, lang: Lang, date: string): Promise<TodayBundle> {
  const local = (): TodayBundle => {
    const draft = planDraft(child, lang, date)
    return { plan: emptyPlan(child, lang, date, draft), logs: draft.logs, handledMessage: draft.handledMessage }
  }
  try {
    const res = await call(todayPath(child.id, date))
    if (!res.ok) throw new Error(String(res.status))
    const data = await res.json() as unknown
    online(true)
    const parsed = draftFromPayload(data, child, lang, date)
    if (!parsed) return local()
    const base = emptyPlan(child, lang, date, parsed)
    if (data && typeof data === 'object') {
      const raw = data as Record<string, unknown>
      if (Array.isArray(raw.done)) base.done = raw.done.map(String)
      if (Array.isArray(raw.prayers)) base.prayers = raw.prayers.map(String)
    }
    return { plan: base, logs: parsed.logs, handledMessage: parsed.handledMessage }
  } catch {
    online(false)
    return local()
  }
}

export async function postMissionDone(body: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  try {
    const res = await call('/kids/mission/done', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    online(res.ok)
    if (!res.ok) return null
    return (await res.json()) as Record<string, unknown>
  } catch {
    online(false)
    return null
  }
}

export async function postSwap(child: Child, lang: Lang, date: string, missionId: string, current: Mission[]): Promise<Mission | null> {
  const fallback = swapOne(child, lang, date, current, missionId)
  try {
    const res = await call('/kids/mission/swap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ child_id: child.id, date, mission_id: missionId }),
    })
    if (!res.ok) throw new Error(String(res.status))
    const data = await res.json() as unknown
    online(true)
    const mission = normalizeMission((data as { mission?: unknown }).mission ?? data, lang)
    return mission ?? fallback
  } catch {
    online(false)
    return fallback
  }
}

export async function postStory(body: Record<string, unknown>): Promise<void> {
  try {
    const res = await call('/kids/story/done', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    online(res.ok)
  } catch {
    online(false)
  }
}

export async function postGame(body: Record<string, unknown>): Promise<void> {
  try {
    const res = await call('/kids/game/done', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    online(res.ok)
  } catch {
    online(false)
  }
}

export async function postWhatsAppContact(childId: string, number: string, consent: boolean): Promise<boolean> {
  try {
    const res = await call('/kids/whatsapp/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ child_id: childId, number, consent }),
    })
    online(res.ok)
    if (!res.ok) return false
    const data = (await res.json()) as { ok?: boolean }
    return data.ok === true
  } catch {
    online(false)
    return false
  }
}

export type ChannelStatus = {
  ok?: boolean
  whatsapp_dry_run?: boolean
  whatsapp_connected?: boolean
  telegram_connected?: boolean
  telegram_username?: string
  email_connected?: boolean
  channel?: string
}

export async function fetchChannels(childId: string): Promise<ChannelStatus | null> {
  try {
    const res = await call(`/kids/channels?child_id=${encodeURIComponent(childId)}`)
    if (!res.ok) return null
    online(true)
    return (await res.json()) as ChannelStatus
  } catch {
    online(false)
    return null
  }
}

export async function postEmailContact(childId: string, address: string, consent: boolean, timezone: string): Promise<boolean> {
  try {
    const res = await call('/kids/email/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ child_id: childId, address, consent, timezone }),
    })
    online(res.ok)
    if (!res.ok) return false
    const data = (await res.json()) as { ok?: boolean }
    return data.ok === true
  } catch {
    online(false)
    return false
  }
}

export async function postEmailDisconnect(childId: string): Promise<boolean> {
  try {
    const res = await call('/kids/email/disconnect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ child_id: childId }),
    })
    online(res.ok)
    if (!res.ok) return false
    const data = (await res.json()) as { ok?: boolean }
    return data.ok === true
  } catch {
    online(false)
    return false
  }
}

export type EmailSendResult = { ok: boolean; error: string; dryRun: boolean }

export async function postEmailTest(childId: string): Promise<EmailSendResult> {
  try {
    const res = await call('/kids/email/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ child_id: childId }),
    }, 60000)
    online(res.ok)
    if (!res.ok) return { ok: false, error: 'helper', dryRun: false }
    const data = (await res.json()) as { ok?: boolean; error?: string; dry_run?: boolean }
    return { ok: data.ok === true, error: String(data.error || ''), dryRun: data.dry_run === true }
  } catch {
    online(false)
    return { ok: false, error: 'helper', dryRun: false }
  }
}

export async function postEmailToday(childId: string): Promise<EmailSendResult> {
  try {
    const res = await call('/kids/email/today', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ child_id: childId }),
    }, 60000)
    online(res.ok)
    if (!res.ok) return { ok: false, error: 'helper', dryRun: false }
    const data = (await res.json()) as { ok?: boolean; error?: string; dry_run?: boolean }
    return { ok: data.ok === true, error: String(data.error || ''), dryRun: data.dry_run === true }
  } catch {
    online(false)
    return { ok: false, error: 'helper', dryRun: false }
  }
}

export type FeedbackView = {
  ok?: boolean
  error?: string
  name?: string
  date?: string
  language?: string
  values?: string[]
}

export async function fetchFeedback(token: string): Promise<FeedbackView | null> {
  try {
    const res = await call(`/kids/parent/feedback?t=${encodeURIComponent(token)}`)
    if (!res.ok) return null
    return (await res.json()) as FeedbackView
  } catch {
    return null
  }
}

export async function postFeedback(body: {
  token: string
  mood: string
  values: { id: string; mark: string }[]
  note: string
}): Promise<{ ok: boolean; name: string; value: string }> {
  try {
    const res = await call('/kids/parent/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }, 20000)
    if (!res.ok) return { ok: false, name: '', value: '' }
    const data = (await res.json()) as { ok?: boolean; name?: string; value?: string }
    return { ok: data.ok === true, name: String(data.name || ''), value: String(data.value || '') }
  } catch {
    return { ok: false, name: '', value: '' }
  }
}

export async function postTelegramLink(childId: string, consent: boolean): Promise<{ ok: boolean; url: string }> {
  try {
    const res = await call('/kids/telegram/link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ child_id: childId, consent }),
    })
    online(res.ok)
    if (!res.ok) return { ok: false, url: '' }
    const data = (await res.json()) as { ok?: boolean; url?: string }
    return { ok: data.ok === true, url: String(data.url || '') }
  } catch {
    online(false)
    return { ok: false, url: '' }
  }
}

export async function postTelegramDisconnect(childId: string): Promise<boolean> {
  try {
    const res = await call('/kids/telegram/disconnect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ child_id: childId, consent: false }),
    })
    online(res.ok)
    if (!res.ok) return false
    const data = (await res.json()) as { ok?: boolean }
    return data.ok === true
  } catch {
    online(false)
    return false
  }
}

export async function fetchReportPdf(childId: string): Promise<Blob | null> {
  try {
    const res = await call(`/kids/report.pdf?child_id=${encodeURIComponent(childId)}&days=7`, undefined, 20000)
    if (!res.ok) return null
    online(true)
    return await res.blob()
  } catch {
    online(false)
    return null
  }
}

export async function postScreenTime(body: {
  child_id: string
  date: string
  minutes: number
  limit_minutes: number
  reached: boolean
}): Promise<void> {
  if (!body.child_id) return
  try {
    const res = await call('/kids/screen-time', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    online(res.ok)
  } catch {
    online(false)
  }
}

export async function postPrayer(body: Record<string, unknown>): Promise<void> {
  try {
    const res = await call('/kids/prayer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    online(res.ok)
  } catch {
    online(false)
  }
}

export async function postParentMessage(childId: string, text: string, hero = 'yusuf'): Promise<string | null> {
  let jobId: string | null = null
  try {
    const res = await call('/kids/parent/message', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ child_id: childId, text, hero }),
    }, 20000)
    online(res.ok)
    if (res.ok) {
      const data = (await res.json()) as { job_id?: string }
      jobId = data.job_id || null
    }
  } catch {
    online(false)
  }
  if (jobId) {
    try {
      localStorage.setItem('kanz.directorJob', JSON.stringify({ jobId, childId, hero, note: text }))
    } catch {
      /* ignore */
    }
  }
  return jobId
}

function reportParagraph(value: unknown): string {
  if (typeof value === 'string') return value
  if (!value || typeof value !== 'object') return ''
  const item = value as Record<string, unknown>
  const bits: string[] = []
  const summary = item.summary
  const grew = item.grew ?? item.improved
  const weak = item.weak ?? item.needs_work
  if (typeof summary === 'string' && summary.trim()) bits.push(summary.trim())
  if (typeof grew === 'string' && grew.trim()) bits.push(`Growing: ${grew.trim().split('_').join(' ')}.`)
  if (typeof weak === 'string' && weak.trim()) bits.push(`Needs practice: ${weak.trim().split('_').join(' ')}.`)
  if (Array.isArray(item.tips)) {
    for (const tip of item.tips) {
      if (typeof tip === 'string' && tip.trim()) bits.push(tip.trim())
    }
  }
  return bits.join(' ')
}

export async function fetchReport(child: Child, plans: DayPlan[], lang: Lang): Promise<{ text: string; bars: { value: string; count: number }[] }> {
  const fallback = () => weekReport(child, plans, lang)
  try {
    const res = await call(`/kids/report?child_id=${encodeURIComponent(child.id)}`)
    if (!res.ok) throw new Error(String(res.status))
    const data = await res.json() as { text?: unknown; report?: unknown }
    online(true)
    const local = fallback()
    const text = reportParagraph(data.text) || reportParagraph(data.report) || local.text
    return { text, bars: local.bars }
  } catch {
    online(false)
    return fallback()
  }
}

export async function fetchLog(childId: string): Promise<unknown[] | null> {
  try {
    const res = await call(`/kids/log?child_id=${encodeURIComponent(childId)}`)
    if (!res.ok) throw new Error(String(res.status))
    online(true)
    const data = await res.json() as unknown
    return Array.isArray(data) ? data : (data as { log?: unknown[] }).log ?? null
  } catch {
    online(false)
    return null
  }
}

export async function postDemo(childId: string): Promise<boolean> {
  try {
    const res = await call('/kids/demo/seed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ child_id: childId }),
    })
    online(res.ok)
    return res.ok
  } catch {
    online(false)
    return false
  }
}

export async function fetchHadith(value: string): Promise<HadithView | null> {
  try {
    const res = await call(`/kids/hadith?value=${encodeURIComponent(value)}`)
    if (res.status === 204) {
      online(true)
      return null
    }
    if (!res.ok) throw new Error(String(res.status))
    const data = await res.json() as { id?: string; arabic?: string; english?: string; reference?: string; verified?: boolean }
    online(true)
    if (data.verified !== true || !data.english || !data.id) return null
    return { id: data.id, arabic: data.arabic ?? '', english: data.english, reference: data.reference ?? '' }
  } catch {
    online(false)
    return hadithFor(value)
  }
}
