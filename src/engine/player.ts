import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import type { Character } from './character'
import type { InputState } from './input'
import {
  capsuleCenterOffset,
  capsuleHalfHeight,
  movementSettings,
} from '../game/movementSettings'
import { gameSettings } from '../game/gameSettings'

export interface PlayerUpdateOpts {
  /** Camera yaw for camera-relative movement (radians). */
  moveYaw: number
  /** Called when the safety net teleports the player (quick fade). */
  onFell?: () => void
}

export interface PlayerController {
  character: Character
  body: RAPIER.RigidBody
  collider: RAPIER.Collider
  /**
   * Fixed-step physics tick (call at 60 Hz). Does not write the visible mesh —
   * call `syncVisual(alpha)` after the accumulator loop.
   */
  fixedUpdate(
    dt: number,
    input: InputState,
    world: RAPIER.World,
    opts: PlayerUpdateOpts,
  ): boolean
  /** Interpolate the visible hero between the previous and current physics pose. */
  syncVisual(alpha: number, renderDt?: number): void
  /** Legacy combined update (fixed step + snap visual). Prefer fixedUpdate + syncVisual. */
  update(dt: number, input: InputState, world: RAPIER.World, opts: PlayerUpdateOpts): boolean
  setPosition(x: number, y: number, z: number): void
  /** Sync capsule facing + visible root (spawn / teleport). */
  setFacing(yaw: number): void
  setGroundY(y: number): void
  getGroundY(): number
  getPosition(): THREE.Vector3
  /** Walk toward a ground point (click-to-walk). */
  setNavigateTarget(x: number, y: number, z: number): void
  clearNavigateTarget(): void
  /** Mark current feet position as a safe standing spot. */
  markSafe(): void
  /** Last desired / corrected movement (debug). */
  getMoveDebug(): {
    desired: { x: number; y: number; z: number }
    corrected: { x: number; y: number; z: number }
    grounded: boolean
    speed: number
  }
  /** Push to nearest free space (walk-test / stuck recovery). */
  unstick(world: RAPIER.World): boolean
  /** Small jump when grounded; returns true if jump started. */
  tryJump(): boolean
  isGrounded(): boolean
  /** When true, horizontal input is ignored (sitting, cutscene). */
  setMovementLocked(locked: boolean): void
  /** Story walks move Yusuf by script: play the walk cycle at this speed (0 = stop). */
  setScriptedWalk(speed: number): void
  isMovementLocked(): boolean
  dispose(world: RAPIER.World): void
}

/**
 * Rapier KinematicCharacterController owns position.
 * Movement is camera-relative; character faces move direction smoothly.
 */
