/**
 * Clear Shot cameras for story rooms.
 *
 * The idea comes from Unity Cinemachine's ClearShot: keep a set of camera
 * positions that are known to be good, and for every shot pick the one that
 * sees the speaker best. Here the set is measured from the real room once:
 * rays from the middle of the story area find the walls, and camera points
 * are placed a little inside them. A camera point inside furniture or a wall
 * is thrown away.
 *
 * For every shot the camera point with a clear line to the speaker's face,
 * a front view and a good distance wins. Closeups slide along that clear line
 * toward the face, so they stay clear too.
 */
import * as THREE from 'three'

export interface ShotSubject {
  position: THREE.Vector3
  height: number
  /** Facing yaw in radians (atan2(dx, dz)). */
  yaw: number
}

export interface CameraPoint {
  position: THREE.Vector3
}

export interface RoomRig {
  centre: THREE.Vector3
  floorY: number
  points: CameraPoint[]
  /** Distance to the nearest tall thing in each of the measured directions. */
  wallDist: number[]
}

/** Distance along `dir` to the first tall solid, or null when nothing is hit within `far`. */
export type RayProbe = (from: THREE.Vector3, dir: THREE.Vector3, far: number) => number | null
/** True when something solid (or a body) stands between the two points. */
export type SightTest = (from: THREE.Vector3, to: THREE.Vector3) => boolean

const DIRS = 16
const MAX_REACH = 7.5

/** Measure the room around `centre` and place camera points just inside its walls. */
export function buildRoomRig(centre: THREE.Vector3, floorY: number, probe: RayProbe): RoomRig {
  const wallDist: number[] = []
  const points: CameraPoint[] = []
  const eye = new THREE.Vector3(centre.x, floorY + 1.5, centre.z)
  for (let i = 0; i < DIRS; i++) {
    const a = (i / DIRS) * Math.PI * 2
    const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a))
    const hit = probe(eye, dir, MAX_REACH)
    const d = hit ?? MAX_REACH
    wallDist.push(d)
    // Stand the camera 0.55 m in front of the wall (and never closer than 1.4 m to the middle).
    for (const frac of [0.92, 0.7]) {
      const reach = Math.max(1.4, Math.min(d - 0.55, d * frac))
      if (reach < 1.4) continue
      for (const h of [1.35, 1.85]) {
        const p = new THREE.Vector3(centre.x + dir.x * reach, floorY + h, centre.z + dir.z * reach)
        if (insideSolid(p, probe)) continue
        points.push({ position: p })
      }
    }
  }
  return { centre: centre.clone(), floorY, points, wallDist }
}

/** A point is inside something when solids are very close in several directions. */
function insideSolid(p: THREE.Vector3, probe: RayProbe): boolean {
  const dirs = [
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(0, 0, -1),
    new THREE.Vector3(0.7, 0, 0.7),
    new THREE.Vector3(-0.7, 0, -0.7),
  ]
  let close = 0
  for (const d of dirs) {
    const hit = probe(p, d.normalize(), 0.3)
    if (hit !== null) close++
  }
  return close >= 2
}

export type ShotKind = 'wide' | 'closeup' | 'two_shot' | 'over_shoulder' | 'pan'

export interface PickedShot {
  position: THREE.Vector3
  lookAt: THREE.Vector3
  score: number
}

function face(s: ShotSubject): THREE.Vector3 {
  return new THREE.Vector3(s.position.x, s.position.y + s.height * 0.88, s.position.z)
}

function chest(s: ShotSubject): THREE.Vector3 {
  return new THREE.Vector3(s.position.x, s.position.y + s.height * 0.6, s.position.z)
}

/** 1 when the camera is straight in front of the subject, 0 when behind. */
function frontness(cam: THREE.Vector3, s: ShotSubject): number {
  const toCam = new THREE.Vector2(cam.x - s.position.x, cam.z - s.position.z)
  if (toCam.lengthSq() < 1e-4) return 0
  toCam.normalize()
  const fwd = new THREE.Vector2(Math.sin(s.yaw), Math.cos(s.yaw))
  return (toCam.dot(fwd) + 1) / 2
}

