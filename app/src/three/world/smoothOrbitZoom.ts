import { useFrame, useThree } from '@react-three/fiber'
import { useCallback, useEffect, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { subscribeWorldZoom } from './worldZoom'

const _dir = new THREE.Vector3()

/** Normalize wheel deltas across mouse notches, trackpads, and line/page modes. */
function wheelDeltaY(event: WheelEvent): number {
  let dy = event.deltaY
  if (event.deltaMode === 1) dy *= 16
  else if (event.deltaMode === 2) dy *= typeof window !== 'undefined' ? window.innerHeight : 800
  // Trackpads often send tiny pixel deltas; mouse wheels send larger notches.
  return THREE.MathUtils.clamp(dy, -240, 240)
}

type Options = {
  controls: RefObject<OrbitControlsImpl | null>
  onActivity: () => void
  /** Higher = snappier follow. ~10–14 feels fluid without lag. */
  follow?: number
  /** Lower = gentler per-tick zoom. */
  sensitivity?: number
}

/**
 * Continuous eased dolly zoom (OrbitControls zoom is one discrete step per wheel tick).
 * Keeps enableZoom={false} on OrbitControls and owns wheel → radius lerp.
 */
export function useSmoothOrbitZoom({
  controls,
  onActivity,
  follow = 12,
  sensitivity = 0.003,
}: Options) {
  const camera = useThree((state) => state.camera)
  const gl = useThree((state) => state.gl)
  const radiusGoal = useRef<number | null>(null)
  const onActivityRef = useRef(onActivity)
  onActivityRef.current = onActivity

  const clearZoom = useCallback(() => {
    radiusGoal.current = null
  }, [])

  const isZooming = useCallback(() => radiusGoal.current != null, [])

  useEffect(() => {
    const el = gl.domElement
    const root = (el.closest('.loc-stage, .hub-map') as HTMLElement | null) ?? el

    const applyScale = (scale: number) => {
      const orbit = controls.current
      if (!orbit || !Number.isFinite(scale) || scale <= 0) return
      onActivityRef.current()
      const current = radiusGoal.current ?? camera.position.distanceTo(orbit.target)
      radiusGoal.current = THREE.MathUtils.clamp(current * scale, orbit.minDistance, orbit.maxDistance)
    }

    const onWheel = (event: WheelEvent) => {
      const orbit = controls.current
      if (!orbit) return
      const target = event.target
      if (target instanceof HTMLElement && target.closest('input, textarea, select')) return
      event.preventDefault()
      applyScale(Math.exp(wheelDeltaY(event) * sensitivity))
    }

    root.addEventListener('wheel', onWheel, { passive: false, capture: true })
    const unsubscribe = subscribeWorldZoom(applyScale)
    return () => {
      root.removeEventListener('wheel', onWheel, { capture: true })
      unsubscribe()
    }
  }, [gl, camera, controls, sensitivity])

  // Priority must stay <= 0. Positive priority makes R3F skip auto-render (blank hub).
  // -2 runs before drei OrbitControls (-1) so update() picks up the new radius.
  useFrame((_, delta) => {
    const orbit = controls.current
    const goal = radiusGoal.current
    if (!orbit || goal == null) return

    const cur = camera.position.distanceTo(orbit.target)
    const alpha = 1 - Math.exp(-delta * follow)
    const next = THREE.MathUtils.lerp(cur, goal, alpha)
    _dir.copy(camera.position).sub(orbit.target)
    if (_dir.lengthSq() < 1e-8) _dir.set(0, 0.25, 1)
    _dir.normalize()
    camera.position.copy(orbit.target).addScaledVector(_dir, next)
    camera.lookAt(orbit.target)

    if (Math.abs(next - goal) < 0.008) {
      camera.position.copy(orbit.target).addScaledVector(_dir, goal)
      camera.lookAt(orbit.target)
      radiusGoal.current = null
    }
  }, -2)

  return { clearZoom, isZooming }
}
