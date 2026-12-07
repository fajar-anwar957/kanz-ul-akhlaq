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
  /**
   * Smoothly leave cinematic mode and settle behind `target`
   * (no black frames — continuous lerp into follow).
   */
  glideToFollow(target: THREE.Object3D, duration?: number): void
  /** True while a glide-to-follow blend is running. */
  isGliding(): boolean
  /** True while setWorldPose cinematic lock is active. */
  isCinematic(): boolean
}

const PITCH_MIN = 0.18
const PITCH_MAX_OUTDOOR = 0.85
const PITCH_MAX_INDOOR = 0.55
/** Keep the lens this far in front of a hit surface. */
const WALL_SKIN = 0.42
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
  let pitch = 0.48
  let distance = movementSettings.cameraDistance
  let cinematic = false
  let glideT = 0
  let glideDur = 0
  let gliding = false
  const glideFromPos = new THREE.Vector3()
  const glideFromLook = new THREE.Vector3()

  const currentPos = new THREE.Vector3(0, 5, 8)
  const currentLook = new THREE.Vector3(0, 1.2, 0)
  const raycaster = new THREE.Raycaster()
  const pivot = new THREE.Vector3()
  const ideal = new THREE.Vector3()
  const dir = new THREE.Vector3()
  const floorProbe = new THREE.Vector3()

  function easeInOutCubic(t: number): number {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
  }

  function zoomRange(): { min: number; max: number } {
    // Indoors: stay under the ceiling; outdoors: room for a full-body framing
    return indoor ? { min: 1.6, max: 3.4 } : { min: 2.8, max: 7.5 }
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
    const minCamY = target.position.y + 0.45
    const maxCamY = target.position.y + lookH + (indoor ? 2.6 : 4.2)
    out.y = THREE.MathUtils.clamp(out.y, minCamY, maxCamY)
  }

  /**
   * Ray from hero pivot → ideal camera. Pull the lens in front of the first
   * wall / furniture hit so it never sits inside geometry.
   */
  function applyWallCollision(from: THREE.Vector3, to: THREE.Vector3): void {
    if (!collisionTargets.length) return

    dir.subVectors(to, from)
    const maxDist = dir.length()
    if (maxDist < 1e-4) return
    dir.multiplyScalar(1 / maxDist)

    raycaster.set(from, dir)
    raycaster.far = maxDist + 0.05
    raycaster.near = 0.05

    const hits = raycaster.intersectObjects(collisionTargets, true)
    if (!hits.length) return

    const worldNormal = new THREE.Vector3()
    // Prefer upright obstacles (walls / furniture sides). Fall back to any
    // non-ceiling hit so sofas/tables still block the lens.
    let hit =
      hits.find((h) => {
        if (h.distance < 0.08 || !h.face) return false
        worldNormal.copy(h.face.normal).transformDirection(h.object.matrixWorld)
        return Math.abs(worldNormal.y) < 0.72
      }) ??
      hits.find((h) => {
        if (h.distance < 0.08 || !h.face) return false
        worldNormal.copy(h.face.normal).transformDirection(h.object.matrixWorld)
        // Skip pure ceilings pointing down at the hero
        return worldNormal.y > -0.35
      })
    if (!hit) return

    const allowed = Math.max(0.55, hit.distance - WALL_SKIN)
    to.copy(from).addScaledVector(dir, Math.min(allowed, maxDist))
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
    if (cinematic && !gliding) return

    computeIdeal(target, ideal)
    pivot.copy(target.position)
    pivot.y += readLookHeight()
    applyWallCollision(pivot, ideal)
    clampAboveFloor(ideal, target.position.y)

    if (gliding) {
      glideT += dt
      const u = easeInOutCubic(Math.min(1, glideT / Math.max(0.05, glideDur)))
      currentPos.copy(glideFromPos).lerp(ideal, u)
      currentLook.copy(glideFromLook).lerp(pivot, u)
      // Keep lens out of walls / floor during the blend
      applyWallCollision(pivot, currentPos)
      clampAboveFloor(currentPos, target.position.y)
      camera.position.copy(currentPos)
      camera.lookAt(currentLook)
      if (u >= 1) {
        gliding = false
        cinematic = false
        place(target, 0, true)
      }
      return
    }

    if (instant) {
      currentPos.copy(ideal)
      currentLook.copy(pivot)
    } else {
      const tPos = 1 - Math.exp(-FOLLOW_SPEED * dt)
      const tLook = 1 - Math.exp(-LOOK_SPEED * dt)
      currentPos.lerp(ideal, tPos)
      currentLook.lerp(pivot, tLook)
      // Lerp can tunnel through walls — re-clamp every frame
      applyWallCollision(pivot, currentPos)
      clampAboveFloor(currentPos, target.position.y)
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
    gliding = false
    camera.position.copy(position)
    camera.lookAt(lookAt)
    currentPos.copy(position)
    currentLook.copy(lookAt)
  }

  function endCinematicMode(): void {
    cinematic = false
    gliding = false
  }

  function glideToFollow(target: THREE.Object3D, duration = 1.35): void {
    // Align orbit behind the hero facing before blending
    yaw = target.rotation.y + Math.PI
    pitch = indoor ? 0.28 : 0.36
    syncDistanceFromSettings()
    const { min, max } = zoomRange()
    distance = THREE.MathUtils.clamp(
      activeView?.distance ?? config.distance ?? distance,
      min,
      max,
    )
    glideFromPos.copy(currentPos)
    glideFromLook.copy(currentLook)
    glideT = 0
    glideDur = Math.max(0.25, duration)
    gliding = true
    cinematic = true
  }

  function isGliding(): boolean {
    return gliding
  }

  function isCinematic(): boolean {
    return cinematic
  }

  window.addEventListener('resize', updateAspect)
  // Fullscreen / orientation changes also need a fresh projection matrix
  document.addEventListener('fullscreenchange', updateAspect)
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
    glideToFollow,
    isGliding,
    isCinematic,
  }
}

export function endCinematic(rig: CameraRig): void {
  rig.endCinematicMode()
}