const WANT: Record<ShotKind, [number, number]> = {
  closeup: [1.6, 2.4],
  two_shot: [2.4, 3.6],
  over_shoulder: [2.0, 3.0],
  wide: [3.2, 6.0],
  pan: [3.0, 5.0],
}

/**
 * Pick the best camera point for a shot.
 * `a` is the speaker; `b` the partner (two-shot) or null; `group` everyone for wide shots.
 */
export function pickClearShot(
  rig: RoomRig,
  kind: ShotKind,
  a: ShotSubject,
  b: ShotSubject | null,
  group: ShotSubject[],
  blocked: SightTest,
): PickedShot | null {
  const small = a.height < 0.8 && kind !== 'wide'
  // A kitten or a hen: come close and low, like kneeling next to it.
  const [near, far] = small ? [1.0, 1.5] : WANT[kind] ?? WANT.closeup
  const look =
    kind === 'wide' && group.length > 1
      ? groupLook(group)
      : b && (kind === 'two_shot' || kind === 'over_shoulder')
        ? face(a).lerp(face(b), 0.35)
        : face(a)
  // Small subjects (pets): look at the body, not above it.
  if (a.height < 0.8 && kind !== 'wide') look.copy(chest(a))

  let best: PickedShot | null = null
  for (const cp of rig.points) {
    // Slide toward the subject to the wanted distance (stays on the clear sight line).
    const from = cp.position.clone()
    const toLook = new THREE.Vector3().subVectors(look, from)
    const dist0 = toLook.length()
    const want = THREE.MathUtils.clamp(dist0, near, far)
    if (dist0 > want) {
      from.addScaledVector(toLook.normalize(), dist0 - want)
      if (small) from.y = look.y + 0.55
      else if (kind !== 'wide') from.y = THREE.MathUtils.lerp(from.y, look.y, 0.5)
    }
    const fa = face(a)
    if (blocked(from, fa) && blocked(from, chest(a))) continue
    if (blocked(cp.position, fa) && blocked(cp.position, chest(a))) continue
    let score = 0
    // Facing: the speaker's face, not the back of the head.
    score += frontness(from, a) * 4
    if (b) {
      if (blocked(from, face(b)) && blocked(from, chest(b))) {
        if (kind === 'two_shot') continue
        score -= 1
      } else {
        score += frontness(from, b) * 1.5
      }
    }
    if (kind === 'wide') {
      let seen = 0
      for (const g of group) if (!blocked(from, face(g))) seen++
      score += seen * 1.2
      score += from.y - rig.floorY > 1.6 ? 0.6 : 0
    } else {
      score += cp.position.y - rig.floorY < 1.6 ? 0.6 : 0
    }
    if (dist0 < near * 0.8) score -= 2
    if (!best || score > best.score) best = { position: from, lookAt: look.clone(), score }
  }
  return best
}

function groupLook(group: ShotSubject[]): THREE.Vector3 {
  const c = new THREE.Vector3()
  for (const g of group) c.add(face(g))
  c.multiplyScalar(1 / group.length)
  c.y -= 0.25
  return c
}

/** Story camera between scenes: high point that sees the most people. */
export function pickStageShot(
  rig: RoomRig,
  people: ShotSubject[],
  blocked: SightTest,
): PickedShot | null {
  if (!people.length) return null
  const look = groupLook(people)
  let best: PickedShot | null = null
  for (const cp of rig.points) {
    if (cp.position.y - rig.floorY < 1.6) continue
    let seen = 0
    let front = 0
    for (const p of people) {
      if (!blocked(cp.position, face(p))) {
        seen++
        front += frontness(cp.position, p)
      }
    }
    const dist = cp.position.distanceTo(look)
    const score = seen * 3 + front + (dist > 2.5 ? 1 : 0)
    if (!best || score > best.score) best = { position: cp.position.clone(), lookAt: look.clone(), score }
  }
  return best
}
