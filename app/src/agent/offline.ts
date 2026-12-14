import type { BankMission, Child, DayPlan, HadithView, Lang, LogItem, Mission, Story } from '../types'
import { addDays, hashString, todayKey } from '../lib/date'
import { makeStory } from '../data/stories'
import { sanitizeStory } from '../story/sanitize'
import bankJson from '../data/mission_bank.json'
import { faithOn, isFaithMission } from '../lib/faith'
import linesJson from '../data/lines.json'
import hadithJson from '../data/hadith_bank.json'
import { playableGames } from '../games/unlock'

const ALIASES: Record<string, string[]> = {
  honesty: ['honesty'],
  kindness: ['kindness'],
  patience: ['patience'],
  respect_for_elders: ['respect_for_elders', 'respect'],
  helping: ['helping'],
  sharing: ['sharing'],
  cleanliness: ['cleanliness'],
  gratitude: ['gratitude'],
  keeping_promises: ['keeping_promises', 'promises'],
  kindness_to_animals: ['kindness_to_animals', 'animals'],
}

const episodeModules = import.meta.glob('../data/episodes/*.json', { eager: true }) as Record<string, { default: unknown }>

export function missionBank(): BankMission[] {
  const data = bankJson as unknown
  if (Array.isArray(data)) return data as BankMission[]
  if (data && typeof data === 'object' && Array.isArray((data as { missions?: unknown }).missions)) {
    return (data as { missions: BankMission[] }).missions.filter((item) => faithOn() || !isFaithMission(item))
  }
  return []
}

export function localize(item: BankMission, lang: Lang): Mission {
  const title = lang === 'ur' ? item.title_ur : lang === 'roman' ? item.title_roman : item.title_en
  const why = lang === 'ur' ? item.why_ur : lang === 'roman' ? item.why_roman : item.why_en
  return {
    id: item.id,
    title: title || item.title_en,
    why: why || item.why_en,
    value: item.value,
    icon: item.icon,
    coins: item.coins,
    proof: item.proof,
    together: Boolean(item.together),
    needs: item.needs ?? [],
  }
}

export function fitsHome(item: BankMission, child: Child): boolean {
  const ages = item.age_groups ?? []
  if (ages.length && !ages.includes(child.ageGroup) && !ages.includes('all')) return false
  const have = new Set([...child.family, ...child.animals])
  return (item.needs ?? []).every((need) => have.has(need))
}

function ordered<T extends { id: string }>(list: T[], seed: string): T[] {
  return [...list].sort((a, b) => hashString(`${seed}:${a.id}`) - hashString(`${seed}:${b.id}`))
}

export function lineFor(moment: string, lang: Lang, seed: string): string {
  const book = linesJson as unknown as Record<string, Record<string, string[]>>
  const list = book[moment]?.[lang] ?? book[moment]?.en ?? []
  if (!list.length) return lang === 'ur' ? 'ہیلو' : 'Hello'
  return list[hashString(seed) % list.length] ?? list[0]
}

const BALANCED_FOCUS = ['kindness', 'honesty', 'helping', 'sharing', 'gratitude'] as const

export function effectiveFocusValues(child: Child, seed = child.id): string[] {
  if (child.focusValues.length) return child.focusValues
  const start = Math.abs(hashString(seed)) % BALANCED_FOCUS.length
  return [0, 1, 2].map((i) => BALANCED_FOCUS[(start + i) % BALANCED_FOCUS.length])
}

function weakest(child: Child): string {
  const focus = effectiveFocusValues(child)
  return [...focus].sort((a, b) => (child.valueScores[a] ?? 0.4) - (child.valueScores[b] ?? 0.4))[0] ?? 'kindness'
}

function pullText(node: unknown, out: string[], depth = 0): void {
  if (!node || depth > 7) return
  if (Array.isArray(node)) {
    node.forEach((item) => pullText(item, out, depth + 1))
    return
  }
  if (typeof node !== 'object') return
  const record = node as Record<string, unknown>
  for (const key of ['text', 'goal_text', 'reveal_text']) {
    const value = record[key]
    if (typeof value === 'string' && value.length > 20 && value.length < 280) out.push(value)
  }
  Object.values(record).forEach((value) => pullText(value, out, depth + 1))
}

