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
  update(dt: number, input: InputState, world: RAPIER.World, opts: PlayerUpdateOpts): boolean
  setPosition(x: number, y: number, z: number): void
  setGroundY(y: number): void
  getGroundY(): number
  getPosition(): THREE.Vector3
  /** Mark current feet position as a safe standing spot. */
  markSafe(): void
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
    accelTime,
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
  controller.setApplyImpulsesToDynamicBodies(true)
  controller.enableAutostep(maxStepHeight, 0.2, true)
  controller.enableSnapToGround(snapToGround)
  controller.setMaxSlopeClimbAngle((maxSlopeDeg * Math.PI) / 180)
  controller.setMinSlopeSlideAngle((maxSlopeDeg * Math.PI) / 180)

  const tmp = new THREE.Vector3()
  const vel = { x: 0, z: 0 }
  let verticalVel = 0
  let facingYaw = character.root.rotation.y
  let recovering = false

  function update(
    dt: number,
    input: InputState,
    _world: RAPIER.World,
    opts: PlayerUpdateOpts,
  ): boolean {
    let dx = 0
    let dz = 0
    if (typeof input.axisX === 'number' && typeof input.axisZ === 'number') {
      dx = input.axisX
      dz = input.axisZ
    } else {
      if (input.forward) dz -= 1
      if (input.back) dz += 1
      if (input.left) dx -= 1
      if (input.right) dx += 1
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

    // Camera-relative: up = away from camera, left/right = screen left/right
    const yaw = opts.moveYaw
    const sin = Math.sin(yaw)
    const cos = Math.cos(yaw)
    // Screen: +x right, +z down (toward camera). Forward (-z screen) → camera forward.
    const worldX = dx * cos + dz * sin
    const worldZ = -dx * sin + dz * cos

    const settings = gameSettings.get()
    const wantRun = !!(input.run && movingInput)
    const baseWalk = walkSpeed * settings.walkSpeedMult
    const baseRun = runSpeed * settings.runSpeedMult
    const targetSpeed = movingInput
      ? (wantRun ? baseRun : baseWalk) * Math.min(1, len)
      : 0
    const targetX = worldX * targetSpeed
    const targetZ = worldZ * targetSpeed

    const smooth = 1 - Math.exp((-1 / Math.max(accelTime, 0.01)) * dt)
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
      character.root.rotation.y = facingYaw
    }

    verticalVel -= gravity * dt

    const desired = {
      x: vel.x * dt,
      y: verticalVel * dt,
      z: vel.z * dt,
    }

    controller.computeColliderMovement(collider, desired)
    const corrected = controller.computedMovement()
    const grounded = controller.computedGrounded()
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

    // Track last safe standing position while stably grounded
    if (grounded && groundedFrames > 4 && speedNow < baseRun * 1.2 && !recovering) {
      lastSafe = { x: nextX, y: feetY, z: nextZ }
      floorLevel = Math.max(floorLevel, feetY)
    }

    // Safety net: more than 3 m below known floor → restore last safe spot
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

    body.setNextKinematicTranslation({ x: nextX, y: nextY, z: nextZ })

    const finalFeet = nextY - centerOff
    groundY = finalFeet
    character.setPosition(nextX, finalFeet, nextZ)
    character.update(dt, speedNow, wantRun, baseWalk, baseRun)

    return speedNow > 0.08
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
    body.setNextKinematicTranslation({ x, y: y + centerOff, z })
    body.setTranslation({ x, y: y + centerOff, z }, true)
    verticalVel = 0
    vel.x = 0
    vel.z = 0
    recovering = false
    groundedFrames = 0
    character.setPosition(x, y, z)
  }

  function markSafe(): void {
    const p = getPosition()
    lastSafe = { x: p.x, y: p.y, z: p.z }
    floorLevel = p.y
  }

  function getPosition(): THREE.Vector3 {
    const t = body.translation()
    return tmp.set(t.x, t.y - centerOff, t.z)
  }

  function dispose(world: RAPIER.World): void {
    world.removeCharacterController(controller)
    world.removeRigidBody(body)
  }

  return {
    character,
    body,
    collider,
    update,
    setPosition,
    setGroundY,
    getGroundY,
    getPosition,
    markSafe,
    dispose,
  }
}
