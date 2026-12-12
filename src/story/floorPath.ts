import RAPIER from '@dimforge/rapier3d-compat'
import {
  capsuleCenterOffset,
  capsuleHalfHeight,
  movementSettings,
} from '../game/movementSettings'
import type { WorldColliderSet } from '../world/colliders'

export interface FloorRoom {
  cx: number
  cz: number
  hx: number
  hz: number
}

export interface FloorPoint {
  x: number
  y: number
  z: number
}

export interface FloorQuery {
  blocked(x: number, z: number): boolean
  /** Grid A* on walkable floor. Empty when no route stays clear of walls and furniture. */
  findPath(from: { x: number; z: number }, to: { x: number; z: number }): FloorPoint[]
  /** Free floor inside the room, near `prefer`, clear of `avoid`. */
  freeStand(
    prefer: { x: number; z: number },
    room: FloorRoom,
    avoid: Array<{ x: number; z: number }>,
    maxRadius: number,
  ): FloorPoint
}

const CELL = 0.45

function insideRoom(x: number, z: number, room: FloorRoom, margin: number): boolean {
  return Math.abs(x - room.cx) <= room.hx - margin && Math.abs(z - room.cz) <= room.hz - margin
}

/**
 * Walkable-floor queries for story movement.
 * Doorways stay open. Walls, desks and other fixed solids are blocked.
 */
