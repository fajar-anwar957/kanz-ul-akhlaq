/**
 * Map authored library / gold v3 JSON into the shape EpisodePlayer expects.
 * Preserves steps, spots, objects, props — only renames fields.
 */
import type {
  Cutscene,
  CutsceneLine,
  CutsceneShot,
  EpisodeChoiceOption,
  EpisodeDialogueLine,
  EpisodeSayOption,
  EpisodeSceneAction,
  EpisodeStep,
  EpisodeV3,
} from './types'
import { ensureProblemIntro } from './ensureProblemIntro'

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

function normalizeShot(raw: Record<string, unknown>): CutsceneShot {
  const actors = Array.isArray(raw.actors)
    ? (raw.actors as Array<Record<string, unknown>>).map((a) => ({
        id: String(a.id || a.name || 'friend'),
        spot: a.spot ? String(a.spot) : undefined,
        anim: a.anim ? String(a.anim) : undefined,
        face: a.face ? String(a.face) : undefined,
      }))
    : undefined
  const rawLines = Array.isArray(raw.lines) ? (raw.lines as Array<Record<string, unknown>>) : []
  const single = asRecord(raw.line)
  const mapped: CutsceneLine[] = []
  for (const entry of rawLines.length ? rawLines : single ? [single] : []) {
    const text = String(entry.text || '').trim()
    if (!text) continue
    mapped.push({
      speaker: String(entry.speaker || actors?.[0]?.id || 'Narrator'),
      text,
      portrait: entry.portrait ? String(entry.portrait) : undefined,
    })
  }
  const line = mapped[0]
  const camera = String(raw.camera || raw.shot || 'wide') as CutsceneShot['camera']
  const focus = raw.focus ? String(raw.focus) : undefined
  return {
    camera: (['wide', 'two_shot', 'closeup', 'over_shoulder', 'pan'].includes(camera)
      ? camera
      : 'wide') as CutsceneShot['camera'],
    duration: Number(raw.duration ?? raw.duration_s ?? 3.2) || 3.2,
    actors,
    line,
    lines: mapped.length ? mapped : undefined,
    look_at: raw.look_at ? String(raw.look_at) : focus,
    look_at_b: raw.look_at_b ? String(raw.look_at_b) : undefined,
    pan_from: raw.pan_from ? String(raw.pan_from) : undefined,
    pan_to: raw.pan_to ? String(raw.pan_to) : undefined,
  }
}

function normalizeCutscene(raw: unknown): Cutscene | undefined {
  const obj = asRecord(raw)
  if (!obj) return undefined
  const shots = Array.isArray(obj.shots)
    ? (obj.shots as unknown[]).map((s) => normalizeShot(asRecord(s) || {})).filter((s) => s.camera)
    : []
  return shots.length ? { shots } : undefined
}

function normalizeOption(raw: Record<string, unknown>, index: number): EpisodeChoiceOption {
  const set = asRecord(raw.set) || undefined
  return {
    id: String(raw.id || `opt_${index}`),
    label: String(raw.label || raw.text || `Choice ${index + 1}`),
    icon: raw.icon ? String(raw.icon) : undefined,
    points: typeof raw.points === 'number' ? raw.points : undefined,
    next: raw.next ? String(raw.next) : undefined,
    response: raw.response ? String(raw.response) : undefined,
    ending: raw.ending ? String(raw.ending) : undefined,
    set: set as Record<string, number> | undefined,
  }
}

function normalizeDialogue(raw: unknown): EpisodeDialogueLine[] | undefined {
  if (!Array.isArray(raw)) return undefined
  return (raw as Array<Record<string, unknown>>).map((l) => ({
    speaker: l.speaker ? String(l.speaker) : undefined,
    text: String(l.text || ''),
    portrait: l.portrait ? String(l.portrait) : undefined,
    emotion: l.emotion ? String(l.emotion) : l.anim ? String(l.anim) : undefined,
  }))
}

/** Agent icons are words (talk, ask, look...). Turn them into friendly emoji. */
const ICON_WORDS: Record<string, string> = {
  talk: '💬',
  ask: '❓',
  look: '👀',
  go: '🚶',
  help: '🤝',
  give: '🎁',
  sit: '🪑',
  kind: '😊',
  curious: '🤔',
  unkind: '😠',
}

function iconEmoji(raw: string): string {
  const key = raw.trim().toLowerCase()
  return ICON_WORDS[key] || raw
}

function normalizeSayOptions(raw: unknown): EpisodeSayOption[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined
  const out: EpisodeSayOption[] = []
  ;(raw as unknown[]).forEach((o, i) => {
    const r = asRecord(o)
    if (!r) return
    const text = String(r.text || r.label || r.say || '').trim()
    if (!text) return
    const reactRaw = r.reaction
    let reaction: EpisodeSayOption['reaction']
    if (typeof reactRaw === 'string') reaction = { text: reactRaw }
    else {
      const rr = asRecord(reactRaw)
      if (rr && (rr.text || rr.line)) {
        reaction = {
          speaker: rr.speaker ? String(rr.speaker) : undefined,
          text: String(rr.text || rr.line),
          emotion: rr.emotion ? String(rr.emotion) : undefined,
        }
      }
    }
    // Agent writes kind: kind | curious | unkind and try_again: true
    const toneRaw = r.tone || r.kind
    const tone = toneRaw ? String(toneRaw).toLowerCase() : undefined
    const retryRaw = typeof r.retry === 'boolean' ? r.retry : r.try_again
    out.push({
      id: String(r.id || `say_${i}`),
      text,
      tone,
      icon: r.icon ? iconEmoji(String(r.icon)) : undefined,
      reaction,
      retry: typeof retryRaw === 'boolean' ? retryRaw : tone === 'unkind',
    })
  })
  return out.length ? out : undefined
}

