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
    const mid = new THREE.Vector3(
      (a.position.x + b.position.x) * 0.5,
      Math.max(a.position.y, b.position.y) + 1.2,
      (a.position.z + b.position.z) * 0.5,
    )
    const side = new THREE.Vector3(b.position.x - a.position.x, 0, b.position.z - a.position.z)
    if (side.lengthSq() < 0.01) side.set(1, 0, 0)
    side.normalize()
    // Prefer the clearer side (away from room centre / furniture cluster)
    const right = new THREE.Vector3(-side.z, 0, side.x)
    const left = right.clone().multiplyScalar(-1)
    const dist = Math.max(2.2, Math.min(3.4, side.length() * 0.55 + 2.2))
    const candR = mid.clone().addScaledVector(right, dist).add(new THREE.Vector3(0, 0.65, 0))
    const candL = mid.clone().addScaledVector(left, dist).add(new THREE.Vector3(0, 0.65, 0))
    // Room furniture tends to sit toward -Z / walls; pick the camera farther from origin clutter
    const pos = candR.lengthSq() >= candL.lengthSq() ? candR : candL
    return { position: pos, lookAt: mid }
  }

  if (kind === 'closeup') {
    const pos = lookA.clone().add(new THREE.Vector3(Math.sin(0.4) * 1.2, 0.2, Math.cos(0.4) * 1.2))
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
  const pos = lookA.clone().add(new THREE.Vector3(1.4, 0.4, 1.6))
  return { position: pos, lookAt: lookA }
}

export function applyShotPose(
  camera: CameraRig,
  kind: CutsceneCamera,
  a: FrameSubject,
  b: FrameSubject | null,
  panT = 0,
): void {
  const pose = computeShotPose(kind, a, b, panT)
  camera.setWorldPose(pose.position, pose.lookAt)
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
