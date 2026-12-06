import * as THREE from 'three'
import { fitCharacterHeight } from '../engine/character'
import { characterHeights } from './movementSettings'
import { loadGltf } from '../world/gltfLoader'

/** Known character colours (body). */
export const CHARACTER_COLORS: Record<string, string> = {
  yusuf: '#4FC3F7',
  mariyam: '#F48FB1',
  bilal: '#26A69A',
  mother: '#8D6E63',
  father: '#6D4C41',
  teacher: '#7E57C2',
  friend: '#4DB6AC',
  sister: '#F48FB1',
  brother: '#4FC3F7',
  grandmother: '#A1887F',
  grandfather: '#8D6E63',
  neighbour: '#90A4AE',
  shopkeeper: '#FF8A65',
  ammi: '#8D6E63',
  hamza: '#4FC3F7',
}

/** Optional GLB under /public/models — keyed by character id. */
const CHARACTER_MODELS: Record<string, string> = {
  yusuf: '/models/yusuf.glb',
  mariyam: '/models/mariyam_shape.glb',
  bilal: '/models/bilal.glb',
  aunty_amina: '/models/aunty_amina.glb',
  'aunty amina': '/models/aunty_amina.glb',
}

export function colorForCharacter(id: string): string {
  const key = String(id ?? '').trim().toLowerCase().replace(/\s+/g, '_')
  if (CHARACTER_COLORS[key]) return CHARACTER_COLORS[key]
  if (/mother|mom|ummi/i.test(key)) return CHARACTER_COLORS.mother
  if (/father|dad|abbu/i.test(key)) return CHARACTER_COLORS.father
  if (/teacher|ustadh|ustadha/i.test(key)) return CHARACTER_COLORS.teacher
  if (/bilal/i.test(key)) return CHARACTER_COLORS.bilal
  if (/girl|sister|mariyam/i.test(key)) return CHARACTER_COLORS.mariyam
  if (/boy|brother|yusuf|hamza/i.test(key)) return CHARACTER_COLORS.yusuf
  if (/grand/i.test(key)) return CHARACTER_COLORS.grandmother
  // Stable hash colour from id
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0
  const hue = Math.abs(h) % 360
  return `hsl(${hue} 55% 55%)`
}

/**
 * Soft capsule body + head + eyes in the character's colour.
 * Adult ~1.7 m unless `child`.
 */
export function buildSoftCapsuleCharacter(
  id: string,
  opts?: { child?: boolean; color?: string },
): THREE.Group {
  const color = opts?.color ?? colorForCharacter(id)
  const height = opts?.child ? characterHeights.child : characterHeights.adult
  const authored = 1.75
  const s = height / authored

  const g = new THREE.Group()
  g.name = `npc-${id}`
  g.userData.characterId = id
  g.userData.characterColor = color

  const bodyMat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.5,
    metalness: 0.04,
  })
  const skinMat = new THREE.MeshStandardMaterial({
    color: '#E0A878',
    roughness: 0.55,
  })
  const eyeMat = new THREE.MeshStandardMaterial({ color: '#212121', roughness: 0.4 })

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.55, 6, 12), bodyMat)
  body.position.y = 0.9
  body.castShadow = false
  g.add(body)

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 16), skinMat)
  head.position.y = 1.52
  head.castShadow = false
  g.add(head)

  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), eyeMat)
  eyeL.position.set(-0.07, 1.55, 0.18)
  const eyeR = eyeL.clone()
  eyeR.position.x = 0.07
  g.add(eyeL, eyeR)

  g.scale.setScalar(s)
  return g
}

/** Load a GLB if present; otherwise keep the soft capsule. */
export async function loadCharacterVisual(
  id: string,
  opts?: { child?: boolean },
): Promise<THREE.Group> {
  const key = id.trim().toLowerCase()
  const child =
    opts?.child ?? /bilal|yusuf|mariyam|hamza|hiba|zara|shamma|friend|brother|sister/i.test(key)
  const placeholder = buildSoftCapsuleCharacter(id, { ...opts, child })
  const url = CHARACTER_MODELS[key] ?? CHARACTER_MODELS[key.replace(/\s+/g, '_')]
  if (!url) return placeholder

  try {
    const gltf = await loadGltf(url)
    const model = gltf.scene
    const target = child ? characterHeights.child : characterHeights.adult
    fitCharacterHeight(model, target)
    model.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = false
        obj.receiveShadow = false
        if (obj instanceof THREE.SkinnedMesh) obj.frustumCulled = false
      }
    })
    const g = new THREE.Group()
    g.name = `npc-${id}`
    g.userData.characterId = id
    g.userData.characterColor = colorForCharacter(id)
    g.add(model)
    return g
  } catch (err) {
    console.warn(`[softCharacter] could not load ${url}; using capsule`, err)
    return placeholder
  }
}

/** Small portrait: colour disc + initial (never an orange ball emoji). */
export function portraitHtml(id: string | undefined | null, speaker?: string | null): string {
  if (!id && !speaker) return ''
  const key = (id || speaker || 'n').trim()
  const color = colorForCharacter(key)
  const initial = (speaker || key).trim().charAt(0).toUpperCase() || '?'
  return `<span class="portrait-disc" style="background:${color}">${initial}</span>`
}