function normalizeActions(raw: unknown): EpisodeSceneAction[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined
  const out: EpisodeSceneAction[] = []
  ;(raw as unknown[]).forEach((a, i) => {
    const r = asRecord(a)
    if (!r) return
    const label = String(r.label || r.text || '').trim()
    if (!label) return
    // Agent menu rows use forward + happens.{lines|clue}
    const happens = asRecord(r.happens) || {}
    out.push({
      id: String(r.id || `act_${i}`),
      label,
      icon: r.icon ? iconEmoji(String(r.icon)) : undefined,
      target: r.target ? String(r.target) : undefined,
      lines: normalizeDialogue(r.lines ?? happens.lines),
      clue: r.clue ? String(r.clue) : happens.clue ? String(happens.clue) : undefined,
      advances: Boolean(r.advances ?? r.forward),
    })
  })
  return out.length ? out : undefined
}

function normalizeStep(raw: Record<string, unknown>): EpisodeStep {
  const type = String(raw.type || 'talk') as EpisodeStep['type']
  const clues = Array.isArray(raw.clues) ? (raw.clues as Array<Record<string, unknown>>) : []
  const clueSpots = clues
    .map((c) => (c.at ? String(c.at) : ''))
    .filter(Boolean)
  const clueMap: Record<string, string> = {}
  for (const c of clues) {
    if (c.at && c.text) clueMap[String(c.at).toLowerCase()] = String(c.text)
  }
  const hiding = Array.isArray(raw.hiding_spots)
    ? (raw.hiding_spots as unknown[]).map(String)
    : Array.isArray(raw.spots)
      ? (raw.spots as unknown[]).map(String)
      : undefined

  const options = Array.isArray(raw.options)
    ? (raw.options as unknown[]).map((o, i) => normalizeOption(asRecord(o) || {}, i))
    : undefined

  return {
    type,
    spot: raw.spot
      ? String(raw.spot)
      : raw.at
        ? String(raw.at)
        : raw.object
          ? String(raw.object)
          : undefined,
    character: raw.character
      ? String(raw.character)
      : raw.with
        ? String(raw.with)
        : raw.to
          ? String(raw.to)
          : undefined,
    target: raw.target
      ? String(raw.target)
      : raw.to
        ? String(raw.to)
        : raw.object
          ? String(raw.object)
          : undefined,
    item: raw.item ? String(raw.item) : undefined,
    hint: raw.hint ? String(raw.hint) : undefined,
    lesson: raw.lesson ? String(raw.lesson) : undefined,
    text: raw.text
      ? String(raw.text)
      : raw.reveal_text
        ? String(raw.reveal_text)
        : undefined,
    prompt: raw.prompt ? String(raw.prompt) : undefined,
    speaker: raw.speaker ? String(raw.speaker) : undefined,
    options,
    points: typeof raw.points === 'number' ? raw.points : undefined,
    lines: Array.isArray(raw.lines)
      ? (raw.lines as Array<Record<string, unknown>>).map((l) => ({
          speaker: l.speaker ? String(l.speaker) : undefined,
          text: String(l.text || ''),
          portrait: l.portrait ? String(l.portrait) : undefined,
        }))
      : undefined,
    spots: hiding,
    correct: raw.correct ? String(raw.correct) : undefined,
    clue_spots: clueSpots.length ? clueSpots : raw.clue_spots ? (raw.clue_spots as string[]) : undefined,
    clue_text: raw.clue_text ? String(raw.clue_text) : undefined,
    clue_texts: Object.keys(clueMap).length ? clueMap : undefined,
    feature: raw.feature ? String(raw.feature) : undefined,
    feature_id: raw.feature_id ? String(raw.feature_id) : undefined,
    activity: raw.activity ? String(raw.activity) : undefined,
    hold_seconds: typeof raw.hold_seconds === 'number' ? raw.hold_seconds : undefined,
    reveal_text: raw.reveal_text ? String(raw.reveal_text) : undefined,
    object: raw.object ? String(raw.object) : undefined,
    at: raw.at ? String(raw.at) : undefined,
    to: raw.to ? String(raw.to) : undefined,
    with: raw.with ? String(raw.with) : undefined,
    say_options: normalizeSayOptions(raw.say_options),
  }
}

