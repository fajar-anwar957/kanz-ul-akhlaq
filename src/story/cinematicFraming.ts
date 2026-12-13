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
// A camera lets sprites (markers, labels) be hit-tested without crashing.
fadeRay.camera = new THREE.PerspectiveCamera()
// Sprites (name labels, icons) crash a raycast that has no camera, so give it one.
const fadeRayCam = new THREE.PerspectiveCamera()
fadeRay.camera = fadeRayCam
const fadeDir = new THREE.Vector3()
const spanSize = new THREE.Vector3()
const spanScale = new THREE.Vector3()

interface MeshFade {
  mesh: THREE.Mesh
  orig: THREE.Material | THREE.Material[]
  clones: Array<THREE.Material & { opacity: number; transparent: boolean; depthWrite: boolean }>
}

const fadedMeshes = new Map<THREE.Mesh, MeshFade>()

function meshSpan(mesh: THREE.Mesh): number {
  const geo = mesh.geometry
  if (!geo.boundingBox) geo.computeBoundingBox()
  const box = geo.boundingBox
  if (!box) return 0
  box.getSize(spanSize)
  mesh.getWorldScale(spanScale)
  return Math.max(
    spanSize.x * Math.abs(spanScale.x),
    spanSize.y * Math.abs(spanScale.y),
    spanSize.z * Math.abs(spanScale.z),
  )
}

function fadeJustThisMesh(mesh: THREE.Mesh, opacity: number): void {
  let rec = fadedMeshes.get(mesh)
  if (!rec) {
    const orig = mesh.material
    const list = (Array.isArray(orig) ? orig : [orig]).filter(
      (m): m is THREE.Material & { opacity: number; transparent: boolean; depthWrite: boolean } =>
        !!m && 'opacity' in m,
    )
    if (!list.length) return
    const clones = list.map(
      (m) => m.clone() as THREE.Material & { opacity: number; transparent: boolean; depthWrite: boolean },
    )
    rec = { mesh, orig, clones }
    fadedMeshes.set(mesh, rec)
    mesh.material = Array.isArray(orig) ? clones : clones[0]
  }
  for (const mat of rec.clones) {
    mat.transparent = true
    mat.depthWrite = false
    mat.opacity = opacity
    mat.needsUpdate = true
  }
}

function restoreMeshFades(keep: THREE.Mesh | null): void {
  for (const [mesh, rec] of fadedMeshes) {
    if (mesh === keep) continue
    mesh.material = rec.orig
    for (const clone of rec.clones) clone.dispose()
    fadedMeshes.delete(mesh)
  }
}

/**
 * Fade only the first small object sitting on the ray from the lens to the
 * speaker's face. Shared room materials are cloned so the rest of the set
 * stays solid. Walls, floors, and people are never faded.
 */
