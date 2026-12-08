import * as THREE from 'three'
import type { CameraRig } from '../engine/camera'
import type { CutsceneCamera } from './types'

export interface FrameSubject {
  position: THREE.Vector3
  height?: number
  /** Facing yaw in radians (atan2(dx, dz), matching the characters). */
  yaw?: number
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
    // Floors stay solid. Characters stay solid. Walls in front fade.
    if (h.face && h.face.normal.y > 0.65) continue
    if (/ground|floor|terrain|road/i.test(h.object.name || '')) continue
    if (h.object instanceof THREE.SkinnedMesh) continue
    if (isStoryCharacter(h.object)) continue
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

function isStoryCharacter(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj
  while (cur) {
    if (cur.userData?.characterId) return true
    if (/story-npcs|^npc-|hero|character/i.test(cur.name || '')) return true
    cur = cur.parent
  }
  return false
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

function faceDir(yaw: number | undefined): THREE.Vector3 {
  const y = yaw ?? 0
  return new THREE.Vector3(Math.sin(y), 0, Math.cos(y))
}

function pairSide(a: FrameSubject, b: FrameSubject): THREE.Vector3 {
  const side = new THREE.Vector3(b.position.x - a.position.x, 0, b.position.z - a.position.z)
  if (side.lengthSq() < 0.0001) side.copy(faceDir(a.yaw))
  if (side.lengthSq() < 0.0001) side.set(1, 0, 0)
  return side.normalize()
}

/** Bust framing. The focus character's face sits in the centre. */
function closeupPose(a: FrameSubject): { position: THREE.Vector3; lookAt: THREE.Vector3 } {
  const ha = a.height ?? 1.25
  const face = faceDir(a.yaw)
  const right = new THREE.Vector3(-face.z, 0, face.x)
  const look = a.position.clone()
  look.y += ha * 0.78
  const pos = a.position
    .clone()
    .addScaledVector(face, 1.32)
    .addScaledVector(right, 0.16)
  pos.y = a.position.y + ha * 0.74
  return { position: pos, lookAt: look }
}

/** Compute a cinematic world pose for the given shot type. */
export function computeShotPose(
  kind: CutsceneCamera,
  a: FrameSubject,
  b: FrameSubject | null,
  panT = 0,
): { position: THREE.Vector3; lookAt: THREE.Vector3 } {
  const ha = a.height ?? 1.25
  const hb = b?.height ?? ha
  const lookFace = a.position.clone()
  lookFace.y += ha * 0.72

  if (kind === 'closeup' || ((kind === 'two_shot' || kind === 'over_shoulder') && !b)) {
    return closeupPose(a)
  }

  if (kind === 'wide') {
    // Whole body of the focus, centred. A partner stays in frame beside them.
    const look = a.position.clone()
    look.y = a.position.y + ha * 0.48
    if (b) {
      const side = pairSide(a, b)
      const back = new THREE.Vector3(-side.z, 0, side.x)
      const pair = Math.hypot(b.position.x - a.position.x, b.position.z - a.position.z)
      const dist = Math.max(4.2, pair * 1.15 + 2.6)
      const pos = look.clone().addScaledVector(back, dist)
      pos.y = a.position.y + Math.max(ha, hb) * 0.42 + 0.35
      return { position: pos, lookAt: look }
    }
    const face = faceDir(a.yaw)
    const dist = Math.max(4.1, ha * 3.05)
    const pos = a.position.clone().addScaledVector(face, dist)
    pos.y = a.position.y + ha * 0.42
    return { position: pos, lookAt: look }
  }

  if (kind === 'two_shot' && b) {
    // Focus stays dead centre; the partner is beside them, both heads in frame.
    const side = pairSide(a, b)
    const back = new THREE.Vector3(-side.z, 0, side.x)
    const pair = Math.hypot(b.position.x - a.position.x, b.position.z - a.position.z)
    const dist = Math.max(3.05, pair * 1.5)
    const look = lookFace.clone()
    const pos = look.clone().addScaledVector(back, dist)
    pos.y = a.position.y + ha * 0.62
    return { position: pos, lookAt: look }
  }

  if (kind === 'over_shoulder' && b) {
    // Shoulder is B. Focus A is centred, seen past B's shoulder.
    const dir = new THREE.Vector3(a.position.x - b.position.x, 0, a.position.z - b.position.z)
    if (dir.lengthSq() < 0.0001) dir.copy(faceDir(a.yaw))
    if (dir.lengthSq() < 0.0001) dir.set(0, 0, 1)
    dir.normalize()
    const right = new THREE.Vector3(-dir.z, 0, dir.x)
    let back = 0.62
    const gap = Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z)
    if (gap + back < 2.15) back += 2.15 - (gap + back)
    const pos = b.position.clone().addScaledVector(dir, -back).addScaledVector(right, 0.36)
    pos.y = b.position.y + hb * 0.8
    return { position: pos, lookAt: lookFace }
  }

  if (kind === 'pan') {
    // Camera stays put. Only the look target eases from A to B.
    const from = a.position.clone()
    from.y += ha * 0.58
    const to = b ? b.position.clone() : from.clone()
    if (b) to.y = b.position.y + hb * 0.58
    const u = easeInOutCubic(THREE.MathUtils.clamp(panT, 0, 1))
    const look = from.clone().lerp(to, u)
    const side = pairSide(a, b ?? a)
    const back = new THREE.Vector3(-side.z, 0, side.x)
    const span = Math.hypot(to.x - from.x, to.z - from.z)
    const dist = Math.max(4.0, span * 0.85 + 2.8)
    const mid = from.clone().lerp(to, 0.5)
    const pos = mid.clone().addScaledVector(back, dist)
    pos.y = Math.max(from.y, to.y) + 0.15
    return { position: pos, lookAt: look }
  }

  return closeupPose(a)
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
