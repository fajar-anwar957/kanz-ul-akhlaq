import { ContactShadows } from '@react-three/drei'
import { Canvas, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useState } from 'react'
import type { PerspectiveCamera } from 'three'
import type { Hero, Mood } from '../types'
import { AdaptiveQuality } from './AdaptiveQuality'
import { ApplyRendererQuality } from './CanvasQuality'
import { DemandInvalidate } from './DemandInvalidate'
import { getQualityConfig, useActiveTier } from './quality'
import { Mascot3D, type MascotGesture } from './Mascot3D'

type Size = 'sm' | 'md' | 'lg'

type Props = {
  hero: Hero
  mood?: Mood
  size?: Size
  kurta?: string
  capColor?: string
  capOn?: boolean
  gesture?: MascotGesture
  onMascotTap?: () => void
  billuMood?: Mood
  showBillu?: boolean
  billuStage?: number
  onBilluTap?: () => void
}

const CAMERA: Record<Size, { position: [number, number, number]; lookAt: [number, number, number]; fov: number }> = {
  sm: { position: [0, 0.95, 3.6], lookAt: [0, 0.75, 0], fov: 30 },
  md: { position: [0, 1.0, 3.85], lookAt: [0, 0.8, 0], fov: 30 },
  lg: { position: [0, 1.05, 4.05], lookAt: [0, 0.82, 0], fov: 28 },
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

export function MascotStage({
  hero,
  mood = 'idle',
  size = 'md',
  kurta,
  capColor,
  capOn = false,
  gesture = 'none',
  onMascotTap,
}: Props) {
  const [hidden, setHidden] = useState(typeof document !== 'undefined' ? document.hidden : false)
  const [sparkles, setSparkles] = useState<number[]>([])
  const cam = CAMERA[size]
  const light = size === 'sm'
  const tier = useActiveTier()
  const quality = getQualityConfig(tier)
  const animating = useMemo(
    () => gesture !== 'none' || mood === 'talk' || mood === 'cheer',
    [gesture, mood],
  )
  const frameloop = hidden ? 'never' : light && !animating ? 'demand' : 'always'

  useEffect(() => {
    const onVis = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  return (
    <div className={`stage stage-${size}`}>
      <Canvas
        shadows={!light && quality.shadows}
        dpr={[quality.dprMin, light ? Math.min(1.15, quality.dprMax) : quality.dprMax]}
        frameloop={frameloop}
        gl={{ antialias: !light && quality.antialias, alpha: true, powerPreference: 'high-performance' }}
        camera={{ position: cam.position, fov: cam.fov, near: 0.1, far: 40 }}
      >
        <AdaptiveQuality />
        <ApplyRendererQuality />
        <DemandInvalidate active={frameloop === 'demand'} />
        <CameraLock size={size} />
        <color attach="background" args={['#f4eefc']} />
        <ambientLight intensity={light ? 1.25 : 0.95} />
        {light ? null : <hemisphereLight args={['#fff6e8', '#c9b8ff', 0.6]} />}
        <directionalLight
          position={[2.6, 4.6, 2.8]}
          intensity={light ? 1.8 : 1.9}
          castShadow={!light && quality.shadows}
          shadow-mapSize-width={quality.shadowMap}
          shadow-mapSize-height={quality.shadowMap}
        />
        {light ? null : <directionalLight position={[-2.4, 2.4, -1.6]} intensity={0.48} color="#b7a0ff" />}
        {light ? null : <directionalLight position={[0.2, 2.2, 3.4]} intensity={0.4} color="#fff0d2" />}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
          <circleGeometry args={[1.55, 48]} />
          <meshStandardMaterial color="#efe7ff" roughness={0.92} metalness={0} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]}>
          <ringGeometry args={[0.95, 1.55, 48]} />
          <meshBasicMaterial color="#e4d7ff" transparent opacity={0.55} />
        </mesh>
        <group position={[0, 0, 0]}>
          <Mascot3D
            hero={hero}
            mood={mood}
            gesture={gesture}
            kurta={kurta}
            capColor={capColor}
            capOn={capOn}
            onTap={() => {
              setSparkles((list) => [...list.slice(-5), Date.now()])
              onMascotTap?.()
            }}
          />
        </group>
        {light ? null : <ContactShadows position={[0, 0.01, 0]} opacity={0.42} scale={6} blur={2.6} far={2.4} />}
      </Canvas>
      {sparkles.map((id) => (
        <span key={id} className="heart-pop">
          ✦
        </span>
      ))}
    </div>
  )
}