export function fadeOccludersBetween(
  camPos: THREE.Vector3,
  focus: THREE.Vector3,
  worldRoot: THREE.Object3D | null | undefined,
  opacity = 0.28,
): void {
  if (!worldRoot) {
    restoreMeshFades(null)
    return
  }
  fadeDir.subVectors(focus, camPos)
  const dist = fadeDir.length()
  if (dist < 0.25) {
    restoreMeshFades(null)
    return
  }
  fadeDir.multiplyScalar(1 / dist)
  fadeRay.set(camPos, fadeDir)
  fadeRayCam.position.copy(camPos)
  fadeRayCam.lookAt(focus)
  fadeRayCam.updateMatrixWorld(true)
  fadeRay.near = 0.12
  fadeRay.far = Math.max(0.2, dist - 0.25)
  const hits = fadeRay.intersectObject(worldRoot, true)
  let chosen: THREE.Mesh | null = null
  for (const h of hits) {
    if (!(h.object instanceof THREE.Mesh)) continue
    if (h.face && h.face.normal.y > 0.65) continue
    if (/ground|floor|terrain|road|wall|ceiling|room|building/i.test(h.object.name || '')) continue
    if (h.object instanceof THREE.SkinnedMesh) continue
    if (isStoryCharacter(h.object)) continue
    if (meshSpan(h.object) > 2.4) continue
    chosen = h.object
    break
  }
  if (chosen) fadeJustThisMesh(chosen, opacity)
  restoreMeshFades(chosen)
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

export function clearShotOccluderFades(): void {
  restoreMeshFades(null)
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

/** The speaker's face, used as the look target. */
function facePoint(a: FrameSubject): THREE.Vector3 {
  const look = a.position.clone()
  look.y += (a.height ?? 1.25) * 0.9
  return look
}

/**
 * Eye level, 2–4 m in front of the speaker, face in the centre.
 * `side` shifts the lens a little so a partner can share the frame.
 */
function eyePose(
  speaker: FrameSubject,
  dist: number,
  side = 0,
): { position: THREE.Vector3; lookAt: THREE.Vector3 } {
  const face = faceDir(speaker.yaw)
  const right = new THREE.Vector3(-face.z, 0, face.x)
  const look = facePoint(speaker)
  const d = THREE.MathUtils.clamp(dist, 2, 4)
  const pos = speaker.position.clone().addScaledVector(face, d).addScaledVector(right, side)
  pos.y = look.y
  return { position: pos, lookAt: look }
}

export interface ShotOptions {
  /** True when the lens at `pos` sees `look` with no wall in between and stays inside the room. */
  clear?: (pos: THREE.Vector3, look: THREE.Vector3) => boolean
  /** Everyone in the shot, for wide shots. */
  group?: FrameSubject[]
}

/** Small subjects (a kitten, a hen) are filmed from a grown-up's eye height, looking down. */
function isSmall(a: FrameSubject): boolean {
  return (a.height ?? 1.25) < 0.8
}

/** Turn a pose around its look point until the lens has a clear view. */
function clearPose(
  base: { position: THREE.Vector3; lookAt: THREE.Vector3 },
  clear: ShotOptions['clear'],
): { position: THREE.Vector3; lookAt: THREE.Vector3 } {
  if (!clear || clear(base.position, base.lookAt)) return base
  const look = base.lookAt
  const off = new THREE.Vector3().subVectors(base.position, look)
  const flat = Math.hypot(off.x, off.z) || 2.5
  const yaw0 = Math.atan2(off.x, off.z)
  const angles = [35, -35, 70, -70, 110, -110, 150, -150, 180]
  const dists = [flat, flat * 0.75, Math.max(1.4, flat * 0.55)]
  for (const d of dists) {
    for (const deg of [0, ...angles]) {
      const yaw = yaw0 + THREE.MathUtils.degToRad(deg)
      const pos = new THREE.Vector3(look.x + Math.sin(yaw) * d, base.position.y, look.z + Math.cos(yaw) * d)
      if (clear(pos, look)) return { position: pos, lookAt: look.clone() }
    }
  }
  return base
}

/** Compute a cinematic world pose for the given shot type. */
export function computeShotPose(
  kind: CutsceneCamera,
  a: FrameSubject,
  b: FrameSubject | null,
  panT = 0,
  opts: ShotOptions = {},
): { position: THREE.Vector3; lookAt: THREE.Vector3 } {
  return clearPose(rawShotPose(kind, a, b, panT, opts), opts.clear)
}

function rawShotPose(
  kind: CutsceneCamera,
  a: FrameSubject,
  b: FrameSubject | null,
  panT: number,
  opts: ShotOptions,
): { position: THREE.Vector3; lookAt: THREE.Vector3 } {
  if (kind === 'pan') {
    const from = facePoint(a)
    const to = b ? facePoint(b) : from.clone()
    const u = easeInOutCubic(THREE.MathUtils.clamp(panT, 0, 1))
    const look = from.clone().lerp(to, u)
    const side = pairSide(a, b ?? a)
    const back = new THREE.Vector3(-side.z, 0, side.x)
    const span = Math.hypot(to.x - from.x, to.z - from.z)
    const dist = THREE.MathUtils.clamp(2.4 + span * 0.35, 2, 4)
    const mid = new THREE.Vector3(look.x, a.position.y, look.z)
    const pos = mid.clone().addScaledVector(back, dist)
    pos.y = Math.max(look.y, a.position.y + 1.1)
    return { position: pos, lookAt: look }
  }

  if (kind === 'wide' && opts.group && opts.group.length > 1) {
    // Everyone in frame: aim at the middle of the group, step back by its spread.
    const c = new THREE.Vector3()
    for (const g of opts.group) c.add(g.position)
    c.multiplyScalar(1 / opts.group.length)
    let spread = 0
    for (const g of opts.group) spread = Math.max(spread, Math.hypot(g.position.x - c.x, g.position.z - c.z))
    const look = new THREE.Vector3(c.x, a.position.y + 0.95, c.z)
    const face = faceDir(a.yaw)
    const d = THREE.MathUtils.clamp(2.6 + spread * 1.3, 3, 6)
    const pos = look.clone().addScaledVector(face, d)
    pos.y = a.position.y + 1.6
    return { position: pos, lookAt: look }
  }

  if (isSmall(a)) {
    const face = faceDir(a.yaw)
    const look = a.position.clone()
    look.y += (a.height ?? 0.3) * 0.6
    const d = kind === 'wide' ? 2.6 : 1.7
    const pos = a.position.clone().addScaledVector(face, d)
    pos.y = a.position.y + 1.2
    return { position: pos, lookAt: look }
  }

  if ((kind === 'two_shot' || kind === 'over_shoulder') && b) {
    const pair = Math.hypot(b.position.x - a.position.x, b.position.z - a.position.z)
    const dist = THREE.MathUtils.clamp(kind === 'over_shoulder' ? 2.4 : 2.3 + pair * 0.4, 2, 4)
    return eyePose(a, dist, 0.4)
  }

  if (kind === 'wide') {
    return eyePose(a, b ? 3.6 : 3.2, b ? 0.35 : 0)
  }

  return eyePose(a, 2.2, 0.12)
}

export function applyShotPose(
  camera: CameraRig,
  kind: CutsceneCamera,
  a: FrameSubject,
  b: FrameSubject | null,
  panT = 0,
  worldRoot?: THREE.Object3D | null,
  opts: ShotOptions = {},
): void {
  const pose = computeShotPose(kind, a, b, panT, opts)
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

export interface StoryRoomBox {
  cx: number
  cz: number
  hx: number
  hz: number
}

/**
 * High corner inside the story room, looking at the zone centre.
 * The first candidate whose sight-lines are clear of walls wins.
 * Every candidate stays inside the room.
 */
export function pickStoryCamera(
  room: StoryRoomBox,
  floorY: number,
  lookAt: THREE.Vector3,
  sights: THREE.Vector3[],
  wallBetween: (from: THREE.Vector3, to: THREE.Vector3) => boolean,
): { position: THREE.Vector3; lookAt: THREE.Vector3 } {
  const inset = Math.min(0.9, Math.max(0.45, Math.min(room.hx, room.hz) * 0.18))
  const hx = Math.max(0.35, room.hx - inset)
  const hz = Math.max(0.35, room.hz - inset)
  const corners: Array<[number, number]> = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]
  const heights = [2.2, 2.5, 2.8]
  const pulls = [0, 0.18, 0.34]

  const spot = (fx: number, fz: number, height: number, pull: number): THREE.Vector3 | null => {
    const x = THREE.MathUtils.lerp(room.cx + fx * hx, room.cx, pull)
    const z = THREE.MathUtils.lerp(room.cz + fz * hz, room.cz, pull)
    if (Math.abs(x - room.cx) > room.hx - 0.3) return null
    if (Math.abs(z - room.cz) > room.hz - 0.3) return null
    const y = floorY + height
    if (y < floorY + 2.2 || y > floorY + 2.8) return null
    return new THREE.Vector3(x, y, z)
  }

  const open = (from: THREE.Vector3): boolean => {
    for (const target of sights) {
      if (wallBetween(from, target) || wallBetween(target, from)) return false
    }
    return true
  }

  let best: THREE.Vector3 | null = null
  let bestBlocks = Infinity

  for (const pull of pulls) {
    for (const height of heights) {
      for (const [fx, fz] of corners) {
        const pos = spot(fx, fz, height, pull)
        if (!pos) continue
        if (open(pos)) return { position: pos, lookAt: lookAt.clone() }
        let blocks = 0
        for (const target of sights) {
          if (wallBetween(pos, target) || wallBetween(target, pos)) blocks++
        }
        if (blocks < bestBlocks) {
          bestBlocks = blocks
          best = pos
        }
      }
    }
  }

  if (!best) {
    best = new THREE.Vector3(room.cx, floorY + 2.5, room.cz)
    const limitX = Math.max(0.3, room.hx - 0.4)
    const limitZ = Math.max(0.3, room.hz - 0.4)
    best.x = THREE.MathUtils.clamp(best.x, room.cx - limitX, room.cx + limitX)
    best.z = THREE.MathUtils.clamp(best.z, room.cz - limitZ, room.cz + limitZ)
  }
  return { position: best, lookAt: lookAt.clone() }
}
