import type { Child, Lang, Mission } from '../types'
import { addDays, todayKey } from '../lib/date'
import { levelFromXp } from '../lib/level'
import { activeChild, useProfile } from '../state/profile'
import { readPlan, useDay } from '../state/day'
import { emptyBag, useRewards, type RewardBag } from '../state/rewards'
import { useBillu } from '../state/billu'
import { emptyWorld, useWorld, type WorldBag } from '../state/world'
import { useLog } from '../state/log'
import { useMood } from '../state/mood'
import { useSession } from '../state/session'
import { useSettings } from '../state/settings'
import { fetchHadith, fetchToday, postDemo, postGame, postMissionDone, postParentMessage, postPrayer, postStory, postSwap, saveProfile } from '../agent/client'
import { t as translate } from '../i18n'
import { buildDemo, lineFor, planDraft } from '../agent/offline'
import { badgeForValue } from '../data/badges'
import { MIRROR } from '../data/mirror'
import { shopItem } from '../data/shop'
import { burstCoins, celebrate } from '../fx'
import { play } from '../sound'
import { hapticSuccess } from '../haptics'

function bagOf(id: string): RewardBag {
  return useRewards.getState().bag(id)
}

function writeBag(id: string, bag: RewardBag) {
  useRewards.getState().write(id, bag)
}

function addReward(id: string, coins: number, xp: number) {
  const bag = bagOf(id)
  writeBag(id, { ...bag, coins: bag.coins + coins, xp: bag.xp + xp })
  if (coins > 0) {
    burstCoins(Math.min(8, Math.ceil(coins / 5)))
    play('coin')
  }
}

function touchStreak(id: string, date: string): boolean {
  const bag = bagOf(id)
  if (bag.lastStreakDate === date) return false
  const yesterday = addDays(date, -1)
  let streak = bag.streak
  let freeze = bag.freeze
  let lost = false
  if (!bag.lastStreakDate || bag.lastStreakDate === yesterday) streak += 1
  else if (freeze > 0) {
    freeze -= 1
    streak += 1
  } else {
    lost = bag.streak > 0
    streak = 1
  }
  let lastGiftStreak = bag.lastGiftStreak
  const badges = new Set(bag.badges)
  if (streak > 0 && streak % 7 === 0 && lastGiftStreak !== streak) {
    freeze += 1
    lastGiftStreak = streak
    badges.add('week_gift')
    badges.add('seven_flame')
  }
  if (streak >= 7) badges.add('seven_flame')
  writeBag(id, { ...bagOf(id), streak, freeze, lastStreakDate: date, lastGiftStreak, badges: [...badges] })
  if (lost) {
    useMood.getState().setHero('sad')
    useLog.getState().add(id, { at: new Date().toISOString(), role: 'Coach', text: lineFor('streak_lost', useProfile.getState().language, date), day: date })
  }
  return lost
}

function grantBadge(id: string, badge: string | null) {
  if (!badge) return
  const bag = bagOf(id)
  if (bag.badges.includes(badge)) return
  writeBag(id, { ...bag, badges: [...bag.badges, badge] })
}

function stageFor(points: number): number {
  if (points >= 24) return 2
  if (points >= 10) return 1
  return 0
}

export async function ensureToday(date = todayKey()): Promise<void> {
  const child = activeChild()
  if (!child) return
  if (readPlan(child.id, date)) return
  const lang = useProfile.getState().language
  const bundle = await fetchToday(child, lang, date)
  useDay.getState().savePlan(child.id, bundle.plan)
  useLog.getState().addMany(child.id, bundle.logs)
  if (bundle.handledMessage && child.parentMessage) {
    useProfile.getState().patchActive({ parentMessage: { ...child.parentMessage, handled: true } })
  }
}

export type MissionOutcome = {
  status: 'partial' | 'done' | 'noop' | 'unclear' | 'parent'
  line?: string
}

