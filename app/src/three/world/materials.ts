import * as THREE from 'three'

type PaintOpts = {
  roughness?: number
  metalness?: number
  emissive?: string
  emissiveIntensity?: number
  flat?: boolean
  opacity?: number
  side?: THREE.Side
}

const cache = new Map<string, THREE.MeshStandardMaterial>()

/** Shared storybook materials. One instance per colour so the hub stays cheap. */
export function paint(color: string, opts: PaintOpts = {}): THREE.MeshStandardMaterial {
  const key = JSON.stringify({ color, ...opts })
  const hit = cache.get(key)
  if (hit) return hit
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.78,
    metalness: opts.metalness ?? 0.02,
    emissive: opts.emissive ?? '#000000',
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    flatShading: opts.flat ?? false,
    side: opts.side ?? THREE.FrontSide,
  })
  if (opts.opacity != null && opts.opacity < 1) {
    material.transparent = true
    material.opacity = opts.opacity
  }
  cache.set(key, material)
  return material
}

export const plaster = paint('#f6f1e6', { roughness: 0.88 })
export const plasterWarm = paint('#f3d7b8', { roughness: 0.84 })
export const leafDark = paint('#2f9a3a', { roughness: 0.86, flat: true })
export const leafMid = paint('#46b84d', { roughness: 0.84, flat: true })
export const leafLite = paint('#8ed86a', { roughness: 0.82, flat: true })
export const wood = paint('#c47a3a', { roughness: 0.72 })
export const woodDark = paint('#8d4e22', { roughness: 0.7 })
export const waterMat = paint('#3ec4e0', { roughness: 0.18, metalness: 0.12, opacity: 0.82 })
export const glassMat = paint('#c5ecff', { roughness: 0.12, metalness: 0.04, opacity: 0.78 })
export const goldMat = paint('#f0c14a', {
  roughness: 0.28,
  metalness: 0.72,
  emissive: '#e39b12',
  emissiveIntensity: 0.16,
})
export const grass = paint('#5fbe4e', { roughness: 1 })
export const grassLite = paint('#8edc72', { roughness: 0.96 })
export const grassDark = paint('#3c9a44', { roughness: 1 })
export const soil = paint('#8d5a32', { roughness: 1 })
export const stone = paint('#e4d2b5', { roughness: 0.92 })
