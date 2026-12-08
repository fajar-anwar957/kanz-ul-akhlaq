/**
 * Canonical GLB map for every named character.
 * Missing models use a nearest stand-in GLB + tint + floating name label (never capsules).
 */

import * as THREE from 'three'

/** Characters that still need authored GLBs (stand-ins used until then). */
export const CHARACTERS_NEEDING_MODELS = [
  'Ammi',
  'Abbu',
  'Dada Jan',
  'Dadi Jan',
  'Hamza',
  'Zara',
  'Uncle Jameel',
  'Ali',
] as const

export interface StandInProfile {
  /** Existing model key in MODEL_BY_KEY */
  modelKey: string
  /** Human label for logs / reports */
  modelLabel: string
  /** Extra uniform scale after height fit (e.g. child stand-in 0.85) */
  scale: number
  /** Multiply mesh colour so two people sharing a GLB still look different */
  tint: string
}

/**
 * Age/gender-matched stand-ins. Ammi and Dadi Jan must NOT share Aunty Amina.
 * Hamza = child bilal scaled down.
 * Dada Jan uses Uncle Saeed (animated) — never a static T-pose model.
 */
export const STAND_IN_PROFILES: Record<string, StandInProfile> = {
  ammi: {
    modelKey: 'mariyam',
    modelLabel: 'Mariyam (adult-scaled mother)',
    scale: 1.15,
    tint: '#C4785A',
  },
  abbu: {
    modelKey: 'uncle_saeed',
    modelLabel: 'Uncle Saeed',
    scale: 1,
    tint: '#6B8F71',
  },
  'dada jan': {
    modelKey: 'uncle_saeed',
    modelLabel: 'Uncle Saeed (elder tint)',
    scale: 0.96,
    tint: '#A09070',
  },
  dada_jan: {
    modelKey: 'uncle_saeed',
    modelLabel: 'Uncle Saeed (elder tint)',
    scale: 0.96,
    tint: '#A09070',
  },
  'dadi jan': {
    modelKey: 'aunty_amina',
    modelLabel: 'Aunty Amina (elder tint)',
    scale: 0.94,
    tint: '#B8A0C8',
  },
  dadi_jan: {
    modelKey: 'aunty_amina',
    modelLabel: 'Aunty Amina (elder tint)',
    scale: 0.94,
    tint: '#B8A0C8',
  },
  hamza: {
    modelKey: 'bilal',
    modelLabel: 'Bilal (child 0.85)',
    scale: 0.85,
    tint: '#4FC3F7',
  },
  zara: {
    modelKey: 'shamma',
    modelLabel: 'Shamma',
    scale: 0.92,
    tint: '#F48FB1',
  },
  'uncle jameel': {
    modelKey: 'uncle_saeed',
    modelLabel: 'Uncle Saeed',
    scale: 1,
    tint: '#5B7C99',
  },
  uncle_jameel: {
    modelKey: 'uncle_saeed',
    modelLabel: 'Uncle Saeed',
    scale: 1,
    tint: '#5B7C99',
  },
  ali: {
    modelKey: 'yusuf',
    modelLabel: 'Yusuf',
    scale: 0.9,
    tint: '#26A69A',
  },
}

/** Display name → nearest existing model character key. */
export const CHARACTER_STAND_INS: Record<string, string> = Object.fromEntries(
  Object.entries(STAND_IN_PROFILES).map(([k, p]) => [k, p.modelKey]),
)

const standInsLogged = new Set<string>()

const MODEL_BY_KEY: Record<string, string> = {
  // Heroes / kids
  yusuf: '/models/yusuf.glb',
  mariyam: '/models/mariyam_shape.glb',
  bilal: '/models/bilal.glb',
  shamma: '/models/shamma.glb',

  // Adults with models
  aunty_amina: '/models/aunty_amina.glb',
  'aunty amina': '/models/aunty_amina.glb',
  teacher_amina: '/models/aunty_amina.glb',
  'teacher amina': '/models/aunty_amina.glb',
  uncle_saeed: '/models/uncle_saeed.glb',
  'uncle saeed': '/models/uncle_saeed.glb',

  // Animals
  billu: '/models/billu.glb',
  doggi: '/models/doggi.glb',
  dogi: '/models/doggi.glb',
  cow: '/models/cow.glb',
  calf: '/models/cow.glb',
  chicken: '/models/chicken.glb',
  hen: '/models/chicken.glb',
  hens: '/models/chicken.glb',

  // Antagonist
  thief: '/models/thief_animated.glb',
  'the thief': '/models/thief_animated.glb',
  'masked man': '/models/thief_animated.glb',
  masked_man: '/models/thief_animated.glb',
}

