import * as THREE from 'three'
import { fitCharacterHeight } from '../engine/character'
import { characterHeights } from './movementSettings'
import { loadGltf } from '../world/gltfLoader'
import { characterHasModel, resolveCharacterModelUrl } from './characterModels'

/** Known character colours (portraits / UI only — never for 3D dummies). */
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
  shamma: '#F48FB1',
  ali: '#26A69A',
}

export function colorForCharacter(id: string): string {
  const key = String(id ?? '').trim().toLowerCase().replace(/\s+/g, '_')
  if (CHARACTER_COLORS[key]) return CHARACTER_COLORS[key]
  if (/mother|mom|ummi|ammi/i.test(key)) return CHARACTER_COLORS.mother
  if (/father|dad|abbu/i.test(key)) return CHARACTER_COLORS.father
  if (/teacher|ustadh|ustadha|amina|aslam/i.test(key)) return CHARACTER_COLORS.teacher
  if (/bilal|ali/i.test(key)) return CHARACTER_COLORS.bilal
  if (/girl|sister|mariyam|shamma/i.test(key)) return CHARACTER_COLORS.mariyam
  if (/boy|brother|yusuf|hamza/i.test(key)) return CHARACTER_COLORS.yusuf
  if (/dadi|grand.?mother/i.test(key)) return CHARACTER_COLORS.grandmother
  if (/dada|grand.?father/i.test(key)) return CHARACTER_COLORS.grandfather
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0
  const hue = Math.abs(h) % 360
  return `hsl(${hue} 55% 55%)`
}

/**
 * @deprecated Capsule dummies are banned in the 3D scene.
 * Kept only so old call sites compile; always throws.
 */
export function buildSoftCapsuleCharacter(
  id: string,
  _opts?: { child?: boolean; color?: string },
): THREE.Group {
  throw new Error(
    `[softCharacter] Capsule dummy banned for "${id}". Use a real GLB or skip spawn.`,
  )
}

/**
 * Load a real character GLB. Returns null if the character has no model —
 * never builds a capsule placeholder.
 */
export async function loadCharacterVisual(
  id: string,
  opts?: { child?: boolean; modelUrl?: string },
): Promise<THREE.Group | null> {
  const key = id.trim().toLowerCase()
  const child =
    opts?.child ?? /bilal|yusuf|mariyam|hamza|hiba|zara|shamma|ali|friend|brother|sister/i.test(key)
  const url = resolveCharacterModelUrl(id, opts?.modelUrl)
  if (!url) {
    console.warn(`[softCharacter] no GLB for "${id}" — not spawning`)
    return null
  }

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
    g.userData.modelUrl = url
    g.add(model)
    return g
  } catch (err) {
    console.warn(`[softCharacter] could not load ${url} for "${id}" — not spawning`, err)
    return null
  }
}

export { characterHasModel, resolveCharacterModelUrl }

/** Small portrait: colour disc + initial (UI only). */
export function portraitHtml(id: string | undefined | null, speaker?: string | null): string {
  if (!id && !speaker) return ''
  const key = (id || speaker || 'n').trim()
  const color = colorForCharacter(key)
  const initial = (speaker || key).trim().charAt(0).toUpperCase() || '?'
  return `<span class="portrait-disc" style="background:${color}">${initial}</span>`
}
