import * as THREE from 'three'
import type { CameraConfig, CameraView } from '../types/data'
import { gameSettings } from '../game/gameSettings'
import { movementSettings } from '../game/movementSettings'

export interface CameraRig {
  camera: THREE.PerspectiveCamera
  config: CameraConfig
  activeView: CameraView | null
  /** Horizontal orbit angle (radians). */
  yaw: number
  /** Vertical orbit angle (radians). */
  pitch: number
  /** Current zoom distance (metres). */
  distance: number
  indoor: boolean
  follow(target: THREE.Object3D, dt: number): void
  setConfig(config: CameraConfig): void
  setView(view: CameraView | null): void
  setCollisionTargets(targets: THREE.Object3D[]): void
  setIndoor(indoor: boolean): void
  /** Apply look deltas from mouse/touch (radians already scaled by sensitivity). */
  applyLook(deltaYaw: number, deltaPitch: number): void
  /** Zoom by scroll/pinch delta (positive = zoom out). */
  applyZoom(delta: number): void
  /** World yaw the player should move relative to (camera forward on XZ). */
  getMoveYaw(): number
  snapTo(target: THREE.Object3D): void
  updateAspect(): void
  setWorldPose(position: THREE.Vector3, lookAt: THREE.Vector3): void
  endCinematicMode(): void
}

const PITCH_MIN = 0.18
const PITCH_MAX_OUTDOOR = 0.85
const PITCH_MAX_INDOOR = 0.55
const WALL_SKIN = 0.35
const FOLLOW_SPEED = 12
const LOOK_SPEED = 16

