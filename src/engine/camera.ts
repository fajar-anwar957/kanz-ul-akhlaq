import * as THREE from 'three'
import type { CameraConfig, CameraView } from '../types/data'
import { gameSettings } from '../game/gameSettings'
import { movementSettings } from '../game/movementSettings'

export type CameraModeName = 'outdoor' | 'indoor' | 'topdown' | 'cinematic' | 'glide' | 'shoulder' | 'ahead'

/** Player-chosen camera. Gameplay stays the same in every view. */
export type PlayerViewName = 'behind' | 'shoulder' | 'ahead'

export const PLAYER_VIEW_LABEL: Record<PlayerViewName, string> = {
  behind: 'Behind',
  shoulder: 'Shoulder',
  ahead: 'Ahead',
}

const PLAYER_VIEWS: PlayerViewName[] = ['behind', 'shoulder', 'ahead']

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
  /** Debug: current follow mode name. */
  getModeName(): CameraModeName
  /**
   * True when a wall (or window frame) sits between the two points.
   * Floors, ceilings, and small furniture do not count.
   */
  wallBetween(from: THREE.Vector3, to: THREE.Vector3): boolean
  /** View the player picked: behind, over-shoulder, or eyes looking ahead. */
  getPlayerView(): PlayerViewName
  setPlayerView(view: PlayerViewName): void
  /** Behind → Shoulder → Ahead → Behind. Returns the new view. */
  cyclePlayerView(): PlayerViewName
  /** True when the lens looks forward (shoulder or ahead), not at the hero. */
  isForwardView(): boolean
  /** World yaw the hero should face so they look where the camera looks. */
  getLookFacing(): number
}

/** Keep the lens this far in front of a hit surface. */
const WALL_SKIN = 0.45
/** Minimum follow distance after a wall pull-in. */
const MIN_PULL_DIST = 0.85
const FOLLOW_SPEED = 10
const LOOK_SPEED = 14
const YAW_MANUAL_HOLD = 4
const HEAD_HEIGHT = 1.25

interface FadedMat {
  material: THREE.Material
  opacity: number
  transparent: boolean
  depthWrite: boolean
}