export function createFloorQuery(
  physics: RAPIER.World,
  colliders: WorldColliderSet | null,
  floorY: number,
): FloorQuery {
  const fullShape = new RAPIER.Capsule(capsuleHalfHeight(), movementSettings.capsuleRadius * 0.9)
  // Between classroom desks the aisles are narrow: a slimmer body still finds a way.
  const slimShape = new RAPIER.Capsule(capsuleHalfHeight(), movementSettings.capsuleRadius * 0.5)
  let shape = fullShape
  const centerOff = capsuleCenterOffset()
  const names = colliders?.colliderNames
  const kinds = colliders?.colliderKinds

  function blocked(x: number, z: number): boolean {
    let hit = false
    physics.intersectionsWithShape(
      { x, y: floorY + centerOff, z },
      { x: 0, y: 0, z: 0, w: 1 },
      shape,
      (col) => {
        const body = col.parent()
        if (body && body.bodyType() !== RAPIER.RigidBodyType.Fixed) return true
        const handle = col.handle
        if (kinds?.get(handle) === 'floor') return true
        const name = names?.get(handle) || ''
        if (/floor|ground|terrain|rug|carpet|mat\b/i.test(name)) return true
        // Door leaves and openings are part of the walk, not a wall.
        if (/door|archway|portal|gateway/i.test(name) && !/wall|ceiling/i.test(name)) return true
        const sh = col.shape as { halfExtents?: { y: number } } | null
        const heY = sh?.halfExtents?.y
        if (heY != null && heY <= 0.2) {
          const top = col.translation().y + heY
          if (top <= floorY + 0.2) return true
        }
        hit = true
        return false
      },
    )
    return hit
  }

  function segmentClear(
    ax: number,
    az: number,
    bx: number,
    bz: number,
  ): boolean {
    const dist = Math.hypot(bx - ax, bz - az)
    const steps = Math.max(1, Math.ceil(dist / 0.35))
    for (let i = 1; i < steps; i++) {
      const t = i / steps
      if (blocked(ax + (bx - ax) * t, az + (bz - az) * t)) return false
    }
    return true
  }

  function findPath(from: { x: number; z: number }, to: { x: number; z: number }): FloorPoint[] {
    shape = fullShape
    let path = findPathWith(from, to)
    if (!path.length) {
      shape = slimShape
      path = findPathWith(from, to)
      shape = fullShape
    }
    return path
  }

  function findPathWith(from: { x: number; z: number }, to: { x: number; z: number }): FloorPoint[] {
    const bounds = colliders?.bounds
    let minX = Math.min(from.x, to.x) - 3.2
    let maxX = Math.max(from.x, to.x) + 3.2
    let minZ = Math.min(from.z, to.z) - 3.2
    let maxZ = Math.max(from.z, to.z) + 3.2
    if (bounds) {
      minX = Math.max(minX, bounds.minX + 0.35)
      maxX = Math.min(maxX, bounds.maxX - 0.35)
      minZ = Math.max(minZ, bounds.minZ + 0.35)
      maxZ = Math.min(maxZ, bounds.maxZ - 0.35)
    }
    minX = Math.min(minX, from.x, to.x)
    maxX = Math.max(maxX, from.x, to.x)
    minZ = Math.min(minZ, from.z, to.z)
    maxZ = Math.max(maxZ, from.z, to.z)

    if (!blocked(from.x, from.z) && !blocked(to.x, to.z) && segmentClear(from.x, from.z, to.x, to.z)) {
      return [{ x: to.x, y: floorY, z: to.z }]
    }

    const x0 = minX
    const z0 = minZ
    const nx = Math.max(2, Math.ceil((maxX - minX) / CELL) + 1)
    const nz = Math.max(2, Math.ceil((maxZ - minZ) / CELL) + 1)
    if (nx * nz > 9000) return []

    const toCell = (x: number, z: number) => ({
      ix: Math.round((x - x0) / CELL),
      iz: Math.round((z - z0) / CELL),
    })
    const toWorld = (ix: number, iz: number) => ({
      x: x0 + ix * CELL,
      z: z0 + iz * CELL,
    })

    const grid = new Uint8Array(nx * nz)
    const at = (ix: number, iz: number) => {
      if (ix < 0 || iz < 0 || ix >= nx || iz >= nz) return 1
      const k = iz * nx + ix
      const v = grid[k]
      if (v) return v
      const w = toWorld(ix, iz)
      const block = blocked(w.x, w.z) ? 1 : 2
      grid[k] = block
      return block
    }

    const nearestFree = (ix: number, iz: number): { ix: number; iz: number } | null => {
      if (at(ix, iz) === 2) return { ix, iz }
      for (let r = 1; r <= 8; r++) {
        for (let dz = -r; dz <= r; dz++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue
            const cx = ix + dx
            const cz = iz + dz
            if (at(cx, cz) === 2) return { ix: cx, iz: cz }
          }
        }
      }
      return null
    }

    const startWant = toCell(from.x, from.z)
    const goalWant = toCell(to.x, to.z)
    const start = nearestFree(
      Math.max(0, Math.min(nx - 1, startWant.ix)),
      Math.max(0, Math.min(nz - 1, startWant.iz)),
    )
    const goal = nearestFree(
      Math.max(0, Math.min(nx - 1, goalWant.ix)),
      Math.max(0, Math.min(nz - 1, goalWant.iz)),
    )
    if (!start || !goal) return []
    if (start.ix === goal.ix && start.iz === goal.iz) {
      return [{ x: to.x, y: floorY, z: to.z }]
    }

    const key = (ix: number, iz: number) => iz * nx + ix
    const gScore = new Map<number, number>()
    const parent = new Map<number, number>()
    const sk = key(start.ix, start.iz)
    const gk = key(goal.ix, goal.iz)
    gScore.set(sk, 0)

    const h = (ix: number, iz: number) => {
      const dx = Math.abs(ix - goal.ix)
      const dz = Math.abs(iz - goal.iz)
      return Math.max(dx, dz) + 0.414 * Math.min(dx, dz)
    }

    const open: number[] = [sk]
    const openF: number[] = [h(start.ix, start.iz)]
    const closed = new Uint8Array(nx * nz)
    const neigh = [
      [1, 0, 1],
      [-1, 0, 1],
      [0, 1, 1],
      [0, -1, 1],
      [1, 1, 1.414],
      [1, -1, 1.414],
      [-1, 1, 1.414],
      [-1, -1, 1.414],
    ]

    let guard = 0
    while (open.length && guard++ < 8000) {
      let bestI = 0
      for (let i = 1; i < openF.length; i++) {
        if (openF[i] < openF[bestI]) bestI = i
      }
      const current = open[bestI]
      open.splice(bestI, 1)
      openF.splice(bestI, 1)
      if (current === gk) break
      if (closed[current]) continue
      closed[current] = 1
      const cix = current % nx
      const ciz = (current - cix) / nx
      const baseG = gScore.get(current) ?? 0
      for (const [dx, dz, cost] of neigh) {
        const nix = cix + dx
        const niz = ciz + dz
        if (nix < 0 || niz < 0 || nix >= nx || niz >= nz) continue
        if (at(nix, niz) !== 2) continue
        if (dx !== 0 && dz !== 0 && (at(cix + dx, ciz) !== 2 || at(cix, ciz + dz) !== 2)) continue
        const nk = key(nix, niz)
        if (closed[nk]) continue
        const g = baseG + cost
        if (g >= (gScore.get(nk) ?? Infinity)) continue
        gScore.set(nk, g)
        parent.set(nk, current)
        open.push(nk)
        openF.push(g + h(nix, niz))
      }
    }

    if (!parent.has(gk) && sk !== gk) return []

    const cells: Array<{ x: number; z: number }> = []
    let cursor = gk
    cells.push(toWorld(goal.ix, goal.iz))
    let hops = 0
    while (cursor !== sk && hops++ < nx * nz) {
      const prev = parent.get(cursor)
      if (prev == null) break
      cursor = prev
      const ix = cursor % nx
      const iz = (cursor - ix) / nx
      cells.push(toWorld(ix, iz))
    }
    cells.reverse()
    if (!blocked(to.x, to.z)) cells.push({ x: to.x, z: to.z })

    const smooth: Array<{ x: number; z: number }> = []
    let anchor = 0
    smooth.push(cells[0])
    for (let i = 1; i < cells.length; i++) {
      const last = i === cells.length - 1
      if (last || !segmentClear(cells[anchor].x, cells[anchor].z, cells[i + 1]?.x ?? cells[i].x, cells[i + 1]?.z ?? cells[i].z)) {
        if (cells[i] !== smooth[smooth.length - 1]) smooth.push(cells[i])
        anchor = i
      }
    }
    const end = cells[cells.length - 1]
    if (smooth[smooth.length - 1] !== end) smooth.push(end)

    return smooth.map((p) => ({ x: p.x, y: floorY, z: p.z }))
  }

  function freeStand(
    prefer: { x: number; z: number },
    room: FloorRoom,
    avoid: Array<{ x: number; z: number }>,
    maxRadius: number,
  ): FloorPoint {
    const tooClose = (x: number, z: number) =>
      avoid.some((p) => Math.hypot(p.x - x, p.z - z) < 0.75)

    const radii: number[] = []
    for (let r = 0; r <= maxRadius + 0.001; r += 0.45) radii.push(r)

    for (const radius of radii) {
      const steps = radius < 0.2 ? 1 : Math.max(8, Math.round(radius * 10))
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2
        const x = prefer.x + Math.cos(a) * radius
        const z = prefer.z + Math.sin(a) * radius
        if (!insideRoom(x, z, room, 0.4)) continue
        if (tooClose(x, z)) continue
        if (!blocked(x, z)) return { x, y: floorY, z }
      }
    }

    let best: FloorPoint | null = null
    let bestD = Infinity
    const step = 0.5
    for (let x = room.cx - room.hx + 0.45; x <= room.cx + room.hx - 0.45; x += step) {
      for (let z = room.cz - room.hz + 0.45; z <= room.cz + room.hz - 0.45; z += step) {
        if (Math.hypot(x - prefer.x, z - prefer.z) > maxRadius + step) continue
        if (tooClose(x, z) || blocked(x, z)) continue
        const d = Math.hypot(x - prefer.x, z - prefer.z)
        if (d < bestD) {
          bestD = d
          best = { x, y: floorY, z }
        }
      }
    }
    if (best) return best

    const cx = Math.max(room.cx - room.hx + 0.45, Math.min(room.cx + room.hx - 0.45, prefer.x))
    const cz = Math.max(room.cz - room.hz + 0.45, Math.min(room.cz + room.hz - 0.45, prefer.z))
    return { x: cx, y: floorY, z: cz }
  }

  return { blocked, findPath, freeStand }
}
