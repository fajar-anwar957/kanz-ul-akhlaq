import { ContactShadows } from '@react-three/drei'
import { Canvas, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useState } from 'react'
import type { PerspectiveCamera } from 'three'
import type { Mood } from '../types'
import { AdaptiveQuality } from './AdaptiveQuality'
import { ApplyRendererQuality } from './CanvasQuality'
import { DemandInvalidate } from './DemandInvalidate'
import { getQualityConfig, useActiveTier } from './quality'
import { Zuzu3D, type ZuzuGesture } from './Zuzu3D'

type Size = 'sm' | 'md' | 'lg' | 'face'

type Props = {
  mood?: Mood
  size?: Size
  gesture?: ZuzuGesture
  onTap?: () => void
  className?: string
  /** Transparent canvas — no stage plate / solid backdrop (for free-floating companion). */
  transparent?: boolean
}

const CAMERA: Record<Size, { position: [number, number, number]; lookAt: [number, number, number]; fov: number }> = {
  sm: { position: [0, 0.85, 2.9], lookAt: [0, 0.7, 0], fov: 30 },
  md: { position: [0, 0.9, 3.1], lookAt: [0, 0.72, 0], fov: 28 },
  lg: { position: [0, 0.95, 3.3], lookAt: [0, 0.75, 0], fov: 27 },
  face: { position: [0, 1.05, 1.65], lookAt: [0, 1.02, 0], fov: 30 },
}

function CameraLock({ size }: { size: Size }) {
  const camera = useThree((state) => state.camera)
  useEffect(() => {
    const cfg = CAMERA[size]
    camera.position.set(...cfg.position)
    camera.lookAt(...cfg.lookAt)
    const perspective = camera as PerspectiveCamera
    if (typeof perspective.fov === 'number') {
      perspective.fov = cfg.fov
      perspective.updateProjectionMatrix()
    }
  }, [camera, size])
  return null
}

/** Bright stage for Zuzu — high ambient so white clothes read white. */
export function ZuzuStage({
  mood = 'idle',
  size = 'sm',
  gesture = 'none',
  onTap,
  className = '',
  transparent = false,
}: Props) {
  const [hidden, setHidden] = useState(typeof document !== 'undefined' ? document.hidden : false)
  const cam = CAMERA[size]
  const showPlate = !transparent && size !== 'face'
  const tier = useActiveTier()
  const quality = getQualityConfig(tier)
  const animating = useMemo(
    () => gesture !== 'none' || mood === 'talk' || mood === 'cheer',
    [gesture, mood],
  )
  const frameloop = hidden ? 'never' : animating ? 'always' : 'demand'

  useEffect(() => {
    const onVis = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  return (
    <div className={`stage stage-${size} zuzu-stage${transparent ? ' zuzu-stage--clear' : ''} ${className}`.trim()}>
      <Canvas
        shadows={false}
        dpr={[quality.dprMin, quality.dprMax]}
        frameloop={frameloop}
        gl={{
          antialias: quality.antialias,
          alpha: transparent,
          premultipliedAlpha: transparent,
          powerPreference: 'high-performance',
          toneMappingExposure: transparent ? 1.25 : 1.45,
        }}
        camera={{ position: cam.position, fov: cam.fov, near: 0.1, far: 40 }}
        onCreated={({ gl }) => {
          gl.toneMappingExposure = transparent ? 1.2 : 1.35
          if (transparent) {
            gl.setClearColor(0x000000, 0)
          }
        }}
        style={transparent ? { background: 'transparent' } : undefined}
      >
        <AdaptiveQuality />
        <ApplyRendererQuality />
        <DemandInvalidate active={frameloop === 'demand'} />
        <CameraLock size={size} />
        {transparent ? null : <color attach="background" args={[size === 'face' ? '#fff1d8' : '#fff8ec']} />}
        <ambientLight intensity={transparent ? 1.35 : 1.6} />
        <hemisphereLight args={['#ffffff', '#ffd7a8', transparent ? 0.85 : 0.95]} />
        <directionalLight position={[2.2, 4.2, 3.2]} intensity={transparent ? 1.85 : 2.1} color="#fff5e6" />
        <directionalLight position={[-2.0, 2.6, 1.4]} intensity={0.85} color="#ffe0b2" />
        <directionalLight position={[0, 2.0, 4.0]} intensity={1.15} color="#ffffff" />
        <pointLight position={[0.4, 1.6, 1.8]} intensity={0.7} color="#fff0d0" />
        {showPlate ? (
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
            <circleGeometry args={[1.4, 48]} />
            <meshStandardMaterial color="#ffe9c8" roughness={0.95} metalness={0} />
          </mesh>
        ) : null}
        <Zuzu3D mood={mood} gesture={gesture} onTap={onTap} />
        {showPlate ? (
          <ContactShadows position={[0, 0.01, 0]} opacity={0.28} scale={5} blur={2.4} far={2.2} />
        ) : null}
      </Canvas>
    </div>
  )
}