export async function completeMission(missionId: string, mood: string, photo?: string, asParent = false): Promise<MissionOutcome> {
  const child = activeChild()
  if (!child) return { status: 'noop' }
  const date = todayKey()
  const plan = readPlan(child.id, date)
  if (!plan) return { status: 'noop' }
  const mission = [...plan.missions, plan.together].find((item) => item && item.id === missionId) as Mission | undefined
  if (!mission) return { status: 'noop' }
  const done = new Set(plan.done)
  const parentDone = new Set(plan.parentDone)
  if (asParent) {
    parentDone.add(missionId)
    if (!mission.together) done.add(missionId)
  } else done.add(missionId)
  const togetherReady = mission.together && done.has(missionId) && parentDone.has(missionId)
  const alreadyPaid = mission.together ? plan.done.includes(missionId) && plan.parentDone.includes(missionId) : plan.done.includes(missionId)
  let photoLine = ''
  let parentCanConfirm = false
  if (photo) {
    const remote = await postMissionDone({
      child_id: child.id,
      date,
      mission_id: missionId,
      proof: 'photo',
      mood,
      photo_b64: photo,
    })
    const verdict = typeof remote?.verdict === 'string' ? remote.verdict : typeof remote?.waiting === 'string' ? remote.waiting : remote ? 'yes' : 'yes'
    photoLine = typeof remote?.child_line === 'string' ? remote.child_line : ''
    parentCanConfirm = !remote || remote.parent_can_confirm === true
    const lang = useProfile.getState().language
    if (!remote) {
      photoLine = photoLine || translate(lang, 'photo_fallback')
      useLog.getState().add(child.id, {
        at: new Date().toISOString(),
        role: 'Checker',
        text: 'Could not look at the photo. The mission is accepted and a parent can confirm.',
        day: date,
        missionId,
      })
    }
    if (verdict === 'unclear') {
      useLog.getState().add(child.id, {
        at: new Date().toISOString(),
        role: 'Checker',
        text: photoLine || 'Checker looked at the photo and asked for another one.',
        day: date,
        missionId,
      })
      return { status: 'unclear', line: photoLine || translate(useProfile.getState().language, 'photo_unclear') }
    }
    if (verdict === 'no') {
      useLog.getState().add(child.id, {
        at: new Date().toISOString(),
        role: 'Checker',
        text: photoLine || 'Checker did not see the task yet. A parent can confirm.',
        day: date,
        missionId,
      })
      return { status: 'parent', line: photoLine || translate(useProfile.getState().language, 'photo_parent') }
    }
  }
  useDay.getState().patch(child.id, date, {
    done: [...done],
    parentDone: [...parentDone],
    moods: { ...plan.moods, [missionId]: mood },
    photos: plan.photos,
  })
  if (mission.together && !togetherReady) return { status: 'partial', line: photoLine }
  if (alreadyPaid && !(asParent && mission.proof === 'parent' && !mission.together)) return { status: 'noop', line: photoLine }
  let coins = mission.coins
  if (mission.together) coins += 5
  if (asParent && mission.proof === 'parent') coins = mission.together ? coins : mission.coins
  if (!mission.together && asParent && plan.done.includes(missionId)) coins = mission.coins
  if (!mission.together && !asParent && mission.proof === 'parent') coins = mission.coins
  if (!mission.together && asParent && !plan.done.includes(missionId)) {
    /* parent confirmed the whole task */
  }
  const firstToday = plan.done.length === 0
  addReward(child.id, coins, coins)
  const scores = { ...child.valueScores }
  const delta = asParent ? 0.12 : 0.08
  scores[mission.value] = Math.max(0, Math.min(1, (scores[mission.value] ?? 0.4) + delta))
  useProfile.getState().setScores(scores)
  const rewardBag = bagOf(child.id)
  const missionPoints = rewardBag.missionPoints + (alreadyPaid ? 0 : 1)
  const nextStage = stageFor(missionPoints + rewardBag.carePoints)
  writeBag(child.id, { ...bagOf(child.id), missionPoints, billuStage: nextStage })
  if (firstToday) touchStreak(child.id, date)
  grantBadge(child.id, badgeForValue(mission.value))
  if (mission.together && togetherReady) grantBadge(child.id, 'family_team')
  const world = useWorld.getState().read(child.id)
  const icon = MIRROR[mission.value] ?? '✨'
  useWorld.getState().write(child.id, { ...world, mirror: [...world.mirror, icon].slice(-12) })
  useMood.getState().setBoth('cheer')
  const doneLine = photoLine
    ? photoLine
    : `${mission.title} is done. ${mission.value.split('_').join(' ')} grows a little.`
  useLog.getState().add(child.id, {
    at: new Date().toISOString(),
    role: 'Checker',
    text: parentCanConfirm ? `${doneLine} A parent can confirm.` : doneLine,
    day: date,
    missionId,
  })
  const regularDone = plan.missions.filter((item) => done.has(item.id) || item.id === missionId).length
  if (!mission.together && regularDone >= plan.missions.length) {
    useSession.getState().setMasha(true)
    celebrate()
    play('success')
    hapticSuccess()
    grantBadge(child.id, 'full_day')
    useLog.getState().add(child.id, { at: new Date().toISOString(), role: 'Coach', text: lineFor('all_done', useProfile.getState().language, date), day: date })
  } else {
    play('success')
  }
  const partyTotal = Object.values(useRewards.getState().byChild).reduce((sum, item) => sum + item.missionPoints, 0)
  if (partyTotal >= 20 && !bagOf(child.id).partyDone) {
    writeBag(child.id, { ...bagOf(child.id), partyDone: true })
    celebrate()
  }
  if (!photo) {
    void postMissionDone({
      child_id: child.id,
      date,
      mission_id: missionId,
      proof: asParent ? 'parent' : mission.proof,
      mood,
    })
  }
  return { status: 'done', line: photoLine || undefined }
}