/** Normalize any episode-like JSON into EpisodeV3 for the player. */
export function normalizeLibraryEpisode(raw: unknown, hero = 'Yusuf'): EpisodeV3 | null {
  const ep = asRecord(raw)
  if (!ep) return null
  const recipeId = String(ep.recipe_id || ep.episode_id || '')
  if (!recipeId) return null
  const scenesRaw = Array.isArray(ep.scenes) ? (ep.scenes as unknown[]) : []
  if (!scenesRaw.length) return null

  const cast = Array.isArray(ep.cast)
    ? (ep.cast as Array<Record<string, unknown>>).map((c) => ({
        name: String(c.name || c.id || 'friend'),
        id: String(c.id || c.name || 'friend'),
        role_in_story: c.role_in_story ? String(c.role_in_story) : undefined,
        goal: c.goal ? String(c.goal) : undefined,
        feeling: c.feeling ? String(c.feeling) : undefined,
        secret: c.secret_or_reason
          ? String(c.secret_or_reason)
          : c.secret
            ? String(c.secret)
            : undefined,
        spot: c.spot ? String(c.spot) : undefined,
        anim: c.anim ? String(c.anim) : undefined,
      }))
    : undefined

  const scenes = scenesRaw.map((s, i) => {
    const sc = asRecord(s) || {}
    const chars = Array.isArray(sc.characters)
      ? (sc.characters as Array<Record<string, unknown>>).map((c) => ({
          name: String(c.name || c.id || ''),
          id: String(c.id || c.name || ''),
          spot: String(c.spot || 'entrance'),
          state: c.state ? String(c.state) : undefined,
          animation: c.animation ? String(c.animation) : undefined,
          anim: c.anim ? String(c.anim) : undefined,
          feeling: c.feeling ? String(c.feeling) : undefined,
        }))
      : undefined
    const steps = Array.isArray(sc.steps)
      ? (sc.steps as unknown[]).map((st) => normalizeStep(asRecord(st) || {}))
      : []
    return {
      id: String(sc.id || `s${i + 1}`),
      place: sc.place ? String(sc.place) : undefined,
      goal: sc.goal ? String(sc.goal) : sc.goal_text ? String(sc.goal_text) : undefined,
      narration: sc.narration ? String(sc.narration) : undefined,
      characters: chars,
      dialogue: Array.isArray(sc.dialogue)
        ? (sc.dialogue as Array<Record<string, unknown>>).map((d) => ({
            speaker: d.speaker ? String(d.speaker) : undefined,
            text: String(d.text || ''),
            portrait: d.portrait ? String(d.portrait) : undefined,
          }))
        : undefined,
      steps,
      next: sc.next ? String(sc.next) : undefined,
      is_ending: Boolean(sc.is_ending),
      actions: normalizeActions(sc.actions),
    }
  })

  const endings = Array.isArray(ep.endings)
    ? (ep.endings as Array<Record<string, unknown>>).map((e) => ({
        id: String(e.id || 'end'),
        title: e.title ? String(e.title) : undefined,
        text: String(e.text || e.title || 'The end.'),
        condition: (e.condition as EpisodeV3['endings'] extends (infer U)[] | undefined
          ? U extends { condition?: infer C }
            ? C
            : never
          : never) ?? null,
        outro_cutscene: normalizeCutscene(e.outro_cutscene),
      }))
    : undefined

  const props = Array.isArray(ep.props)
    ? (ep.props as Array<Record<string, unknown>>).map((p) => ({
        id: String(p.id || p.prop || ''),
        prop: String(p.prop || p.id || ''),
        at: String(p.at || ''),
      })).filter((p) => p.id && p.prop)
    : undefined

  const problem = asRecord(ep.problem_card)

  const out: EpisodeV3 = {
    version: 3,
    recipe_id: recipeId,
    episode_id: String(ep.episode_id || recipeId),
    hero: String(ep.hero || hero),
    value: ep.value ? String(ep.value) : undefined,
    secondary_values: Array.isArray(ep.secondary_values)
      ? (ep.secondary_values as unknown[]).map(String)
      : undefined,
    title: ep.title ? String(ep.title) : undefined,
    place: String(ep.place || 'home'),
    zone: ep.zone ? String(ep.zone) : undefined,
    goal: ep.goal ? String(ep.goal) : undefined,
    intro_text: ep.intro_text ? String(ep.intro_text) : undefined,
    cast,
    intro_cutscene: normalizeCutscene(ep.intro_cutscene),
    problem_card: problem
      ? {
          title: String(problem.title || ep.title || 'Adventure'),
          goal: String(problem.goal || ep.goal || 'Be kind and help!'),
        }
      : undefined,
    scenes,
    endings,
    reflection_question: ep.reflection_question ? String(ep.reflection_question) : undefined,
    parent_note: ep.parent_note ? String(ep.parent_note) : undefined,
    real_life_mission: ep.real_life_mission ? String(ep.real_life_mission) : undefined,
    hadith_ids: Array.isArray(ep.hadith_ids) ? (ep.hadith_ids as unknown[]).map(String) : undefined,
    props,
    variables: asRecord(ep.variables) as Record<string, number> | undefined,
    twist: asRecord(ep.twist) as EpisodeV3['twist'],
    main_mechanic: ep.main_mechanic ? String(ep.main_mechanic) : undefined,
  }
  return ensureProblemIntro(out)
}
