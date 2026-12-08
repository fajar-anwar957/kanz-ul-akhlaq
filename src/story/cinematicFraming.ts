import * as THREE from 'three'
import type { CameraRig } from '../engine/camera'
import type { CutsceneCamera } from './types'

export interface FrameSubject {
  position: THREE.Vector3
  height?: number
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

const fadeRay = new THREE.Raycaster()
const fadeDir = new THREE.Vector3()
const fadedMats = new Map<
  THREE.Material,
  { opacity: number; transparent: boolean; depthWrite: boolean }
>()
const hitThisFade = new Set<THREE.Material>()

/** Soften meshes between the lens and the focus so the character stays readable. */
export function fadeOccludersBetween(
  camPos: THREE.Vector3,
  focus: THREE.Vector3,
  worldRoot: THREE.Object3D | null | undefined,
  opacity = 0.22,
): void {
  hitThisFade.clear()
  if (!worldRoot) {
    restoreFaded(hitThisFade)
    return
  }
  fadeDir.subVectors(focus, camPos)
  const dist = fadeDir.length()
  if (dist < 0.25) {
    restoreFaded(hitThisFade)
    return
  }
  fadeDir.multiplyScalar(1 / dist)
  fadeRay.set(camPos, fadeDir)
  fadeRay.near = 0.12
  fadeRay.far = Math.max(0.2, dist - 0.3)
  const hits = fadeRay.intersectObject(worldRoot, true)
  for (const h of hits) {
    if (!(h.object instanceof THREE.Mesh)) continue
    // Keep characters solid
    if (/npc|hero|character|story-npc/i.test(h.object.name || '')) continue
    let skipChar = false
    h.object.traverseAncestors((a) => {
      if (/story-npcs|npc-|character/i.test(a.name || '')) skipChar = true
    })
    if (skipChar) continue
    const mats = Array.isArray(h.object.material) ? h.object.material : [h.object.material]
    for (const mat of mats) {
      if (!mat || !('opacity' in mat)) continue
      const m = mat as THREE.Material & {
        opacity: number
        transparent: boolean
        depthWrite: boolean
      }
      if (!fadedMats.has(m)) {
        fadedMats.set(m, {
          opacity: m.opacity,
          transparent: m.transparent,
          depthWrite: m.depthWrite,
        })
      }
      hitThisFade.add(m)
      m.transparent = true
      m.depthWrite = false
      m.opacity = Math.min(m.opacity, opacity)
      m.needsUpdate = true
    }
  }
  restoreFaded(hitThisFade)
}

function restoreFaded(except: Set<THREE.Material>): void {
  for (const [mat, prev] of fadedMats) {
    if (except.has(mat)) continue
    mat.opacity = prev.opacity
    mat.transparent = prev.transparent
    mat.depthWrite = prev.depthWrite
    mat.needsUpdate = true
    fadedMats.delete(mat)
  }
}

export function clearShotOccluderFades(): void {
  restoreFaded(new Set())
}

/** Compute a cinematic world pose for the given shot type. */
export function computeShotPose(
  kind: CutsceneCamera,
  a: FrameSubject,
  b: FrameSubject | null,
  panT = 0,
): { position: THREE.Vector3; lookAt: THREE.Vector3 } {
  const ha = a.height ?? 1.2
  const hb = b?.height ?? ha
  const lookA = a.position.clone()
  lookA.y += ha * 0.55
  const lookB = b
    ? b.position.clone().add(new THREE.Vector3(0, hb * 0.55, 0))
    : lookA.clone()

  if (kind === 'wide') {
    const mid = lookA.clone().lerp(lookB, b ? 0.5 : 0)
    mid.y = Math.max(lookA.y, lookB.y)
    const side = new THREE.Vector3(1, 0, 0)
    if (b) {
      side.set(b.position.x - a.position.x, 0, b.position.z - a.position.z)
      if (side.lengthSq() < 0.01) side.set(1, 0, 0)
      side.normalize()
    }
    const back = new THREE.Vector3(-side.z, 0, side.x)
    const pos = mid
      .clone()
      .add(back.multiplyScalar(4.2))
      .add(new THREE.Vector3(0, 1.8, 0))
      .add(side.multiplyScalar(0.6))
    return { position: pos, lookAt: mid }
  }

  if (kind === 'two_shot' && b) {
    // Bias look toward focus character A so they sit in the centre of frame
    const look = lookA.clone().lerp(lookB, 0.28)
    look.y = Math.max(lookA.y, lookB.y)
    const side = new THREE.Vector3(b.position.x - a.position.x, 0, b.position.z - a.position.z)
    if (side.lengthSq() < 0.01) side.set(1, 0, 0)
    const pairDist = side.length()
    side.normalize()
    const right = new THREE.Vector3(-side.z, 0, side.x)
    const left = right.clone().multiplyScalar(-1)
    const dist = Math.max(2.4, Math.min(3.6, pairDist * 0.5 + 2.4))
    const candR = look.clone().addScaledVector(right, dist).add(new THREE.Vector3(0, 0.55, 0))
    const candL = look.clone().addScaledVector(left, dist).add(new THREE.Vector3(0, 0.55, 0))
    // Prefer the side that keeps A more centred (camera not past B)
    const score = (p: THREE.Vector3) => {
      const toA = lookA.clone().sub(p)
      const toB = lookB.clone().sub(p)
      toA.y = 0
      toB.y = 0
      if (toA.lengthSq() < 0.01) return -1
      toA.normalize()
      toB.normalize()
      // Higher when B is off to the side of the A look vector
      return 1 - Math.abs(toA.dot(toB))
    }
    const pos = score(candR) >= score(candL) ? candR : candL
    return { position: pos, lookAt: look }
  }

  if (kind === 'closeup') {
    // Frontal bust shot — focus character fills the centre
    const ang = 0.18
    const pos = lookA.clone().add(
      new THREE.Vector3(Math.sin(ang) * 1.05, 0.08, Math.cos(ang) * 1.05),
    )
    return { position: pos, lookAt: lookA }
  }

  if (kind === 'over_shoulder' && b) {
    // Camera behind A looking at B
    const dir = new THREE.Vector3().subVectors(b.position, a.position)
    dir.y = 0
    if (dir.lengthSq() < 0.01) dir.set(0, 0, 1)
    dir.normalize()
    const right = new THREE.Vector3(-dir.z, 0, dir.x)
    const pos = a.position
      .clone()
      .add(new THREE.Vector3(0, ha * 0.85, 0))
      .addScaledVector(dir, -0.55)
      .addScaledVector(right, 0.35)
    const look = lookB.clone()
    return { position: pos, lookAt: look }
  }

  if (kind === 'pan') {
    const from = lookA
    const to = lookB
    const look = from.clone().lerp(to, easeInOutCubic(panT))
    const side = new THREE.Vector3(to.x - from.x, 0, to.z - from.z)
    if (side.lengthSq() < 0.01) side.set(1, 0, 0)
    side.normalize()
    const back = new THREE.Vector3(-side.z, 0, side.x)
    const pos = look.clone().add(back.multiplyScalar(3.2)).add(new THREE.Vector3(0, 1.4, 0))
    return { position: pos, lookAt: look }
  }

  // Fallback: close framing on A
  const pos = lookA.clone().add(new THREE.Vector3(1.15, 0.25, 1.25))
  return { position: pos, lookAt: lookA }
}

export function applyShotPose(
  camera: CameraRig,
  kind: CutsceneCamera,
  a: FrameSubject,
  b: FrameSubject | null,
  panT = 0,
  worldRoot?: THREE.Object3D | null,
): void {
  const pose = computeShotPose(kind, a, b, panT)
  camera.setWorldPose(pose.position, pose.lookAt)
  if (worldRoot) {
    fadeOccludersBetween(pose.position, pose.lookAt, worldRoot)
  }
}

/** Smoothly cut between two poses over `duration` seconds (call each frame). */
export function makePoseLerp(
  fromPos: THREE.Vector3,
  fromLook: THREE.Vector3,
  toPos: THREE.Vector3,
  toLook: THREE.Vector3,
  duration: number,
): {
  update: (dt: number, camera: CameraRig) => boolean
} {
  let t = 0
  const dur = Math.max(0.05, duration)
  return {
    update(dt, camera) {
      t += dt
      const u = easeInOutCubic(Math.min(1, t / dur))
      const pos = fromPos.clone().lerp(toPos, u)
      const look = fromLook.clone().lerp(toLook, u)
      camera.setWorldPose(pos, look)
      return t >= dur
    },
  }
}

export { easeInOutCubic }