export async function swapMission(missionId: string): Promise<boolean> {
  const child = activeChild()
  if (!child) return false
  const date = todayKey()
  const plan = readPlan(child.id, date)
  if (!plan || plan.swapUsed) return false
  const current = [...plan.missions]
  const index = current.findIndex((item) => item.id === missionId)
  if (index < 0) return false
  const lang = useProfile.getState().language
  const next = await postSwap(child, lang, date, missionId, current)
  if (!next) return false
  current[index] = next
  const scores = { ...child.valueScores }
  const prev = plan.missions[index]
  scores[prev.value] = Math.max(0, Math.min(1, (scores[prev.value] ?? 0.4) - 0.02))
  useProfile.getState().setScores(scores)
  useDay.getState().patch(child.id, date, { missions: current, swapped: [...plan.swapped, missionId], swapUsed: true })
  useLog.getState().add(child.id, { at: new Date().toISOString(), role: 'Planner', text: `Swapped a mission for ${next.title}.`, day: date, missionId: next.id })
  return true
}

export async function completeStory(score: number): Promise<void> {
  const child = activeChild()
  if (!child) return
  const date = todayKey()
  const plan = readPlan(child.id, date)
  if (!plan || plan.storyDone) return
  const coins = 5 + score * 5
  useDay.getState().patch(child.id, date, { storyDone: true, quizScore: score })
  addReward(child.id, coins, coins)
  grantBadge(child.id, 'story_heart')
  play('success')
  celebrate()
  void postStory({ child_id: child.id, date, story_id: plan.story.story_id, choice: 0, quiz_score: score })
}

/** Return from the classic library game in the old 3D app. */
export async function completeLibraryStory(episodeId: string): Promise<void> {
  const child = activeChild()
  if (!child || !episodeId) return
  const date = todayKey()
  await ensureToday(date)
  const plan = readPlan(child.id, date)
  if (!plan || plan.storyDone) return
  const coins = 15
  useDay.getState().patch(child.id, date, { storyDone: true, quizScore: 3 })
  addReward(child.id, coins, coins)
  grantBadge(child.id, 'story_heart')
  play('success')
  celebrate()
  const storyId = plan.story?.story_id ?? episodeId
  void postStory({ child_id: child.id, date, story_id: storyId, choice: 0, quiz_score: 3 })
}

export async function completeGame(gameId: string, stars: 0 | 1 | 2 | 3): Promise<void> {
  const child = activeChild()
  if (!child) return
  const date = todayKey()
  const plan = readPlan(child.id, date)
  if (!plan) return
  const coins = stars * 5
  const games = [...plan.games.filter((item) => item.id !== gameId), { id: gameId, stars }]
  useDay.getState().patch(child.id, date, { games })
  addReward(child.id, coins, coins)
  grantBadge(child.id, 'player')
  if (stars === 3) grantBadge(child.id, 'three_stars')
  if (coins > 0) play('success')
  void postGame({ child_id: child.id, date, game_id: gameId, stars })
}