/** Third-person follow camera: collision pull-in, occluder fade, indoor/outdoor, top-down rescue. */
export function createFollowCamera(): CameraRig {
  const camera = new THREE.PerspectiveCamera(
    50,
    window.innerWidth / Math.max(window.innerHeight, 1),
    0.08,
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
  let pitch = movementSettings.cameraPitchOutdoor
  let distance = movementSettings.cameraDistance
  let cinematic = false
  let glideT = 0
  let glideDur = 0
  let gliding = false
  const glideFromPos = new THREE.Vector3()
  const glideFromLook = new THREE.Vector3()

  let topDown = false
  let blockedTime = 0
  let manualLookTimer = 0
  let lastTargetPos = new THREE.Vector3()
  let hasLastTarget = false
  let modeName: CameraModeName = 'outdoor'
  /** Behind is the original follow shot. Shoulder and Ahead are optional. */
  let playerView: PlayerViewName = 'behind'
  /** Pitch saved while the behind-view orbit is active. */
  let orbitPitch = movementSettings.cameraPitchOutdoor

  const currentPos = new THREE.Vector3(0, 5, 8)
  const currentLook = new THREE.Vector3(0, 1.0, 0)
  const raycaster = new THREE.Raycaster()
  // A camera lets sprites (markers, labels) be hit-tested without crashing.
  raycaster.camera = new THREE.PerspectiveCamera()
  // Sprites crash a raycast that has no camera, so give it one.
  raycaster.camera = new THREE.PerspectiveCamera()
  const pivot = new THREE.Vector3()
  const head = new THREE.Vector3()
  const ideal = new THREE.Vector3()
  const dir = new THREE.Vector3()
  const tmpN = new THREE.Vector3()
  const fadeFrom = new THREE.Vector3()
  const fadeTo = new THREE.Vector3()
  const spanScale = new THREE.Vector3()
  const spanSize = new THREE.Vector3()
  const aim = new THREE.Vector3()
  const fadeFocus = new THREE.Vector3()
  const fwd = new THREE.Vector3()
  const right = new THREE.Vector3()

  const faded = new Map<THREE.Material, FadedMat>()
  const hitMatsThisFrame = new Set<THREE.Material>()

  const camTestOn =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).has('cameratest')
  let camTestEl: HTMLDivElement | null = null
  if (camTestOn) {
    camTestEl = document.createElement('div')
    camTestEl.id = 'camera-test-hud'
    camTestEl.style.cssText =
      'position:fixed;left:8px;bottom:8px;z-index:9999;padding:4px 8px;' +
      'background:rgba(0,0,0,0.65);color:#9f9;font:12px/1.35 monospace;' +
      'pointer-events:none;border-radius:4px;'
    document.body.appendChild(camTestEl)
  }

  function easeInOutCubic(t: number): number {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
  }

  function baseDistance(): number {
    return indoor
      ? movementSettings.cameraDistanceIndoor
      : movementSettings.cameraDistance
  }

  function basePitch(): number {
    return indoor
      ? movementSettings.cameraPitchIndoor
      : movementSettings.cameraPitchOutdoor
  }

  function lookHeight(): number {
    if (activeView?.lookAtHeight != null) return activeView.lookAtHeight
    return indoor
      ? movementSettings.cameraLookAtHeightIndoor
      : movementSettings.cameraLookAtHeight
  }

  function zoomRange(): { min: number; max: number } {
    return indoor ? { min: 1.15, max: 4.4 } : { min: 1.45, max: 12 }
  }

  function pitchRange(): { min: number; max: number } {
    // A drag should be able to look around the room, not only a steep downward tilt.
    if (manualLookTimer > 0 || document.body.classList.contains('story-playing')) {
      return { min: -0.35, max: 1.15 }
    }
    if (playerView !== 'behind') return { min: -0.65, max: 1.0 }
    return indoor ? { min: 0.15, max: 1.15 } : { min: 0.22, max: 0.9 }
  }

  function syncDistanceFromSettings(): void {
    const { min, max } = zoomRange()
    const t = gameSettings.get().cameraDistance
    const preferred = baseDistance()
    // Blend settings slider around the indoor/outdoor preferred distance
    distance = THREE.MathUtils.clamp(
      THREE.MathUtils.lerp(min, max, t) * 0.35 + preferred * 0.65,
      min,
      max,
    )
  }

  function shortestAngle(from: number, to: number): number {
    let d = to - from
    while (d > Math.PI) d -= Math.PI * 2
    while (d < -Math.PI) d += Math.PI * 2
    return d
  }

  let storyLookReady = false

  function computeIdeal(target: THREE.Object3D, out: THREE.Vector3): void {
    const lookH = lookHeight()
    pivot.copy(target.position)
    pivot.y += lookH

    if (topDown) {
      out.set(
        target.position.x,
        target.position.y + movementSettings.cameraTopDownHeight,
        target.position.z,
      )
      return
    }

    const cosP = Math.cos(pitch)
    const sinP = Math.sin(pitch)
    const cosY = Math.cos(yaw)
    const sinY = Math.sin(yaw)

    // Orbit behind look direction — Yusuf stays in lower-middle of frame
    out.set(
      pivot.x + sinY * cosP * distance,
      pivot.y + sinP * distance,
      pivot.z + cosY * cosP * distance,
    )

    const storyLook = document.body.classList.contains('story-playing')
    const minCamY = target.position.y + (storyLook ? 0.55 : indoor ? 1.35 : 1.1)
    const maxCamY = target.position.y + (indoor ? 3.4 : 5.0)
    out.y = THREE.MathUtils.clamp(out.y, minCamY, maxCamY)
  }

  /**
   * Sphere-aware wall pull: ray from Yusuf's head → ideal lens.
   * Place the camera just in front of the first solid hit.
   */
  function applyWallCollision(
    from: THREE.Vector3,
    to: THREE.Vector3,
    minDist = MIN_PULL_DIST,
  ): number {
    if (!collisionTargets.length) return 1

    dir.subVectors(to, from)
    const maxDist = dir.length()
    if (maxDist < 1e-4) return 1
    dir.multiplyScalar(1 / maxDist)

    raycaster.set(from, dir)
    raycaster.far = maxDist
    raycaster.near = 0.12

    const hits = raycaster.intersectObjects(collisionTargets, true)
    if (!hits.length) return 1

    for (const h of hits) {
      if (h.distance < 0.1 || !h.face) continue
      tmpN.copy(h.face.normal).transformDirection(h.object.matrixWorld)
      // Skip thin floor hits under the head and pure downward ceilings
      if (tmpN.y > 0.85 && h.point.y < from.y - 0.15) continue
      if (tmpN.y < -0.92) continue

      const allowed = Math.max(minDist, h.distance - WALL_SKIN)
      to.copy(from).addScaledVector(dir, Math.min(allowed, maxDist))
      return Math.min(1, allowed / maxDist)
    }
    return 1
  }

  function restoreFaded(except: Set<THREE.Material>): void {
    for (const [mat, prev] of faded) {
      if (except.has(mat)) continue
      mat.opacity = prev.opacity
      mat.transparent = prev.transparent
      mat.depthWrite = prev.depthWrite
      mat.needsUpdate = true
      faded.delete(mat)
    }
  }

  function fadeMaterial(mat: THREE.Material): void {
    if (!('opacity' in mat)) return
    const m = mat as THREE.Material & {
      opacity: number
      transparent: boolean
      depthWrite: boolean
    }
    if (!faded.has(m)) {
      faded.set(m, {
        material: m,
        opacity: m.opacity,
        transparent: m.transparent,
        depthWrite: m.depthWrite,
      })
    }
    hitMatsThisFrame.add(m)
    const target = movementSettings.cameraOccluderOpacity
    m.transparent = true
    m.depthWrite = false
    m.opacity = Math.min(m.opacity, target)
    m.needsUpdate = true
  }

  /** Fade anything sitting between the lens and Yusuf so he stays visible. */
  function updateOccluderFade(camPos: THREE.Vector3, focus: THREE.Vector3): void {
    hitMatsThisFrame.clear()
    if (!collisionTargets.length) {
      restoreFaded(hitMatsThisFrame)
      return
    }

    fadeFrom.copy(camPos)
    fadeTo.copy(focus)
    dir.subVectors(fadeTo, fadeFrom)
    const maxDist = dir.length()
    if (maxDist < 0.2) {
      restoreFaded(hitMatsThisFrame)
      return
    }
    dir.multiplyScalar(1 / maxDist)

    raycaster.set(fadeFrom, dir)
    raycaster.far = Math.max(0.05, maxDist - 0.35)
    raycaster.near = 0.15

    const hits = raycaster.intersectObjects(collisionTargets, true)
    for (const h of hits) {
      const obj = h.object
      if (!(obj instanceof THREE.Mesh)) continue
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const mat of mats) {
        if (mat) fadeMaterial(mat)
      }
    }
    restoreFaded(hitMatsThisFrame)
  }

  function updateAutoYaw(target: THREE.Object3D, dt: number): void {
    if (cinematic || topDown || playerView !== 'behind') return
    if (manualLookTimer > 0) {
      manualLookTimer = Math.max(0, manualLookTimer - dt)
      return
    }

    const moved =
      hasLastTarget &&
      lastTargetPos.distanceToSquared(target.position) > 0.0004
    if (!moved) return

    const desired = target.rotation.y + Math.PI
    const step =
      1 - Math.exp(-movementSettings.cameraFollowYawSpeed * dt)
    yaw += shortestAngle(yaw, desired) * step
  }

  /** Probe the normal behind-Yusuf ideal (ignoring top-down) for rescue enter/exit. */
  function probeFollowClear(target: THREE.Object3D): number {
    const lookH = lookHeight()
    const p = new THREE.Vector3(
      target.position.x,
      target.position.y + lookH,
      target.position.z,
    )
    const cosP = Math.cos(basePitch())
    const sinP = Math.sin(basePitch())
    const cosY = Math.cos(yaw)
    const sinY = Math.sin(yaw)
    const dist = baseDistance()
    const probe = new THREE.Vector3(
      p.x + sinY * cosP * dist,
      p.y + sinP * dist,
      p.z + cosY * cosP * dist,
    )
    const from = new THREE.Vector3(
      target.position.x,
      target.position.y + HEAD_HEIGHT,
      target.position.z,
    )
    return applyWallCollision(from, probe)
  }

  function updateTopDownState(followClear: number, dt: number): void {
    // A story room is tight. The overhead rescue shot made drag look like it did nothing.
    if (
      manualLookTimer > 0 ||
      document.body.classList.contains('story-playing')
    ) {
      topDown = false
      blockedTime = 0
      return
    }
    const blocked = followClear < 0.55
    if (!topDown) {
      if (blocked) blockedTime += dt
      else blockedTime = Math.max(0, blockedTime - dt * 1.5)

      if (blockedTime >= movementSettings.cameraBlockedBeforeTopDown) {
        topDown = true
        blockedTime = 0
      }
    } else if (followClear >= 0.85) {
      topDown = false
      pitch = basePitch()
      blockedTime = 0
    }
  }

  function updateDebugHud(actualDist: number): void {
    if (!camTestEl) return
    if (cinematic && !gliding) modeName = 'cinematic'
    else if (gliding) modeName = 'glide'
    else if (playerView === 'shoulder') modeName = 'shoulder'
    else if (playerView === 'ahead') modeName = 'ahead'
    else if (topDown) modeName = 'topdown'
    else modeName = indoor ? 'indoor' : 'outdoor'
    camTestEl.textContent =
      `cam ${modeName}  dist ${actualDist.toFixed(2)}` +
      `  yaw ${yaw.toFixed(2)}  pitch ${pitch.toFixed(2)}` +
      (indoor ? '  IN' : '  OUT')
  }

  function wallPullMin(): number {
    if (playerView === 'ahead') return 0.05
    if (playerView === 'shoulder') return 0.35
    return MIN_PULL_DIST
  }

  /**
   * Shoulder / ahead: lens looks along the move-forward direction
   * so the player sees what is in front and turns by changing yaw.
   */
  function computeForwardIdeal(
    target: THREE.Object3D,
    camOut: THREE.Vector3,
    lookOut: THREE.Vector3,
  ): void {
    const eye = target.position.y + (indoor ? 1.05 : 1.15)
    const pr = THREE.MathUtils.clamp(pitch, -0.65, 1.0)
    const cp = Math.cos(pr)
    const sp = Math.sin(pr)
    const fx = -Math.sin(yaw)
    const fz = -Math.cos(yaw)
    fwd.set(fx * cp, -sp, fz * cp)
    right.set(Math.cos(yaw), 0, -Math.sin(yaw))

    if (playerView === 'shoulder') {
      const back = indoor ? 0.72 : 0.95
      const side = 0.34
      camOut.set(
        target.position.x - fx * back + right.x * side,
        eye + 0.16,
        target.position.z - fz * back + right.z * side,
      )
    } else {
      const nudge = 0.2
      camOut.set(
        target.position.x + fx * nudge,
        eye,
        target.position.z + fz * nudge,
      )
    }
    lookOut.copy(camOut).addScaledVector(fwd, 8)
  }

  function place(target: THREE.Object3D, dt: number, instant: boolean): void {
    if (cinematic && !gliding) {
      // Story shots fade one object themselves. The follow fade would
      // turn a shared classroom material see-through.
      restoreFaded(new Set())
      updateDebugHud(camera.position.distanceTo(target.position))
      return
    }

    updateAutoYaw(target, dt)

    head.copy(target.position)
    head.y += HEAD_HEIGHT

    pivot.copy(target.position)
    pivot.y += lookHeight()

    if (playerView === 'behind') {
      const inStory = document.body.classList.contains('story-playing')
      if (!inStory) storyLookReady = false
      else if (!storyLookReady) {
        if (manualLookTimer <= 0) pitch = 0.28
        storyLookReady = true
      }
      const followClear = probeFollowClear(target)
      updateTopDownState(followClear, dt)
      computeIdeal(target, ideal)

      if (topDown) {
        // Soft ceiling clamp + wall pull so the rescue lens stays outside roofs
        const maxY =
          target.position.y +
          (indoor ? 2.8 : movementSettings.cameraTopDownHeight)
        ideal.y = Math.min(ideal.y, maxY)
        applyWallCollision(head, ideal)
      } else if (
        manualLookTimer <= 0 &&
        !document.body.classList.contains('story-playing')
      ) {
        applyWallCollision(head, ideal)
      }
      ideal.y = Math.max(ideal.y, target.position.y + 0.55)
      fadeFocus.copy(pivot)
    } else {
      topDown = false
      computeForwardIdeal(target, ideal, aim)
      pivot.copy(aim)
      applyWallCollision(head, ideal, playerView === 'ahead' ? 0.05 : 0.35)
      ideal.y = Math.max(ideal.y, target.position.y + (playerView === 'ahead' ? 0.35 : 0.5))
      fadeFocus.copy(head)
    }

    if (gliding) {
      glideT += dt
      const u = easeInOutCubic(Math.min(1, glideT / Math.max(0.05, glideDur)))
      currentPos.copy(glideFromPos).lerp(ideal, u)
      currentLook.copy(glideFromLook).lerp(pivot, u)
      applyWallCollision(head, currentPos, wallPullMin())
      currentPos.y = Math.max(currentPos.y, target.position.y + 0.55)
      camera.position.copy(currentPos)
      camera.lookAt(currentLook)
      updateOccluderFade(currentPos, fadeFocus)
      updateDebugHud(currentPos.distanceTo(pivot))
      if (u >= 1) {
        gliding = false
        cinematic = false
        place(target, 0, true)
      }
      lastTargetPos.copy(target.position)
      hasLastTarget = true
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
      // Lerp can tunnel — re-clamp from head every frame
      applyWallCollision(head, currentPos, wallPullMin())
      currentPos.y = Math.max(currentPos.y, target.position.y + 0.55)
    }

    camera.position.copy(currentPos)
    camera.lookAt(currentLook)
    updateOccluderFade(currentPos, fadeFocus)
    updateDebugHud(currentPos.distanceTo(pivot))

    lastTargetPos.copy(target.position)
    hasLastTarget = true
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
    distance = THREE.MathUtils.clamp(baseDistance(), min, max)
    if (playerView === 'behind') {
      const pr = pitchRange()
      pitch = THREE.MathUtils.clamp(basePitch(), pr.min, pr.max)
    }
    // Leaving a room clears top-down so outdoor framing can recover
    if (!next) {
      topDown = false
      blockedTime = 0
    }
  }

  function applyLook(deltaYaw: number, deltaPitch: number): void {
    if (Math.abs(deltaYaw) + Math.abs(deltaPitch) > 1e-6) {
      manualLookTimer = YAW_MANUAL_HOLD
      topDown = false
      blockedTime = 0
    }
    const invert = gameSettings.get().invertY ? -1 : 1
    const pr = pitchRange()
    yaw -= deltaYaw
    pitch = THREE.MathUtils.clamp(pitch + deltaPitch * invert, pr.min, pr.max)
  }

  function applyZoom(delta: number): void {
    const { min, max } = zoomRange()
    // One tap is a clear jump. Negative brings the camera closer.
    const factor = delta < 0 ? 0.68 : 1.42
    distance = THREE.MathUtils.clamp(distance * factor, min, max)
    // Story shots lock the camera in place, so a distance change alone
    // never moves the picture. Slide that locked shot in or out too.
    if (cinematic && !gliding) {
      const away = camera.position.clone().sub(currentLook)
      const len = away.length()
      if (len > 0.2) {
        const next = THREE.MathUtils.clamp(len * factor, 1.35, 18)
        away.multiplyScalar(next / len)
        camera.position.copy(currentLook).add(away)
        currentPos.copy(camera.position)
      }
    }
  }

  function getMoveYaw(): number {
    return yaw
  }

  function snapTo(target: THREE.Object3D): void {
    cinematic = false
    gliding = false
    topDown = false
    blockedTime = 0
    manualLookTimer = 0
    yaw = target.rotation.y + Math.PI
    pitch = playerView === 'behind' ? basePitch() : 0.1
    orbitPitch = basePitch()
    syncDistanceFromSettings()
    const { min, max } = zoomRange()
    distance = THREE.MathUtils.clamp(
      activeView?.distance ?? config.distance ?? baseDistance(),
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
    topDown = false
    camera.position.copy(position)
    camera.lookAt(lookAt)
    currentPos.copy(position)
    currentLook.copy(lookAt)
  }

  function endCinematicMode(): void {
    if (cinematic) {
      const dx = camera.position.x - currentLook.x
      const dz = camera.position.z - currentLook.z
      if (Math.hypot(dx, dz) > 0.05) yaw = Math.atan2(dx, dz)
      pitch = 0.28
    }
    cinematic = false
    gliding = false
    topDown = false
    blockedTime = 0
  }

  function glideToFollow(target: THREE.Object3D, duration = 1.35): void {
    yaw = target.rotation.y + Math.PI
    pitch = playerView === 'behind' ? basePitch() : 0.1
    syncDistanceFromSettings()
    const { min, max } = zoomRange()
    distance = THREE.MathUtils.clamp(
      activeView?.distance ?? config.distance ?? baseDistance(),
      min,
      max,
    )
    topDown = false
    blockedTime = 0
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

  function getModeName(): CameraModeName {
    return modeName
  }

  function meshSpan(obj: THREE.Object3D): number {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return 0
    const geo = obj.geometry
    if (!geo.boundingBox) geo.computeBoundingBox()
    const box = geo.boundingBox
    if (!box) return 0
    box.getSize(spanSize)
    obj.getWorldScale(spanScale)
    return Math.max(
      spanSize.x * Math.abs(spanScale.x),
      spanSize.y * Math.abs(spanScale.y),
      spanSize.z * Math.abs(spanScale.z),
    )
  }

  function ancestorNames(obj: THREE.Object3D): string {
    let text = ''
    let cur: THREE.Object3D | null = obj
    for (let i = 0; i < 5 && cur; i++) {
      text += ` ${cur.name || ''}`
      cur = cur.parent
    }
    return text
  }

  /** Raycast. A hit counts only when it is a wall, window, or large vertical shell. */
  function wallBetween(from: THREE.Vector3, to: THREE.Vector3): boolean {
    if (!collisionTargets.length) return false
    dir.subVectors(to, from)
    const dist = dir.length()
    if (dist < 0.3) return false
    dir.multiplyScalar(1 / dist)
    raycaster.set(from, dir)
    raycaster.near = 0.08
    raycaster.far = Math.max(0.12, dist - 0.25)
    const hits = raycaster.intersectObjects(collisionTargets, true)
    for (const h of hits) {
      if (!(h.object instanceof THREE.Mesh)) continue
      if (h.object instanceof THREE.SkinnedMesh) continue
      const name = ancestorNames(h.object)
      if (/hero|npc|character|story-npc/i.test(name)) continue
      if (/floor|ground|terrain|ceiling|roof|rug|carpet/i.test(name)) continue
      let ny = 0
      if (h.face) {
        tmpN.copy(h.face.normal).transformDirection(h.object.matrixWorld)
        ny = tmpN.y
      }
      if (ny > 0.72 || ny < -0.72) continue
      if (/wall|window|frame|glass|pane|mullion|partition|facade|siding/i.test(name)) return true
      if (Math.abs(ny) < 0.4 && meshSpan(h.object) >= 2) return true
    }
    return false
  }

  function getPlayerView(): PlayerViewName {
    return playerView
  }

  function setPlayerView(next: PlayerViewName): void {
    if (next === playerView) return
    const wasBehind = playerView === 'behind'
    const toBehind = next === 'behind'
    if (wasBehind && !toBehind) {
      orbitPitch = pitch
      pitch = 0.1
    } else if (!wasBehind && toBehind) {
      const pr = indoor ? { min: 0.35, max: 0.95 } : { min: 0.22, max: 0.9 }
      pitch = THREE.MathUtils.clamp(orbitPitch, pr.min, pr.max)
    }
    playerView = next
    manualLookTimer = YAW_MANUAL_HOLD
    if (!toBehind) {
      topDown = false
      blockedTime = 0
    }
  }

  function cyclePlayerView(): PlayerViewName {
    const i = PLAYER_VIEWS.indexOf(playerView)
    setPlayerView(PLAYER_VIEWS[(i + 1) % PLAYER_VIEWS.length])
    return playerView
  }

  function isForwardView(): boolean {
    return playerView !== 'behind'
  }

  function getLookFacing(): number {
    return yaw + Math.PI
  }

  window.addEventListener('resize', updateAspect)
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
    getModeName,
    wallBetween,
    getPlayerView,
    setPlayerView,
    cyclePlayerView,
    isForwardView,
    getLookFacing,
  }
}

export function endCinematic(rig: CameraRig): void {
  rig.endCinematicMode()
}
