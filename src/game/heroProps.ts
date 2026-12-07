/**
 * Visual + simple physics helpers for hero interactions (ball, pushables, highlights).
 * Also loads small story GLBs from public/props/props.json (real size in metres).
 * Owned with heroActions / actionFeedback.
 */
import * as THREE from 'three'
import { sound } from '../audio/sound'
import { loadGltf } from '../world/gltfLoader'

export interface PropCatalogEntry {
  id: string
  name: string
  file: string
  size_m?: [number, number, number]
  found_in?: string
  actions?: string[]
}

let propsCatalog: PropCatalogEntry[] | null = null
const glbCache = new Map<string, THREE.Object3D>()

export async function loadPropsCatalog(): Promise<PropCatalogEntry[]> {
  if (propsCatalog) return propsCatalog
  try {
    const res = await fetch('/props/props.json')
    if (!res.ok) throw new Error(`props.json ${res.status}`)
    const data = (await res.json()) as { props?: PropCatalogEntry[] }
    propsCatalog = Array.isArray(data.props) ? data.props : []
  } catch (err) {
    console.warn('[heroProps] props catalog failed', err)
    propsCatalog = []
  }
  return propsCatalog
}

export function getPropCatalogEntry(propId: string): PropCatalogEntry | undefined {
  const key = propId.trim().toLowerCase()
  return propsCatalog?.find((p) => p.id.toLowerCase() === key)
}

/** Load a prop GLB at authored metre size — do not scale up. */
export async function loadPropModel(propId: string): Promise<THREE.Object3D | null> {
  await loadPropsCatalog()
  const entry = getPropCatalogEntry(propId)
  if (!entry) {
    console.warn(`[heroProps] unknown prop "${propId}"`)
    return null
  }
  const url = entry.file.startsWith('/') ? entry.file : `/${entry.file}`
  const cached = glbCache.get(url)
  if (cached) return cached.clone(true)
  try {
    const gltf = await loadGltf(url)
    const root = gltf.scene || gltf.scenes?.[0]
    if (!root) return null
    root.name = `prop-${entry.id}`
    root.traverse((o) => {
      o.castShadow = true
      o.receiveShadow = true
    })
    // Origin at bottom centre — keep Y at 0 relative to placement.
    const box = new THREE.Box3().setFromObject(root)
    if (Number.isFinite(box.min.y)) {
      root.position.y -= box.min.y
    }
    glbCache.set(url, root.clone(true))
    return root
  } catch (err) {
    console.warn(`[heroProps] failed to load ${url}`, err)
    return null
  }
}

/** Place prop so its bottom sits on groundY at (x,z). Never upscale. */
export function placePropOnGround(
  mesh: THREE.Object3D,
  x: number,
  z: number,
  groundY = 0,
): void {
  mesh.position.set(x, groundY, z)
}

export interface PropBall {
  mesh: THREE.Mesh
  vel: THREE.Vector3
  radius: number
}

export interface PushableProp {
  id: string
  mesh: THREE.Object3D
  vel: THREE.Vector3
  mass: number
}

export function createBallMesh(color = 0xe53935): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 16, 12),
    new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.05 }),
  )
  mesh.name = 'hero-prop-ball'
  mesh.castShadow = true
  return mesh
}

export function createCrateMesh(): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.35, 0.35, 0.35),
    new THREE.MeshStandardMaterial({ color: 0xbcaaa4, roughness: 0.85 }),
  )
  mesh.name = 'hero-prop-crate'
  mesh.castShadow = true
  return mesh
}

export function kickBall(ball: PropBall, from: THREE.Vector3, strength = 4.2): void {
  const dir = new THREE.Vector3().subVectors(ball.mesh.position, from)
  dir.y = 0
  if (dir.lengthSq() < 1e-4) dir.set(0, 0, 1)
  dir.normalize()
  ball.vel.copy(dir.multiplyScalar(strength))
  ball.vel.y = 1.1
  sound.play('pop', 0.4)
  sound.playTone(180, 0.08, 0.12, 'square', 90)
}

export function pushProp(prop: PushableProp, from: THREE.Vector3, strength = 2.4): void {
  const dir = new THREE.Vector3().subVectors(prop.mesh.position, from)
  dir.y = 0
  if (dir.lengthSq() < 1e-4) dir.set(1, 0, 0)
  dir.normalize()
  prop.vel.copy(dir.multiplyScalar(strength / Math.max(0.4, prop.mass)))
  sound.play('pop', 0.3)
  sound.playTone(140, 0.1, 0.1, 'triangle', 70)
}

export function stepBall(ball: PropBall, dt: number, groundY = 0): void {
  ball.vel.y -= 9.8 * dt
  ball.mesh.position.addScaledVector(ball.vel, dt)
  const r = ball.radius
  if (ball.mesh.position.y < groundY + r) {
    ball.mesh.position.y = groundY + r
    if (ball.vel.y < 0) ball.vel.y *= -0.35
    ball.vel.x *= 0.92
    ball.vel.z *= 0.92
  }
  const spin = Math.hypot(ball.vel.x, ball.vel.z)
  if (spin > 0.05) {
    ball.mesh.rotation.x += ball.vel.z * dt * 4
    ball.mesh.rotation.z -= ball.vel.x * dt * 4
  }
  if (spin < 0.04 && Math.abs(ball.vel.y) < 0.05) {
    ball.vel.set(0, 0, 0)
  }
}

export function stepPushable(prop: PushableProp, dt: number, groundY = 0): void {
  prop.vel.multiplyScalar(Math.max(0, 1 - 3.5 * dt))
  prop.mesh.position.x += prop.vel.x * dt
  prop.mesh.position.z += prop.vel.z * dt
  prop.mesh.position.y = groundY + 0.175
  if (prop.vel.lengthSq() < 0.002) prop.vel.set(0, 0, 0)
}

/** Procedural lean-in for inspect / search (no clip required). */
export function leanCharacter(root: THREE.Object3D, amount: number): void {
  root.rotation.x = THREE.MathUtils.lerp(root.rotation.x, amount, 0.35)
}

export function createHighlightRing(color = 0xfff176): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.RingGeometry(0.35, 0.48, 28),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  )
  mesh.rotation.x = -Math.PI / 2
  mesh.name = 'hero-highlight-ring'
  return mesh
}

export function disposeObject3D(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.geometry?.dispose?.()
      const m = child.material
      if (Array.isArray(m)) m.forEach((x) => x.dispose())
      else m?.dispose?.()
    }
  })
}