function placeFromEpisode(ep: Record<string, unknown>): string {
  const blob = `${String(ep.place ?? '')} ${String(ep.zone ?? '')}`.toLowerCase()
  if (blob.includes('masjid')) return 'masjid_courtyard'
  if (blob.includes('farm')) return 'farm'
  if (blob.includes('kitchen')) return 'home_kitchen'
  if (blob.includes('garden')) return 'garden'
  if (blob.includes('street')) return 'street'
  if (blob.includes('park')) return 'park'
  if (blob.includes('school') || blob.includes('class')) return 'classroom'
  return 'home_room'
}

function episodeToStory(ep: Record<string, unknown>, heroName: string, valueOverride?: string): Story | null {
  if (typeof ep.episode_id !== 'string' || typeof ep.title !== 'string') return null
  const lines: string[] = []
  pullText(ep, lines)
  const unique = [...new Set(lines)].slice(0, 8)
  if (unique.length < 3) return null
  const place = placeFromEpisode(ep)
  const value = valueOverride ?? (typeof ep.value === 'string' ? ep.value : 'kindness')
  const name = heroName || 'friend'
  return sanitizeStory({
    story_id: String(ep.episode_id),
    title: String(ep.title),
    value,
    pages: [
      { shot: 'establish_zoom_in', place, hero_mood: 'talk', pet_mood: 'idle', line: unique[0].replaceAll('hero', name), sfx: null, choice: null },
      { shot: 'two_shot', place, hero_mood: 'think', pet_mood: 'happy', line: unique[1], sfx: null, choice: null },
      {
        shot: 'choice_freeze',
        place,
        hero_mood: 'think',
        pet_mood: 'think',
        line: unique[1],
        sfx: null,
        choice: {
          prompt: 'What would you do?',
          options: [
            { text: 'Be kind and honest', next_page: 3 },
            { text: 'Stop and think first', next_page: 4 },
          ],
        },
      },
      { shot: 'hero_walks_in_left', place, hero_mood: 'happy', pet_mood: 'happy', line: unique[2], sfx: null, choice: null },
      { shot: 'thinking_pause', place, hero_mood: 'think', pet_mood: null, line: unique[Math.min(3, unique.length - 1)], sfx: null, choice: null },
      { shot: 'celebrate_confetti', place, hero_mood: 'cheer', pet_mood: 'cheer', line: unique[unique.length - 1], sfx: 'success', choice: null },
    ],
    quiz: [
      { q: `What matters most in ${String(ep.title)}?`, options: ['Kindness and truth', 'Hiding', 'Blaming'], answer: 0 },
      { q: 'Who can help?', options: ['Family', 'A stranger online', 'Nobody'], answer: 0 },
      { q: 'How should we finish?', options: ['With a gentle heart', 'With anger', 'By walking away'], answer: 0 },
    ],
  })
}

/** Play a library episode inside the kids app (same origin / same port). */
export function storyFromEpisodeId(episodeId: string, heroName: string): Story | null {
  for (const mod of Object.values(episodeModules)) {
    const raw = mod.default
    if (!raw || typeof raw !== 'object') continue
    const ep = raw as Record<string, unknown>
    if (ep.episode_id !== episodeId) continue
    return episodeToStory(ep, heroName)
  }
  return null
}

export function storyFromLibrary(child: Child, value: string, lang: Lang, seed: string): Story | null {
  if (lang !== 'en') return null
  const stories: Story[] = []
  Object.values(episodeModules).forEach((mod) => {
    const raw = mod.default
    if (!raw || typeof raw !== 'object') return
    const ep = raw as Record<string, unknown>
    if (typeof ep.value === 'string' && ep.value !== value) return
    const built = episodeToStory(ep, child.name, value)
    if (built) stories.push(built)
  })
  if (!stories.length) return null
  return stories[hashString(seed) % stories.length] ?? null
}

export type PlanDraft = {
  missions: Mission[]
  together: Mission | null
  story: Story
  gameId: string
  lines: string[]
  weeks: { week: number; value: string; blurb: string }[]
  logs: LogItem[]
  handledMessage: boolean
}

function blurb(value: string, lang: Lang): string {
  const word = value.split('_').join(' ')
  if (lang === 'ur') return `اس ہفتے ہم ${word} سیکھیں گے۔`
  if (lang === 'roman') return `Is hafte hum ${word} seekhen ge.`
  return `This week we grow ${word}.`
}