export async function markPrayer(prayer: string): Promise<void> {
  const child = activeChild()
  if (!child) return
  const date = todayKey()
  const plan = readPlan(child.id, date)
  if (!plan || plan.prayers.includes(prayer)) return
  const prayers = [...plan.prayers, prayer]
  useDay.getState().patch(child.id, date, { prayers })
  addReward(child.id, 4, 4)
  if (prayers.length >= 5) {
    const bag = bagOf(child.id)
    const yesterday = addDays(date, -1)
    const streak = !bag.lastFullPrayer || bag.lastFullPrayer === yesterday ? bag.prayerStreak + 1 : bag.lastFullPrayer === date ? bag.prayerStreak : 1
    writeBag(child.id, { ...bagOf(child.id), prayerStreak: streak, lastFullPrayer: date })
    addReward(child.id, 10, 10)
    grantBadge(child.id, 'five_lamps')
    celebrate()
  }
  play('success')
  void postPrayer({ child_id: child.id, date, prayer })
}

export function buyItem(itemId: string): boolean {
  const child = activeChild()
  if (!child) return false
  const item = shopItem(itemId)
  if (!item) return false
  const bag = bagOf(child.id)
  const level = levelFromXp(bag.xp).level
  if (level < item.level || bag.coins < item.price) return false
  const world = useWorld.getState().read(child.id)
  const next: WorldBag = {
    ...world,
    owned: world.owned.includes(itemId) ? world.owned : [...world.owned, itemId],
    food: { ...world.food },
    room: { ...world.room },
    garden: { ...world.garden },
  }
  if (item.place === 'food' && item.food) next.food[item.food] = (next.food[item.food] ?? 0) + 1
  if (item.place === 'room' && item.slot) next.room[item.slot] = itemId
  if (item.place === 'garden' && item.slot) next.garden[item.slot] = itemId
  if (item.place === 'wear' && item.cat === 'clothes' && item.color) next.kurta = item.color
  if (item.place === 'wear' && item.cat === 'hats' && item.color) {
    next.capColor = item.color
    next.capOn = true
  }
  useWorld.getState().write(child.id, next)
  writeBag(child.id, { ...bag, coins: bag.coins - item.price })
  grantBadge(child.id, 'shopper')
  if (Object.keys(next.garden).length >= 2) grantBadge(child.id, 'garden')
  play('coin')
  return true
}

export function setWear(patch: Partial<Pick<WorldBag, 'kurta' | 'capColor' | 'capOn'>>): void {
  const child = activeChild()
  if (!child) return
  const world = useWorld.getState().read(child.id)
  useWorld.getState().write(child.id, { ...world, ...patch })
  play('tap')
}

/** Place an owned furniture item into a room slot (or clear the slot). */
export function placeRoomItem(slot: string, itemId: string | null): boolean {
  const child = activeChild()
  if (!child) return false
  const world = useWorld.getState().read(child.id)
  if (itemId) {
    const item = shopItem(itemId)
    if (!item || item.place !== 'room' || item.slot !== slot) return false
    if (!world.owned.includes(itemId)) return false
  }
  const room = { ...world.room }
  if (itemId) room[slot] = itemId
  else delete room[slot]
  useWorld.getState().write(child.id, { ...world, room })
  play('tap')
  return true
}

export function care(kind: 'feed' | 'play' | 'bath' | 'sleep', food?: string): boolean {
  const child = activeChild()
  if (!child) return false
  const world = useWorld.getState().read(child.id)
  if (kind === 'feed') {
    const key = food ?? 'milk'
    if ((world.food[key] ?? 0) <= 0) return false
    useWorld.getState().write(child.id, { ...world, food: { ...world.food, [key]: world.food[key] - 1 } })
    useBillu.getState().bump(child.id, 'hunger', 25)
  } else if (kind === 'play') useBillu.getState().bump(child.id, 'fun', 25)
  else if (kind === 'bath') useBillu.getState().bump(child.id, 'clean', 30)
  else useBillu.getState().bump(child.id, 'sleep', 30)
  const bag = bagOf(child.id)
  const carePoints = bag.carePoints + 1
  const billuStage = stageFor(bag.missionPoints + carePoints)
  writeBag(child.id, { ...bag, carePoints, billuStage })
  if (carePoints >= 5) grantBadge(child.id, 'billu_friend')
  useMood.getState().setBillu(kind === 'sleep' ? 'sleep' : 'happy')
  return true
}

