/**
 * Guarantee every episode opens with the cast acting out the problem
 * (emotions + voices + camera) before Yusuf takes control.
 */
import type { Cutscene, CutsceneShot, EpisodeCastMember, EpisodeV3 } from './types'

const HERO_RE = /^(hero|yusuf|mariyam)$/i
const ASLAM_RE = /professor\s*aslam|\baslam\b/i

/** Cast who typically belong in each place (filter intro actors). */
const PLACE_CAST: Record<string, RegExp> = {
  school: /aunty\s*amina|teacher\s*amina|shamma|bilal|ali|hiba|mariyam|yusuf|hamza/i,
  city: /uncle\s*saeed|uncle\s*jameel|shamma|bilal|zara|ali|abbu|ammi|aunty\s*amina|teacher\s*amina/i,
  mosque: /abbu|dada\s*jan|bilal|yusuf|uncle\s*saeed|aunty\s*amina|teacher\s*amina/i,
  kitchen: /ammi|dadi\s*jan|hamza|mariyam|yusuf/i,
  home: /ammi|abbu|dada|dadi|hamza|bilal|billu|mariyam|yusuf/i,
  home_rooms: /ammi|abbu|dada|dadi|hamza|billu|mariyam|yusuf/i,
  outdoor: /ammi|abbu|bilal|doggi|hen|calf|hamza|mariyam|yusuf/i,
  bedroom: /mariyam|hiba|billu|hamza|ammi/i,
}

function placeOk(place: string, id: string): boolean {
  const key = String(place || 'home').toLowerCase()
  const re = PLACE_CAST[key] || PLACE_CAST[key.replace(/_interior$/, '')]
  if (!re) return !HERO_RE.test(id)
  return re.test(id) || HERO_RE.test(id)
}

function emotionFromFeeling(feeling?: string, role?: string, problem?: string): string {
  const blob = `${feeling || ''} ${role || ''} ${problem || ''}`.toLowerCase()
  if (/cry|tear|sob|lost|broken|miss/.test(blob)) return 'cry'
  if (/guilt|ashamed|nervous|anxious|scared|afraid|worry|worried/.test(blob)) return 'worried'
  if (/angry|mad|cross|upset|fight/.test(blob)) return 'angry'
  if (/think|puzzle|wonder|secret/.test(blob)) return 'thinking'
  if (/happy|joy|proud|laugh/.test(blob)) return 'happy'
  if (/sad|hurt|alone/.test(blob)) return 'cry'
  return 'worried'
}

function defaultSpot(place: string, index: number): string {
  const p = String(place || '').toLowerCase()
  if (p === 'school') return index === 0 ? 'teacher_desk' : index === 1 ? 'desk_row_1' : 'yard_bench_1'
  if (p === 'city') return index === 0 ? 'market' : index === 1 ? 'park' : 'street'
  if (p === 'kitchen') return index === 0 ? 'counter' : 'table'
  if (p === 'mosque') return index === 0 ? 'courtyard' : 'entrance'
  if (p === 'bedroom') return index === 0 ? 'bed' : 'desk'
  return index === 0 ? 'sofa' : index === 1 ? 'armchair' : 'door'
}

function castList(ep: EpisodeV3): EpisodeCastMember[] {
  const fromCast = (ep.cast || []).map((c) => ({
    ...c,
    name: c.name || c.id || 'friend',
    id: c.id || c.name || 'friend',
  }))
  if (fromCast.length) return fromCast
  const scene0 = ep.scenes?.[0]
  return (scene0?.characters || []).map((c) => ({
    name: c.name || c.id || 'friend',
    id: c.id || c.name || 'friend',
    feeling: c.feeling || c.anim || c.state,
    spot: c.spot,
    anim: c.anim,
  }))
}

function problemText(ep: EpisodeV3): string {
  return (
    ep.problem_card?.goal ||
    ep.problem_card?.title ||
    ep.goal ||
    ep.intro_text ||
    ep.title ||
    'Something feels wrong.'
  )
}

/** Rewrite any Professor Aslam mention to Aunty Amina (character removed). */
export function stripProfessorAslam<T>(value: T): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') {
      return v
        .replace(/Professor\s*Aslam/gi, 'Teacher Amina')
        .replace(/Aunty\s*Amina/gi, 'Teacher Amina')
        .replace(/\bAslam\b/gi, 'Amina')
        .replace(/professor_aslam/gi, 'aunty_amina')
    }
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {}
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        out[k] = walk(val)
      }
      return out
    }
    return v
  }
  return walk(value) as T
}

/**
 * Build a 4–6 shot intro where cast act out the problem with emotions,
 * before the problem card / Yusuf control.
 */
