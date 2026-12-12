import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import {
  capsuleCenterOffset,
  capsuleHalfHeight,
  movementSettings,
} from '../game/movementSettings'
import { findSpawnOnFloor } from './WorldLoader'

export const MIN_STAND_SEPARATION = 0.8
export const DOOR_ENTRY_DEPTH = 1.5

export type StandPoint = { x: number; y: number; z: number }
export type OccupiedStand = { x: number; z: number }

export interface FreeStandOpts {
  physics: RAPIER.World
  prefer: StandPoint
  /** Optional mesh raycast targets for floor Y. */
  floorTargets?: THREE.Object3D[]
  /** Direction to search / face (XZ). */
  toward?: { x: number; z: number }
  /** Already placed Yusuf / NPCs / props — keep ≥ 0.8 m clear. */
  occupied?: OccupiedStand[]
  minSeparation?: number
  bounds?: { minX: number; maxX: number; minZ: number; maxZ: number } | null
  /** Known floor Y when raycast is weak. */
  floorY?: number
}

/**
 * Shared free-floor stand for Yusuf, NPCs and props.
 * Stays on walkable floor, clear of furniture colliders, ≥ 0.8 m from others.
 */
export function findFreeStand(opts: FreeStandOpts): StandPoint {
  const minSep = opts.minSeparation ?? MIN_STAND_SEPARATION
  const occupied = opts.occupied ?? []
  let prefer = { ...opts.prefer }

  if (opts.floorTargets?.length) {
    prefer = findSpawnOnFloor(opts.floorTargets, prefer, opts.toward)
  } else if (typeof opts.floorY === 'number' && Number.isFinite(opts.floorY)) {
    prefer.y = opts.floorY
  }

  prefer.y += 0.08

  const cleared = clearFurniture(opts.physics, prefer, opts.bounds)
  return keepApart(cleared, occupied, minSep, opts.physics, opts.bounds, opts.floorY ?? cleared.y)
}

/**
 * Stand 1.5 m inside a doorway, facing away from the door (into the place).
 */
export function standInsideDoor(
  doorCenter: StandPoint,
  facingAway: { x: number; z: number },
  opts: Omit<FreeStandOpts, 'prefer' | 'toward'>,
): StandPoint & { yaw: number } {
  const len = Math.hypot(facingAway.x, facingAway.z) || 1
  const fx = facingAway.x / len
  const fz = facingAway.z / len
  const prefer = {
    x: doorCenter.x + fx * DOOR_ENTRY_DEPTH,
    y: doorCenter.y,
    z: doorCenter.z + fz * DOOR_ENTRY_DEPTH,
  }
  const stand = findFreeStand({
    ...opts,
    prefer,
    toward: { x: prefer.x + fx, z: prefer.z + fz },
  })
  return { ...stand, yaw: Math.atan2(fx, fz) }
}

function tooClose(a: StandPoint, b: OccupiedStand, minSep: number): boolean {
  return Math.hypot(a.x - b.x, a.z - b.z) < minSep
}

function keepApart(
  stand: StandPoint,
  occupied: OccupiedStand[],
  minSep: number,
  physics: RAPIER.World,
  bounds?: FreeStandOpts['bounds'],
  floorY?: number,
): StandPoint {
  if (!occupied.some((o) => tooClose(stand, o, minSep))) return stand

  for (let r = minSep; r <= 6; r += 0.25) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
      const cand = {
        x: stand.x + Math.cos(a) * r,
        y: floorY ?? stand.y,
        z: stand.z + Math.sin(a) * r,
      }
      if (bounds) {
        if (cand.x < bounds.minX + 0.5 || cand.x > bounds.maxX - 0.5) continue
        if (cand.z < bounds.minZ + 0.5 || cand.z > bounds.maxZ - 0.5) continue
      }
      if (occupied.some((o) => tooClose(cand, o, minSep))) continue
      const cleared = clearFurniture(physics, cand, bounds)
      if (!occupied.some((o) => tooClose(cleared, o, minSep))) return cleared
    }
  }
  return stand
}

/** Lift / spiral until the capsule is not inside furniture or walls. */
export function clearFurniture(
  physics: RAPIER.World,
  stand: StandPoint,
  bounds?: FreeStandOpts['bounds'],
): StandPoint {
  const halfH = capsuleHalfHeight()
  const radius = movementSettings.capsuleRadius
  const shape = new RAPIER.Capsule(halfH, radius)
  const centerOff = capsuleCenterOffset()

  const blocked = (x: number, y: number, z: number): boolean => {
    let hit = false
    physics.intersectionsWithShape(
      { x, y: y + centerOff, z },
      { x: 0, y: 0, z: 0, w: 1 },
      shape,
      (collider) => {
        const body = collider.parent()
        if (
          body &&
          (body.bodyType() === RAPIER.RigidBodyType.KinematicPositionBased ||
            body.bodyType() === RAPIER.RigidBodyType.KinematicVelocityBased ||
            body.bodyType() === RAPIER.RigidBodyType.Dynamic)
        ) {
          return true
        }
        const t = collider.translation()
        const sh = collider.shape as { halfExtents?: { x: number; y: number; z: number } } | null
        const he = sh?.halfExtents
        if (he && he.y <= 0.35) {
          const top = t.y + he.y
          const bottom = t.y - he.y
          if (top <= y + 0.15) return true
          if (bottom >= y + 1.45) return true
        }
        hit = true
        return false
      },
    )
    return hit
  }

  if (!blocked(stand.x, stand.y, stand.z)) return stand

  for (let lift = 0.1; lift <= 2.5; lift += 0.1) {
    const y = stand.y + lift
    if (!blocked(stand.x, y, stand.z)) return { x: stand.x, y, z: stand.z }
  }

  for (let r = 0.4; r <= 6; r += 0.4) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) {
      const x = stand.x + Math.cos(a) * r
      const z = stand.z + Math.sin(a) * r
      if (bounds) {
        if (x < bounds.minX + 0.5 || x > bounds.maxX - 0.5) continue
        if (z < bounds.minZ + 0.5 || z > bounds.maxZ - 0.5) continue
      }
      for (const lift of [0.15, 0.4, 0.8, 1.2]) {
        const y = stand.y + lift
        if (!blocked(x, y, z)) return { x, y, z }
      }
    }
  }

  return { x: stand.x, y: stand.y + 1.2, z: stand.z }
}
