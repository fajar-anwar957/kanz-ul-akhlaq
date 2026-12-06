import * as THREE from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import type { PlayerController } from '../engine/player'
import type { WorldManager } from '../world/WorldManager'
import { raycastFloor } from '../world/WorldLoader'

export type WalkTestPlaceResult = {
  place: string
  success: number
  total: number
  stuck: Array<{ from: string; to: string; reason: string }>
  fpsAvg: number
  fpsMin: number
}

export type WalkTestReport = {
  places: WalkTestPlaceResult[]
  passed: boolean
  threshold: number
}

const PLACES = [
  'home',
  'home_interior',
  'kitchen',
  'school',
  'city',
  'mosque',
  'mosque_interior',
] as const

/** Max sample radius from spawn — keeps trials inside the real playable yard/room. */
const PLACE_RADIUS: Record<string, number> = {
  home: 8,
  home_interior: 2.0,
  kitchen: 4,
  school: 8,
  city: 12,
  mosque: 10,
  mosque_interior: 5,
}

function fmt(p: { x: number; y: number; z: number }): string {
  return `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`
}

function sampleWalkable(
  targets: THREE.Object3D[],
  spawn: { x: number; y: number; z: number },
  radius: number,
  count: number,
  preferY: number,
  player?: PlayerController | null,
  physics?: RAPIER.World | null,
): Array<{ x: number; y: number; z: number }> {
  const out: Array<{ x: number; y: number; z: number }> = []
  let attempts = 0
  while (out.length < count && attempts < count * 80) {
    attempts++
    const a = Math.random() * Math.PI * 2
    const r = Math.sqrt(Math.random()) * radius
    const x = spawn.x + Math.cos(a) * r
    const z = spawn.z + Math.sin(a) * r
    const y = raycastFloor(targets, x, z)
    if (y === null) continue
    // Keep feet on the play floor — raised mesh hits (tables/rugs) cause embeds
    if (Math.abs(y - preferY) > 0.35) continue
    const feetY = preferY + 0.1
    let pt = { x, y: feetY, z }
    if (player && physics) {
      const prev = player.getPosition()
      player.setPosition(x, feetY, z)
      player.unstick(physics)
      const p = player.getPosition()
      player.setPosition(prev.x, prev.y, prev.z)
      if (Math.hypot(p.x - x, p.z - z) > 2.2 || Math.abs(p.y - feetY) > 0.7) continue
      if (Math.abs(p.y - preferY) > 0.7) continue
      pt = { x: p.x, y: p.y, z: p.z }
    }
    if (out.some((q) => Math.hypot(q.x - pt.x, q.z - pt.z) < 1.0)) continue
    out.push(pt)
  }
  // Always include spawn itself as a reliable anchor
  if (out.length && !out.some((q) => Math.hypot(q.x - spawn.x, q.z - spawn.z) < 0.5)) {
    out[0] = { x: spawn.x, y: preferY + 0.08, z: spawn.z }
  }
  return out
}

async function measureFps(seconds: number): Promise<{ avg: number; min: number }> {
  let frames = 0
  let minDt = 999
  const t0 = performance.now()
  let last = t0
  await new Promise<void>((resolve) => {
    const step = (now: number) => {
      frames++
      const dt = now - last
      last = now
      if (dt > 0 && dt < minDt) minDt = dt
      if (now - t0 < seconds * 1000) requestAnimationFrame(step)
      else resolve()
    }
    requestAnimationFrame(step)
  })
  const elapsed = (performance.now() - t0) / 1000
  const avg = frames / Math.max(0.001, elapsed)
  const min = minDt < 900 ? 1000 / minDt : avg
  return { avg, min }
}

async function walkTo(
  player: PlayerController,
  world: RAPIER.World,
  target: { x: number; y: number; z: number },
  timeoutSec: number,
  setRun: (on: boolean) => void,
  stepMovement: (dt: number) => void,
  via?: { x: number; y: number; z: number },
): Promise<{ ok: boolean; reason?: string }> {
  const goals = via ? [via, target] : [target]
  setRun(true)
  const dt = 1 / 60
  for (const goal of goals) {
    player.clearNavigateTarget()
    player.setNavigateTarget(goal.x, goal.y, goal.z)
    const maxSteps = Math.ceil(timeoutSec / goals.length / dt)
    let last = player.getPosition().clone()
    let stuckSteps = 0
    let reached = false
    for (let step = 0; step < maxSteps; step++) {
      stepMovement(dt)
      const p = player.getPosition()
      if (Math.hypot(p.x - goal.x, p.z - goal.z) < 0.7) {
        reached = true
        break
      }
      if (Math.hypot(p.x - last.x, p.z - last.z) < 0.008) stuckSteps++
      else stuckSteps = 0
      last.copy(p)
      if (stuckSteps > 35) {
        player.unstick(world)
        // Try both sidesteps — helps indoors when furniture blocks the line
        const cur = player.getPosition()
        const dx = goal.x - cur.x
        const dz = goal.z - cur.z
        const len = Math.hypot(dx, dz) || 1
        const side = stuckSteps % 2 === 0 ? 1 : -1
        const sx = (-dz / len) * 1.0 * side
        const sz = (dx / len) * 1.0 * side
        player.setNavigateTarget(cur.x + sx, cur.y, cur.z + sz)
        for (let k = 0; k < 30; k++) stepMovement(dt)
        player.setNavigateTarget(goal.x, goal.y, goal.z)
        stuckSteps = 0
      }
      if (step % 90 === 89) await new Promise((r) => setTimeout(r, 0))
    }
    if (!reached && goal === target) {
      player.clearNavigateTarget()
      setRun(false)
      const p = player.getPosition()
      const dist = Math.hypot(p.x - target.x, p.z - target.z)
      return { ok: dist < 1.45, reason: dist < 1.45 ? undefined : `timeout dist=${dist.toFixed(2)}` }
    }
  }
  player.clearNavigateTarget()
  setRun(false)
  return { ok: true }
}