export function buildProblemIntroCutscene(ep: EpisodeV3): Cutscene {
  const place = ep.place || 'home'
  const problem = problemText(ep)
  const all = castList(ep)
  const locals = all.filter((c) => {
    const id = c.id || c.name || ''
    if (HERO_RE.test(id) || ASLAM_RE.test(id)) return false
    return placeOk(place, id)
  })
  const pool = locals.length ? locals : all.filter((c) => !HERO_RE.test(c.id || c.name || ''))
  const lead = pool[0] || { id: 'Teacher Amina', name: 'Teacher Amina', feeling: 'worried' }
  const second = pool[1] || pool[0] || lead
  const third = pool[2] || second
  const leadId = String(lead.id || lead.name)
  const secondId = String(second.id || second.name)
  const thirdId = String(third.id || third.name)
  const leadEmotion = emotionFromFeeling(lead.feeling, lead.role_in_story, problem)
  const spot0 = lead.spot || defaultSpot(place, 0)
  const spot1 = second.spot || defaultSpot(place, 1)
  const spot2 = third.spot || defaultSpot(place, 2)

  const leadLine =
    leadEmotion === 'cry'
      ? `Oh no… ${problem}`
      : leadEmotion === 'angry'
        ? `This is not fair! ${problem}`
        : leadEmotion === 'thinking'
          ? `Hmm… ${problem}`
          : `I feel worried. ${problem}`

  const shots: CutsceneShot[] = [
    {
      camera: 'wide',
      duration: 3.2,
      look_at: leadId,
      actors: [
        { id: leadId, spot: spot0, anim: leadEmotion },
        { id: secondId, spot: spot1, anim: 'worried', face: leadId },
        ...(thirdId !== secondId
          ? [{ id: thirdId, spot: spot2, anim: 'idle' as string, face: leadId }]
          : []),
      ],
      line: {
        speaker: 'Narrator',
        text: problem,
      },
    },
    {
      camera: 'closeup',
      duration: 3.5,
      look_at: leadId,
      actors: [{ id: leadId, spot: spot0, anim: leadEmotion }],
      line: { speaker: leadId, text: leadLine },
    },
    {
      camera: 'two_shot',
      duration: 3.4,
      look_at: leadId,
      look_at_b: secondId,
      actors: [
        { id: leadId, spot: spot0, anim: leadEmotion, face: secondId },
        {
          id: secondId,
          spot: spot1,
          anim: secondId === leadId ? 'worried' : 'thinking',
          face: leadId,
        },
      ],
      line: {
        speaker: secondId,
        text:
          secondId === leadId
            ? 'Someone kind needs to help.'
            : `What happened? Are you alright, ${leadId.split(' ')[0]}?`,
      },
    },
    {
      camera: 'closeup',
      duration: 3,
      look_at: 'hero',
      actors: [{ id: 'hero', anim: 'worried', face: leadId }],
      line: {
        speaker: 'hero',
        text: 'I can help. I just need to choose the kind thing.',
      },
    },
    {
      camera: 'over_shoulder',
      duration: 3.2,
      look_at: leadId,
      look_at_b: 'hero',
      actors: [
        { id: leadId, spot: spot0, anim: leadEmotion, face: 'hero' },
        { id: 'hero', anim: 'thinking', face: leadId },
      ],
      line: {
        speaker: 'Narrator',
        text: ep.problem_card?.title
          ? `${ep.problem_card.title}. Can you help?`
          : 'Can you help make this right?',
      },
    },
  ]

  if (pool.length >= 3) {
    shots.push({
      camera: 'pan',
      duration: 3,
      pan_from: leadId,
      pan_to: thirdId,
      look_at: leadId,
      look_at_b: thirdId,
      actors: [
        { id: leadId, spot: spot0, anim: leadEmotion },
        { id: thirdId, spot: spot2, anim: 'thinking', face: leadId },
      ],
      line: {
        speaker: thirdId,
        text: 'We should tell the truth and be kind.',
      },
    })
  }

  return { shots }
}

/** True only when there is no intro at all. An authored intro is never thrown away. */
export function introNeedsRebuild(cut: Cutscene | undefined | null): boolean {
  const n = cut?.shots?.length ?? 0
  return n < 1
}

/** Ensure episode has a problem-acting intro; strip Aslam. */
export function ensureProblemIntro(ep: EpisodeV3): EpisodeV3 {
  let out = stripProfessorAslam(ep)
  // Clean cast ids
  if (out.cast?.length) {
    out = {
      ...out,
      cast: out.cast
        .filter((c) => !ASLAM_RE.test(c.id || c.name || ''))
        .map((c) => {
          const id = String(c.id || c.name || '')
          if (ASLAM_RE.test(id)) {
            return { ...c, id: 'Teacher Amina', name: 'Teacher Amina' }
          }
          return c
        }),
    }
  }
  if (introNeedsRebuild(out.intro_cutscene)) {
    out = { ...out, intro_cutscene: buildProblemIntroCutscene(out) }
  } else if (out.intro_cutscene?.shots) {
    // Keep the writer's shots. If nobody shows a feeling, give the last non-hero actor a worried face.
    const shots = out.intro_cutscene.shots
    const feeling = /cry|worried|happy|angry|thinking|sad|surpris|scared|laugh/i
    const hasEmotion = shots.some((s) => (s.actors || []).some((a) => feeling.test(a.anim || '')))
    if (!hasEmotion) {
      const copy = shots.map((s) => ({ ...s, actors: (s.actors || []).map((a) => ({ ...a })) }))
      for (let i = copy.length - 1; i >= 0; i--) {
        const actor = copy[i].actors?.find((a) => !/^(hero|yusuf|mariyam)$/i.test(a.id))
        if (actor) {
          actor.anim = 'worried'
          break
        }
      }
      out = { ...out, intro_cutscene: { ...out.intro_cutscene, shots: copy } }
    }
  }
  if (!out.problem_card) {
    out = {
      ...out,
      problem_card: {
        title: out.title || 'Today’s adventure',
        goal: out.goal || out.intro_text || 'Help kindly',
      },
    }
  }
  return out
}