/** Normalize a display name / id to a lookup key. */
export function characterKey(id: string): string {
  return String(id ?? '')
    .trim()
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/\s+/g, ' ')
}

export function resolveStandInProfile(id: string): StandInProfile | null {
  const key = characterKey(id)
  if (!key) return null
  return STAND_IN_PROFILES[key] || STAND_IN_PROFILES[key.replace(/\s+/g, '_')] || null
}

export function resolveStandInKey(id: string): string | null {
  return resolveStandInProfile(id)?.modelKey ?? null
}

/**
 * Resolve a character id/name to a public GLB URL, or null if none exists.
 * Uses nearest stand-in when the character still needs a model. Never capsules.
 */
export function resolveCharacterModelUrl(
  id: string,
  explicitUrl?: string | null,
): string | null {
  if (explicitUrl && String(explicitUrl).trim()) return String(explicitUrl).trim()
  const key = characterKey(id)
  if (!key) return null
  // Professor Aslam removed — no model, no stand-in
  if (/professor.?aslam|^aslam$/.test(key)) return null
  if (MODEL_BY_KEY[key]) return MODEL_BY_KEY[key]
  const underscored = key.replace(/\s+/g, '_')
  if (MODEL_BY_KEY[underscored]) return MODEL_BY_KEY[underscored]
  // Fuzzy aliases
  if (/aunty.?amina|teacher.?amina|amina/.test(key) && !/ammi/.test(key)) return MODEL_BY_KEY.aunty_amina
  if (/uncle.?saeed|saeed/.test(key)) return MODEL_BY_KEY.uncle_saeed
  if (/uncle.?jameel|jameel/.test(key)) {
    const p = resolveStandInProfile(id)
    logStandIn(id, p?.modelLabel || 'Uncle Saeed')
    return MODEL_BY_KEY.uncle_saeed
  }
  if (/thief|masked/.test(key)) return MODEL_BY_KEY.thief
  if (/^hen|chicken/.test(key)) return MODEL_BY_KEY.chicken
  if (/cow|calf/.test(key)) return MODEL_BY_KEY.cow
  if (/doggi|dogi|\bdog\b/.test(key)) return MODEL_BY_KEY.doggi
  if (/billu|kitten|\bcat\b/.test(key)) return MODEL_BY_KEY.billu
  if (/^bilal$/.test(key)) return MODEL_BY_KEY.bilal
  if (/^shamma$/.test(key)) return MODEL_BY_KEY.shamma
  if (/^yusuf$/.test(key)) return MODEL_BY_KEY.yusuf
  if (/^mariyam$/.test(key)) return MODEL_BY_KEY.mariyam

  const profile = resolveStandInProfile(id)
  if (profile && MODEL_BY_KEY[profile.modelKey]) {
    logStandIn(id, profile.modelLabel)
    return MODEL_BY_KEY[profile.modelKey]
  }
  return null
}

/** Tint + extra scale for stand-in meshes; no-op when not a stand-in. */
export function applyStandInLook(id: string, model: THREE.Object3D): StandInProfile | null {
  const profile = resolveStandInProfile(id)
  if (!profile) return null
  if (profile.scale !== 1) {
    model.scale.multiplyScalar(profile.scale)
  }
  const tint = new THREE.Color(profile.tint)
  model.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
    for (const mat of mats) {
      if (mat && 'color' in mat && mat.color instanceof THREE.Color) {
        mat.color.multiply(tint)
      }
    }
  })
  return profile
}

function logStandIn(id: string, standInLabel: string): void {
  const key = `${characterKey(id)}→${standInLabel}`
  if (standInsLogged.has(key)) return
  standInsLogged.add(key)
  console.info(`[cast] stand-in: "${id}" uses model of ${standInLabel}`)
}

export function getLoggedStandIns(): string[] {
  return [...standInsLogged]
}

/** All authored stand-in assignments (for reports). */
export function listStandInAssignments(): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const [key, p] of Object.entries(STAND_IN_PROFILES)) {
    if (key.includes('_') && STAND_IN_PROFILES[key.replace(/_/g, ' ')]) continue
    const line = `${key} → ${p.modelLabel} (tint ${p.tint}, scale ${p.scale})`
    if (seen.has(line)) continue
    seen.add(line)
    out.push(line)
  }
  return out
}

export function characterHasModel(id: string, explicitUrl?: string | null): boolean {
  return Boolean(resolveCharacterModelUrl(id, explicitUrl))
}

/** Human-readable list for reports. */
export function charactersNeedingModels(): string[] {
  return [...CHARACTERS_NEEDING_MODELS]
}