export function createPlayer(
  character: Character,
  physicsWorld: RAPIER.World,
  spawn: { x: number; y: number; z: number },
): PlayerController {
  const {
    walkSpeed,
    runSpeed,
    turnSpeed,
    capsuleRadius,
    maxStepHeight,
    maxSlopeDeg,
    gravity,
    snapToGround,
    controllerOffset,
  } = movementSettings

  const halfH = capsuleHalfHeight()
  const centerOff = capsuleCenterOffset()
  let groundY = spawn.y
  let floorLevel = spawn.y
  let lastSafe = { x: spawn.x, y: spawn.y, z: spawn.z }
  let groundedFrames = 0

  const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased()
    .setTranslation(spawn.x, spawn.y + centerOff, spawn.z)
    .lockRotations()
  const body = physicsWorld.createRigidBody(bodyDesc)

  const colliderDesc = RAPIER.ColliderDesc.capsule(halfH, capsuleRadius)
    .setFriction(0)
    .setRestitution(0)
  const collider = physicsWorld.createCollider(colliderDesc, body)

  const controller = physicsWorld.createCharacterController(controllerOffset)
  controller.setSlideEnabled(true)
  controller.setApplyImpulsesToDynamicBodies(false)
  // autostep: height, min width, include dynamic bodies = false
  controller.enableAutostep(maxStepHeight, 0.25, false)
  controller.enableSnapToGround(snapToGround)
  controller.setMaxSlopeClimbAngle((maxSlopeDeg * Math.PI) / 180)
  controller.setMinSlopeSlideAngle((maxSlopeDeg * Math.PI) / 180)

  const tmp = new THREE.Vector3()
  const vel = { x: 0, z: 0 }
  let verticalVel = 0
  let facingYaw = character.root.rotation.y
  let recovering = false
  let stuckTime = 0
  let lastPosXZ = { x: spawn.x, z: spawn.z }
  let lastDesired = { x: 0, y: 0, z: 0 }
  let lastCorrected = { x: 0, y: 0, z: 0 }
  let lastGrounded = false
  let lastSpeed = 0
  let navigate: { x: number; y: number; z: number } | null = null
  let wantRunVisual = false
  let baseWalkVisual = walkSpeed
  let baseRunVisual = runSpeed
  let movementLocked = false
  let scriptedWalk = 0
  const jumpVelocity = 3.6

  // Interpolation buffers (feet position)
  let prevFeet = { x: spawn.x, y: spawn.y, z: spawn.z }
  let currFeet = { x: spawn.x, y: spawn.y, z: spawn.z }
  let prevYaw = facingYaw
  let currYaw = facingYaw

  function setNavigateTarget(x: number, y: number, z: number): void {
    navigate = { x, y, z }
  }

  function clearNavigateTarget(): void {
    navigate = null
  }

  function capsuleBlocked(world: RAPIER.World, x: number, y: number, z: number): boolean {
    const shape = new RAPIER.Capsule(halfH, capsuleRadius * 0.92)
    let hit = false
    world.intersectionsWithShape(
      { x, y: y + centerOff, z },
      { x: 0, y: 0, z: 0, w: 1 },
      shape,
      (col) => {
        const parent = col.parent()
        if (
          parent &&
          (parent.bodyType() === RAPIER.RigidBodyType.KinematicPositionBased ||
            parent.bodyType() === RAPIER.RigidBodyType.KinematicVelocityBased ||
            parent.bodyType() === RAPIER.RigidBodyType.Dynamic)
        ) {
          return true
        }
        hit = true
        return false
      },
    )
    return hit
  }

  function findFreeNear(
    world: RAPIER.World,
    origin: { x: number; y: number; z: number },
  ): { x: number; y: number; z: number } | null {
    if (!capsuleBlocked(world, origin.x, origin.y, origin.z)) return origin
    for (let r = 0.4; r <= 5; r += 0.4) {
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
        const x = origin.x + Math.cos(a) * r
        const z = origin.z + Math.sin(a) * r
        for (const lift of [0, 0.15, 0.35, 0.6]) {
          const y = origin.y + lift
          if (!capsuleBlocked(world, x, y, z)) return { x, y, z }
        }
      }
    }
    return null
  }

  function unstick(world: RAPIER.World): boolean {
    const p = getPosition()
    const free = findFreeNear(world, { x: p.x, y: p.y, z: p.z })
    if (!free) return false
    setPosition(free.x, free.y, free.z)
    markSafe()
    clearNavigateTarget()
    stuckTime = 0
    return true
  }

  function fixedUpdate(
    dt: number,
    input: InputState,
    world: RAPIER.World,
    opts: PlayerUpdateOpts,
  ): boolean {
    prevFeet = { ...currFeet }
    prevYaw = currYaw

    let dx = 0
    let dz = 0
    if (!movementLocked) {
      if (typeof input.axisX === 'number' && typeof input.axisZ === 'number') {
        dx = input.axisX
        dz = input.axisZ
      } else {
        if (input.forward) dz -= 1
        if (input.back) dz += 1
        if (input.left) dx -= 1
        if (input.right) dx += 1
      }
    }

    const stickLen = Math.hypot(dx, dz)
    if (!movementLocked && stickLen > 0.08) clearNavigateTarget()

    if (navigate && stickLen <= 0.08) {
      const pos = body.translation()
      const tx = navigate.x - pos.x
      const tz = navigate.z - pos.z
      const dist = Math.hypot(tx, tz)
      if (dist < 0.35) {
        clearNavigateTarget()
      } else {
        const yaw = opts.moveYaw
        const cos = Math.cos(yaw)
        const sin = Math.sin(yaw)
        const worldXn = tx / dist
        const worldZn = tz / dist
        dx = worldXn * cos - worldZn * sin
        dz = worldXn * sin + worldZn * cos
      }
    }

    const len = Math.hypot(dx, dz)
    const movingInput = len > 0.08
    if (movingInput) {
      dx /= len
      dz /= len
    } else {
      dx = 0
      dz = 0
    }

    const yaw = opts.moveYaw
    const sin = Math.sin(yaw)
    const cos = Math.cos(yaw)
    const worldX = dx * cos + dz * sin
    const worldZ = -dx * sin + dz * cos

    const settings = gameSettings.get()
    const wantRun = !!(input.run && movingInput)
    const baseWalk = walkSpeed * settings.walkSpeedMult
    const baseRun = runSpeed * settings.runSpeedMult
    wantRunVisual = wantRun
    baseWalkVisual = baseWalk
    baseRunVisual = baseRun
    const targetSpeed = movingInput
      ? (wantRun ? baseRun : baseWalk) * Math.min(1, len)
      : 0
    const targetX = worldX * targetSpeed
    const targetZ = worldZ * targetSpeed

    const smooth = 1 - Math.exp((-1 / Math.max(movementSettings.accelTime, 0.01)) * dt)
    vel.x += (targetX - vel.x) * smooth
    vel.z += (targetZ - vel.z) * smooth

    const speedNow = Math.hypot(vel.x, vel.z)
    if (speedNow > 0.05) {
      const desiredYaw = Math.atan2(vel.x, vel.z)
      let deltaYaw = desiredYaw - facingYaw
      while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2
      while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2
      const turnT = 1 - Math.exp((-1 / Math.max(turnSpeed, 0.01)) * dt)
      facingYaw += deltaYaw * turnT
    }

    verticalVel -= gravity * dt

    const desired = {
      x: vel.x * dt,
      y: verticalVel * dt,
      z: vel.z * dt,
    }

    // Desired movement → Rapier character controller → corrected slide
    controller.computeColliderMovement(collider, desired)
    let corrected = controller.computedMovement()
    let grounded = controller.computedGrounded()

    const pos0 = body.translation()
    const movedXZ = Math.hypot(pos0.x - lastPosXZ.x, pos0.z - lastPosXZ.z)
    const wantHoriz = Math.hypot(desired.x, desired.z)
    if (movingInput && wantHoriz > 0.001 && movedXZ < 0.008) {
      stuckTime += dt
    } else {
      stuckTime = 0
      lastPosXZ = { x: pos0.x, z: pos0.z }
    }

    // Held input but no progress for 2s → nudge free (mosque / furniture traps)
    if (stuckTime >= 2) {
      const feet = { x: pos0.x, y: pos0.y - centerOff, z: pos0.z }
      const free = findFreeNear(world, feet)
      if (free) {
        body.setTranslation({ x: free.x, y: free.y + centerOff, z: free.z }, true)
        lastSafe = { ...free }
        floorLevel = free.y
        vel.x = 0
        vel.z = 0
        verticalVel = 0
        stuckTime = 0
        lastPosXZ = { x: free.x, z: free.z }
        controller.computeColliderMovement(collider, {
          x: desired.x,
          y: -0.2,
          z: desired.z,
        })
        corrected = controller.computedMovement()
        grounded = controller.computedGrounded()
      } else {
        stuckTime = 0.5
      }
    }

    lastDesired = { ...desired }
    lastCorrected = { x: corrected.x, y: corrected.y, z: corrected.z }
    lastGrounded = grounded
    lastSpeed = speedNow

    if (grounded) {
      verticalVel = 0
      groundedFrames++
    } else {
      groundedFrames = 0
    }

    const pos = body.translation()
    let nextX = pos.x + corrected.x
    let nextY = pos.y + corrected.y
    let nextZ = pos.z + corrected.z
    const feetY = nextY - centerOff

    if (grounded && groundedFrames > 4 && speedNow < baseRun * 1.2 && !recovering) {
      lastSafe = { x: nextX, y: feetY, z: nextZ }
      floorLevel = Math.max(floorLevel, feetY)
    }

    if (!recovering && feetY < floorLevel - 3) {
      recovering = true
      nextX = lastSafe.x
      nextY = lastSafe.y + centerOff
      nextZ = lastSafe.z
      verticalVel = 0
      vel.x = 0
      vel.z = 0
      opts.onFell?.()
      window.setTimeout(() => {
        recovering = false
      }, 400)
    }

    // Apply corrected movement only — never teleport from raw input
    body.setNextKinematicTranslation({ x: nextX, y: nextY, z: nextZ })

    const finalFeet = nextY - centerOff
    groundY = finalFeet
    currFeet = { x: nextX, y: finalFeet, z: nextZ }
    currYaw = facingYaw

    return speedNow > 0.08
  }

  function syncVisual(alpha: number, renderDt = 1 / 60): void {
    const a = Math.min(1, Math.max(0, alpha))
    const x = prevFeet.x + (currFeet.x - prevFeet.x) * a
    const y = prevFeet.y + (currFeet.y - prevFeet.y) * a
    const z = prevFeet.z + (currFeet.z - prevFeet.z) * a
    let dy = currYaw - prevYaw
    while (dy > Math.PI) dy -= Math.PI * 2
    while (dy < -Math.PI) dy += Math.PI * 2
    const yaw = prevYaw + dy * a
    character.setPosition(x, y, z)
    character.root.rotation.y = yaw
    const locoSpeed = scriptedWalk > 0 ? scriptedWalk : movementLocked ? 0 : lastSpeed
    character.update(renderDt, locoSpeed, wantRunVisual && !movementLocked, baseWalkVisual, baseRunVisual)
  }

  function update(
    dt: number,
    input: InputState,
    world: RAPIER.World,
    opts: PlayerUpdateOpts,
  ): boolean {
    const moving = fixedUpdate(dt, input, world, opts)
    // Snap visual (walk-test / legacy)
    prevFeet = { ...currFeet }
    prevYaw = currYaw
    syncVisual(1)
    return moving
  }

  function setGroundY(y: number): void {
    groundY = y
    floorLevel = y
  }

  function getGroundY(): number {
    return groundY
  }

  function setPosition(x: number, y: number, z: number): void {
    groundY = y
    floorLevel = y
    lastSafe = { x, y, z }
    lastPosXZ = { x, z }
    stuckTime = 0
    body.setNextKinematicTranslation({ x, y: y + centerOff, z })
    body.setTranslation({ x, y: y + centerOff, z }, true)
    verticalVel = 0
    vel.x = 0
    vel.z = 0
    recovering = false
    groundedFrames = 0
    prevFeet = { x, y, z }
    currFeet = { x, y, z }
    prevYaw = facingYaw
    currYaw = facingYaw
    character.setPosition(x, y, z)
  }

  /** Keep root + internal yaw in sync (spawn / teleport). */
  function setFacing(yaw: number): void {
    facingYaw = yaw
    prevYaw = yaw
    currYaw = yaw
    character.root.rotation.y = yaw
  }

  function markSafe(): void {
    const p = getPosition()
    lastSafe = { x: p.x, y: p.y, z: p.z }
    floorLevel = p.y
  }

  function getPosition(): THREE.Vector3 {
    return tmp.set(currFeet.x, currFeet.y, currFeet.z)
  }

  function getMoveDebug() {
    return {
      desired: { ...lastDesired },
      corrected: { ...lastCorrected },
      grounded: lastGrounded,
      speed: lastSpeed,
    }
  }

  function tryJump(): boolean {
    if (movementLocked || !lastGrounded || verticalVel > 0.08) return false
    verticalVel = jumpVelocity
    character.playAction('jump', { once: true })
    return true
  }

  function isGrounded(): boolean {
    return lastGrounded
  }

  function setMovementLocked(locked: boolean): void {
    movementLocked = locked
    if (locked) {
      vel.x = 0
      vel.z = 0
      clearNavigateTarget()
    }
  }

  function isMovementLocked(): boolean {
    return movementLocked
  }

  function dispose(world: RAPIER.World): void {
    world.removeCharacterController(controller)
    world.removeRigidBody(body)
  }

  return {
    character,
    body,
    collider,
    fixedUpdate,
    syncVisual,
    update,
    setPosition,
    setFacing,
    setGroundY,
    getGroundY,
    getPosition,
    setNavigateTarget,
    clearNavigateTarget,
    markSafe,
    getMoveDebug,
    unstick,
    tryJump,
    isGrounded,
    setMovementLocked,
    setScriptedWalk(speed: number) {
      scriptedWalk = Math.max(0, speed)
    },
    isMovementLocked,
    dispose,
  }
}