export async function tellAgent(text: string): Promise<void> {
  const child = activeChild()
  if (!child || !text.trim()) return
  const note = { text: text.trim(), at: new Date().toISOString(), handled: false }
  useProfile.getState().patchActive({ parentMessage: note })
  useLog.getState().add(child.id, { at: note.at, role: 'Planner', text: `Parent note saved. Tomorrow's plan will change. ${note.text}`, day: todayKey() })
  void postParentMessage(child.id, note.text, child.hero || 'yusuf')
}

export function addCustomMission(title: string, value: string): void {
  const child = activeChild()
  if (!child || !title.trim()) return
  const item = {
    id: `custom_${Date.now()}`,
    title_en: title.trim(),
    title_ur: title.trim(),
    title_roman: title.trim(),
    why_en: 'A parent chose this mission.',
    why_ur: 'والدین نے یہ مشن چنا۔',
    why_roman: 'Walidain ne yeh mission chuna.',
    value,
    age_groups: [child.ageGroup],
    needs: [],
    icon: '📝',
    coins: 15,
    proof: 'parent' as const,
    together: false,
  }
  useProfile.getState().patchActive({ customMissions: [...child.customMissions, item] })
}

export async function runDemo(): Promise<void> {
  const child = activeChild()
  if (!child) return
  const lang = useProfile.getState().language
  const seeded = await postDemo(child.id)
  const demo = buildDemo(child, lang)
  useDay.getState().savePlan(child.id, demo.plans[todayKey()] ?? Object.values(demo.plans)[0])
  Object.values(demo.plans).forEach((plan) => useDay.getState().savePlan(child.id, plan))
  useLog.getState().replace(child.id, demo.logs)
  useProfile.getState().setScores(demo.scores)
  const doneCount = Object.values(demo.plans).reduce((sum, plan) => sum + plan.done.length, 0)
  writeBag(child.id, { ...bagOf(child.id), missionPoints: Math.max(bagOf(child.id).missionPoints, doneCount) })
  if (!seeded) {
    useLog.getState().add(child.id, { at: new Date().toISOString(), role: 'Coach', text: 'Demo history was built on this phone because the agent was offline.', day: todayKey() })
  }
  }

export async function resetAll(): Promise<void> {
  useProfile.getState().hardReset()
  useDay.getState().hardReset()
  useRewards.getState().hardReset()
  useBillu.getState().hardReset()
  useWorld.getState().hardReset()
  useSettings.getState().hardReset()
  useLog.getState().hardReset()
  useSession.getState().lockParent()
  const keys: string[] = []
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i)
    if (key && key.startsWith('kanz.')) keys.push(key)
  }
  keys.forEach((key) => localStorage.removeItem(key))
}

export function missedMissions(childId: string): boolean {
  const date = todayKey()
  const yesterday = addDays(date, -1)
  const before = addDays(date, -2)
  const days = useDay.getState().byChild[childId] ?? {}
  const a = days[yesterday]
  const b = days[before]
  if (!a || !b) return false
  return a.done.length === 0 && b.done.length === 0
}

export function coachLine(moment: 'morning' | 'mission_done' | 'all_done' | 'streak_lost' | 'night'): string {
  const child = activeChild()
  const lang = useProfile.getState().language
  return lineFor(moment, lang, `${todayKey()}:${moment}:${child?.id ?? 'x'}`)
}

export async function loadHadith(value: string) {
  return fetchHadith(value)
}

export function plansThisWeek(childId: string): import('../types').DayPlan[] {
  const start = addDays(todayKey(), -6)
  const days = useDay.getState().byChild[childId] ?? {}
  return Object.values(days).filter((plan) => plan.date >= start)
}

export async function publishProfile(child: Child, lang: Lang): Promise<void> {
  await saveProfile(child, lang)
  const draft = planDraft(child, lang, todayKey())
  useDay.getState().savePlan(child.id, (await fetchToday(child, lang, todayKey())).plan)
  useLog.getState().addMany(child.id, draft.logs)
  void draft
}

export function levelNow(): number {
  const child = activeChild()
  if (!child) return 1
  return levelFromXp(bagOf(child.id).xp).level
}