export function planDraft(child: Child, lang: Lang, date: string): PlanDraft {
  const bank = missionBank().filter((item) => fitsHome(item, child))
  const pool = bank.length ? bank : missionBank()
  const focus = weakest(child)
  const used = new Set<string>()
  const regular = pool.filter((item) => !item.together)
  const togetherPool = pool.filter((item) => item.together)
  const focusList = ordered(regular.filter((item) => item.value === focus), `${date}:focus`)
  const varietyList = ordered(regular.filter((item) => item.value !== focus), `${date}:var`)
  const chosen: BankMission[] = []
  for (const item of focusList) {
    if (chosen.length >= 2) break
    chosen.push(item)
    used.add(item.id)
  }
  for (const item of varietyList) {
    if (chosen.length >= 3) break
    if (used.has(item.id)) continue
    chosen.push(item)
    used.add(item.id)
  }
  for (const item of ordered(regular, date)) {
    if (chosen.length >= 3) break
    if (used.has(item.id)) continue
    chosen.push(item)
  }
  let custom: Mission | null = null
  if (child.customMissions[0]) {
    custom = localize(child.customMissions[0], lang)
    chosen.splice(2, 1, child.customMissions[0])
  }
  const togetherItem = ordered(togetherPool.length ? togetherPool : missionBank().filter((item) => item.together), `${date}:tog`)[0] ?? null
  const missions = chosen.slice(0, 3).map((item) => (custom && item.id === child.customMissions[0]?.id ? custom : localize(item, lang)))
  const together = togetherItem ? localize(togetherItem, lang) : null
  const story = sanitizeStory(storyFromLibrary(child, focus, lang, date) ?? makeStory(focus, child.name, lang, date))
  const games = playableGames()
  const gameId = games[hashString(`${child.id}:${date}:game`) % games.length]
  const mix = effectiveFocusValues(child, date)
  const weeks = [0, 1, 2].map((index) => {
    const value = mix[index] || mix[0] || focus
    return { week: index + 1, value, blurb: blurb(value, lang) }
  })
  const morning = lineFor('morning', lang, `${date}:m`)
  const logs: LogItem[] = [
    { at: new Date().toISOString(), role: 'Planner', text: `Today leans on ${focus} because that value needs the most care.`, day: date },
    { at: new Date().toISOString(), role: 'Planner', text: `Picked ${missions.map((item) => item.title).join(', ')}.`, day: date, missionId: missions[0]?.id },
    { at: new Date().toISOString(), role: 'Storyteller', text: `Story: ${story.title}.`, day: date },
    { at: new Date().toISOString(), role: 'Coach', text: morning, day: date },
  ]
  let handledMessage = false
  if (child.parentMessage && !child.parentMessage.handled) {
    logs.push({
      at: new Date().toISOString(),
      role: 'Planner',
      text: `A parent note is in the plan: ${child.parentMessage.text}`,
      day: date,
    })
    handledMessage = true
  }
  return { missions, together, story, gameId, lines: [morning, lineFor('morning', lang, `${date}:m2`)], weeks, logs, handledMessage }
}

export function swapOne(child: Child, lang: Lang, date: string, current: Mission[], dropId: string): Mission | null {
  const used = new Set(current.map((item) => item.id))
  used.add(dropId)
  const next = ordered(missionBank().filter((item) => fitsHome(item, child) && !item.together && !used.has(item.id)), `${date}:swap:${dropId}`)[0]
  return next ? localize(next, lang) : null
}

export function hadithFor(value: string): HadithView | null {
  const raw = hadithJson as unknown
  const entries = Array.isArray(raw) ? raw : (raw as { entries?: unknown }).entries
  if (!Array.isArray(entries)) return null
  const keys = new Set([value, ...(ALIASES[value] ?? [])])
  for (const item of entries) {
    if (!item || typeof item !== 'object') continue
    const entry = item as { id?: string; arabic?: string; english?: string; reference?: string; values?: string[]; verified?: boolean }
    if (entry.verified !== true || !entry.english || !entry.id) continue
    if (!(entry.values ?? []).some((tag) => keys.has(tag))) continue
    return { id: entry.id, arabic: entry.arabic ?? '', english: entry.english, reference: entry.reference ?? '' }
  }
  return null
}

export function emptyPlan(child: Child, lang: Lang, date: string, draft: PlanDraft): DayPlan {
  return {
    date,
    missions: draft.missions,
    together: draft.together,
    done: [],
    parentDone: [],
    swapped: [],
    swapUsed: false,
    moods: {},
    photos: {},
    story: draft.story,
    storyDone: false,
    quizScore: 0,
    games: [],
    prayers: [],
    lines: draft.lines,
    weeks: draft.weeks,
    gameId: draft.gameId,
  }
}