/** Third-person orbit camera: drag to look, scroll/pinch to zoom, pulls in for walls. */
export function createFollowCamera(): CameraRig {
  const camera = new THREE.PerspectiveCamera(
    55,
    window.innerWidth / Math.max(window.innerHeight, 1),
    0.05,
    250,
  )

  const config: CameraConfig = {
    mode: 'follow',
    distance: movementSettings.cameraDistance,
    height: movementSettings.cameraHeight,
    lookAtHeight: movementSettings.cameraLookAtHeight,
  }

  let activeView: CameraView | null = null
  let collisionTargets: THREE.Object3D[] = []
  let indoor = false
  let yaw = 0
  let pitch = 0.38
  let distance = movementSettings.cameraDistance
  let cinematic = false

  const currentPos = new THREE.Vector3(0, 5, 8)
  const currentLook = new THREE.Vector3(0, 1.2, 0)
  const raycaster = new THREE.Raycaster()
  const pivot = new THREE.Vector3()
  const ideal = new THREE.Vector3()
  const dir = new THREE.Vector3()
  const floorProbe = new THREE.Vector3()

  function zoomRange(): { min: number; max: number } {
    // Indoors: stay close under a ~2.8 m ceiling
    return indoor ? { min: 1.35, max: 2.8 } : { min: 2, max: 6 }
  }

  function syncDistanceFromSettings(): void {
    const { min, max } = zoomRange()
    const t = gameSettings.get().cameraDistance
    distance = THREE.MathUtils.lerp(min, max, t)
  }

  function readLookHeight(): number {
    return activeView?.lookAtHeight ?? config.lookAtHeight
  }

  function computeIdeal(target: THREE.Object3D, out: THREE.Vector3): void {
    const lookH = readLookHeight()
    pivot.copy(target.position)
    pivot.y += lookH

    const cosP = Math.cos(pitch)
    const sinP = Math.sin(pitch)
    const cosY = Math.cos(yaw)
    const sinY = Math.sin(yaw)

    // Orbit behind the look direction
    out.set(
      pivot.x + sinY * cosP * distance,
      pivot.y + sinP * distance,
      pivot.z + cosY * cosP * distance,
    )

    // Never go under the floor or straight above the head
    const minCamY = target.position.y + 0.35
    const maxCamY = target.position.y + lookH + (indoor ? 2.2 : 3.5)
    out.y = THREE.MathUtils.clamp(out.y, minCamY, maxCamY)
  }

  function applyWallCollision(from: THREE.Vector3, to: THREE.Vector3): void {
    if (!collisionTargets.length) return

    dir.subVectors(to, from)
    const maxDist = dir.length()
    if (maxDist < 1e-4) return
    dir.multiplyScalar(1 / maxDist)

    raycaster.set(from, dir)
    raycaster.far = maxDist
    raycaster.near = 0.1

    const hits = raycaster.intersectObjects(collisionTargets, true)
    if (!hits.length) return

    const worldNormal = new THREE.Vector3()
    const hit = hits.find((h) => {
      if (h.distance <= 0.25 || !h.face) return false
      worldNormal.copy(h.face.normal).transformDirection(h.object.matrixWorld)
      return Math.abs(worldNormal.y) < 0.6
    })
    if (!hit) return

    const { min } = zoomRange()
    const allowed = Math.max(min * 0.9, hit.distance - WALL_SKIN)
    to.copy(from).addScaledVector(dir, allowed)
    // Never sit inside the hero (orange head / soft capsule)
    const away = new THREE.Vector3().subVectors(to, from)
    if (away.length() < min * 0.85) {
      away.setLength(min * 0.85)
      to.copy(from).add(away)
    }
    // Keep a slight behind/side offset — never sit directly above the head
    if (to.y > from.y + 0.85) {
      to.y = from.y + 0.85
    }
  }

  /** Keep camera above the walkable floor — never push it onto a ceiling. */
  function clampAboveFloor(pos: THREE.Vector3, feetY: number): void {
    const minY = feetY + 0.35
    // Living rooms are ~2.8 m — keep the lens under the ceiling plane
    const maxY = feetY + (indoor ? 2.15 : 3.8)
    if (!collisionTargets.length) {
      pos.y = THREE.MathUtils.clamp(pos.y, minY, maxY)
      return
    }
    floorProbe.set(pos.x, feetY + 2.5, pos.z)
    raycaster.set(floorProbe, new THREE.Vector3(0, -1, 0))
    raycaster.far = 4
    raycaster.near = 0
    const hits = raycaster.intersectObjects(collisionTargets, true)
    const normal = new THREE.Vector3()
    const floorHit = hits.find((h) => {
      if (!h.face || h.point.y > feetY + 1.2) return false
      normal.copy(h.face.normal).transformDirection(h.object.matrixWorld)
      return normal.y > 0.45
    })
    if (floorHit) {
      pos.y = Math.max(pos.y, floorHit.point.y + 0.4)
    } else {
      pos.y = Math.max(pos.y, minY)
    }
    pos.y = Math.min(pos.y, maxY)
  }

  function place(target: THREE.Object3D, dt: number, instant: boolean): void {
    if (cinematic) return

    computeIdeal(target, ideal)
    pivot.copy(target.position)
    pivot.y += readLookHeight()
    applyWallCollision(pivot, ideal)
    clampAboveFloor(ideal, target.position.y)

    if (instant) {
      currentPos.copy(ideal)
      currentLook.copy(pivot)
    } else {
      const tPos = 1 - Math.exp(-FOLLOW_SPEED * dt)
      const tLook = 1 - Math.exp(-LOOK_SPEED * dt)
      currentPos.lerp(ideal, tPos)
      currentLook.lerp(pivot, tLook)
    }

    camera.position.copy(currentPos)
    camera.lookAt(currentLook)
  }

  function follow(target: THREE.Object3D, dt: number): void {
    place(target, dt, false)
  }

  function setConfig(next: CameraConfig): void {
    Object.assign(config, next)
    if (!activeView) {
      const { min, max } = zoomRange()
      distance = THREE.MathUtils.clamp(next.distance, min, max)
    }
  }

  function setView(view: CameraView | null): void {
    activeView = view
  }

  function setCollisionTargets(targets: THREE.Object3D[]): void {
    collisionTargets = targets
  }

  function setIndoor(next: boolean): void {
    indoor = next
    const { min, max } = zoomRange()
    distance = THREE.MathUtils.clamp(distance, min, max)
  }

  function applyLook(deltaYaw: number, deltaPitch: number): void {
    const invert = gameSettings.get().invertY ? -1 : 1
    const pitchMax = indoor ? PITCH_MAX_INDOOR : PITCH_MAX_OUTDOOR
    yaw -= deltaYaw
    pitch = THREE.MathUtils.clamp(pitch + deltaPitch * invert, PITCH_MIN, pitchMax)
  }

  function applyZoom(delta: number): void {
    const { min, max } = zoomRange()
    distance = THREE.MathUtils.clamp(distance + delta, min, max)
  }

  function getMoveYaw(): number {
    // Orbit yaw matches camera-relative move basis:
    // forward (W) = away from camera = (-sin(yaw), -cos(yaw)) with our player math.
    return yaw
  }

  function snapTo(target: THREE.Object3D): void {
    cinematic = false
    // Default behind the character facing
    yaw = target.rotation.y + Math.PI
    pitch = indoor ? 0.28 : 0.36
    syncDistanceFromSettings()
    const { min, max } = zoomRange()
    distance = THREE.MathUtils.clamp(
      activeView?.distance ?? config.distance ?? distance,
      min,
      max,
    )
    place(target, 0, true)
  }

  function updateAspect(): void {
    camera.aspect = window.innerWidth / Math.max(window.innerHeight, 1)
    camera.updateProjectionMatrix()
  }

  function setWorldPose(position: THREE.Vector3, lookAt: THREE.Vector3): void {
    cinematic = true
    camera.position.copy(position)
    camera.lookAt(lookAt)
    currentPos.copy(position)
    currentLook.copy(lookAt)
  }

  function endCinematicMode(): void {
    cinematic = false
  }

  window.addEventListener('resize', updateAspect)
  gameSettings.subscribe(() => {
    syncDistanceFromSettings()
  })

  return {
    get camera() {
      return camera
    },
    get config() {
      return config
    },
    get activeView() {
      return activeView
    },
    get yaw() {
      return yaw
    },
    set yaw(v: number) {
      yaw = v
    },
    get pitch() {
      return pitch
    },
    set pitch(v: number) {
      pitch = v
    },
    get distance() {
      return distance
    },
    set distance(v: number) {
      distance = v
    },
    get indoor() {
      return indoor
    },
    follow,
    setConfig,
    setView,
    setCollisionTargets,
    setIndoor,
    applyLook,
    applyZoom,
    getMoveYaw,
    snapTo,
    updateAspect,
    setWorldPose,
    endCinematicMode,
  }
}

export function endCinematic(rig: CameraRig): void {
  rig.endCinematicMode()
}