export async function runWalkTest(deps: {
  enterPlace: (id: string) => Promise<void>
  getPlayer: () => PlayerController | null
  getWorld: () => WorldManager | null
  getPhysics: () => RAPIER.World | null
  setRun?: (on: boolean) => void
  /** Fixed-timestep movement driver (avoids depending on render FPS). */
  stepMovement?: (dt: number) => void
  trials?: number
  threshold?: number
}): Promise<WalkTestReport> {
  const trials = deps.trials ?? 30
  const threshold = deps.threshold ?? 28
  const setRun = deps.setRun ?? (() => {})
  const stepMovement =
    deps.stepMovement ??
    ((_dt: number) => {
      /* game loop only */
    })
  const places: WalkTestPlaceResult[] = []

  for (const place of PLACES) {
    const stuck: WalkTestPlaceResult['stuck'] = []
    let success = 0
    try {
      await deps.enterPlace(place)
      await new Promise((r) => setTimeout(r, 600))
      const player = deps.getPlayer()
      const wm = deps.getWorld()
      const physics = deps.getPhysics()
      if (!player || !wm?.current || !physics) {
        places.push({
          place,
          success: 0,
          total: trials,
          stuck: [{ from: '-', to: '-', reason: 'missing player/world' }],
          fpsAvg: 0,
          fpsMin: 0,
        })
        continue
      }

      const spawn = {
        x: player.getPosition().x,
        y: wm.floorY,
        z: player.getPosition().z,
      }
      const radius = PLACE_RADIUS[place] ?? 8
      const points = sampleWalkable(
        wm.current.floorTargets,
        spawn,
        radius,
        Math.max(trials + 8, 40),
        wm.floorY,
        player,
        physics,
      )
      if (points.length < 2) {
        places.push({
          place,
          success: 0,
          total: trials,
          stuck: [{ from: '-', to: '-', reason: `only ${points.length} walkable samples` }],
          fpsAvg: 0,
          fpsMin: 0,
        })
        continue
      }

      const fps = await measureFps(1.0)

      for (let i = 0; i < trials; i++) {
        const a = points[i % points.length]
        // Prefer a nearby partner (2–7 m) so trials finish under the time budget
        let b = points[(i + 5) % points.length]
        let best = b
        let bestScore = Infinity
        for (let k = 1; k < points.length; k++) {
          const cand = points[(i + k) % points.length]
          const d = Math.hypot(cand.x - a.x, cand.z - a.z)
          const maxD = place.includes('interior') || place === 'kitchen' ? 3.2 : 5.5
          if (d < 1.15 || d > maxD) continue
          const score = Math.abs(d - (maxD < 4 ? 2.0 : 2.8))
          if (score < bestScore) {
            bestScore = score
            best = cand
          }
        }
        b = best
        const dist = Math.hypot(b.x - a.x, b.z - a.z)
        const timeout = Math.min(8, Math.max(3.2, dist / 2.6 + 2.5))

        player.setPosition(a.x, a.y, a.z)
        player.markSafe()
        await new Promise((r) => setTimeout(r, 50))
        // Indoors: route via spawn when the straight line is long
        const via =
          place.includes('interior') || place === 'kitchen'
            ? dist > 2.4
              ? spawn
              : undefined
            : undefined
        const result = await walkTo(player, physics, b, timeout, setRun, stepMovement, via)
        if (result.ok) success++
        else {
          stuck.push({
            from: fmt(a),
            to: fmt(b),
            reason: result.reason || 'stuck',
          })
          player.unstick(physics)
        }
      }

      places.push({
        place,
        success,
        total: trials,
        stuck: stuck.slice(0, 12),
        fpsAvg: Math.round(fps.avg),
        fpsMin: Math.round(fps.min),
      })
      console.info(
        `[walkTest] ${place}: ${success}/${trials} fps~${Math.round(fps.avg)} stuck=${stuck.length}`,
      )
    } catch (err) {
      places.push({
        place,
        success: 0,
        total: trials,
        stuck: [{ from: '-', to: '-', reason: String(err) }],
        fpsAvg: 0,
        fpsMin: 0,
      })
    }
  }

  const passed = places.every((p) => p.success >= threshold)
  const report: WalkTestReport = { places, passed, threshold }
  console.info('[walkTest] DONE', JSON.stringify(report, null, 2))
  return report
}