export function weekReport(child: Child, plans: DayPlan[], lang: Lang): { text: string; bars: { value: string; count: number }[] } {
  const counts: Record<string, number> = {}
  plans.forEach((plan) => {
    ;[...plan.missions, plan.together].filter(Boolean).forEach((mission) => {
      if (!mission) return
      if (plan.done.includes(mission.id)) counts[mission.value] = (counts[mission.value] ?? 0) + 1
    })
  })
  const bars = Object.entries(counts).map(([value, count]) => ({ value, count }))
  const grew = bars.sort((a, b) => b.count - a.count)[0]
  const weak = [...effectiveFocusValues(child)].sort((a, b) => (child.valueScores[a] ?? 0.4) - (child.valueScores[b] ?? 0.4))[0] ?? 'kindness'
  const name = grew ? grew.value.split('_').join(' ') : 'kindness'
  const weakName = weak.split('_').join(' ')
  const text = lang === 'ur'
    ? `${child.name} نے ${name} میں اچھی محنت کی۔ ${weakName} کو ابھی نرم مشق چاہیے۔ ایک چھوٹا کام ساتھ کریں اور ایک سچ تعریف کریں۔`
    : lang === 'roman'
      ? `${child.name} ne ${name} mein achi mehnat ki. ${weakName} ko abhi narm mashq chahiye. Ek chhota kaam sath karein aur ek sachhi tareef karein.`
      : `${child.name} grew most in ${name}. ${weakName} still needs a gentle practice. Do one small task together and give one true word of praise.`
  return { text, bars }
}

export function buildDemo(child: Child, lang: Lang, today = todayKey()): { plans: Record<string, DayPlan>; logs: LogItem[]; scores: Record<string, number> } {
  const plans: Record<string, DayPlan> = {}
  const logs: LogItem[] = []
  const scores: Record<string, number> = { ...child.valueScores }
  for (let ago = 6; ago >= 0; ago -= 1) {
    const date = addDays(today, -ago)
    const draft = planDraft({ ...child, valueScores: scores, parentMessage: ago === 4 ? { text: 'He fought with his brother today', at: date, handled: false } : child.parentMessage }, lang, date)
    const plan = emptyPlan(child, lang, date, draft)
    const honesty = plan.missions.find((mission) => mission.value === 'honesty') ?? plan.missions[0]
    if (ago >= 5) {
      plan.swapped = honesty ? [honesty.id] : []
      plan.swapUsed = true
      scores.honesty = Math.max(0, (scores.honesty ?? 0.3) - 0.02)
      logs.push({ at: `${date}T08:00:00.000Z`, role: 'Checker', text: 'A mission was swapped. Honesty needs a softer try tomorrow.', day: date, missionId: honesty?.id })
    } else {
      plan.done = plan.missions.map((mission) => mission.id)
      scores.honesty = Math.min(1, (scores.honesty ?? 0.3) + 0.08)
      logs.push({ at: `${date}T18:00:00.000Z`, role: 'Checker', text: 'Honesty missions were finished. The score moves up.', day: date, missionId: honesty?.id })
    }
    logs.push(...draft.logs.map((item) => ({ ...item, day: date, at: `${date}T07:30:00.000Z` })))
    if (ago === 4) {
      logs.push({ at: `${date}T09:00:00.000Z`, role: 'Planner', text: 'Parent said the brothers fought. Tomorrow keeps a patience mission.', day: date })
    }
    plans[date] = plan
  }
  logs.push({ at: new Date().toISOString(), role: 'Coach', text: 'Demo week: honesty started weak, then the plan leaned in and it grew.', day: today })
  return { plans, logs, scores }
}

export function normalizeMission(raw: unknown, lang: Lang): Mission | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Partial<Mission> & Partial<BankMission>
  if (item.title_en || item.title) {
    if (item.title_en) return localize(item as BankMission, lang)
    return {
      id: String(item.id ?? 'mission'),
      title: String(item.title),
      why: String(item.why ?? ''),
      value: String(item.value ?? 'kindness'),
      icon: String(item.icon ?? '🌟'),
      coins: Number(item.coins ?? 10),
      proof: item.proof === 'photo' || item.proof === 'parent' ? item.proof : 'self',
      together: Boolean(item.together),
      needs: Array.isArray(item.needs) ? item.needs.map(String) : [],
    }
  }
  return null
}
