import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { type Bone, type Group, type PerspectiveCamera, Vector3 } from 'three'
import type { PlayHero } from '../types'
import { DemandInvalidate } from './DemandInvalidate'
import { CharacterRoot } from './CharacterRoot'
import { characterById } from './characterRegistry'

/** Card + stage colors — full card uses `color`; stage can match. */
export const HERO_THUMB_META: Record<
  PlayHero,
  {
    color: string
    stage: string
    nameBox: string
    nameColor: string
    blurbColor: string
    emoji: string
    name: string
    blurb: string
  }
> = {
  yusuf: {
    color: '#00C853',
    stage: '#00E676',
    nameBox: '#E8F5E9',
    nameColor: '#1B5E20',
    blurbColor: '#00838F',
    emoji: '🟢',
    name: 'Yusuf',
    blurb: 'Kind and brave',
  },
  bilal: {
    color: '#2979FF',
    stage: '#40C4FF',
    nameBox: '#E3F2FD',
    nameColor: '#0D47A1',
    blurbColor: '#E65100',
    emoji: '🔵',
    name: 'Bilal',
    blurb: 'Sporty and bright',
  },
  shamma: {
    color: '#D500F9',
    stage: '#E040FB',
    nameBox: '#F3E5F5',
    nameColor: '#6A1B9A',
    blurbColor: '#C2185B',
    emoji: '🟣',
    name: 'Shamma',
    blurb: 'Cheerful and clever',
  },
}

/** In-place clips only — Walk runs into the camera and crops the body. */
const SHOWCASE: Record<PlayHero, string[][]> = {
  yusuf: [
    ['Idle', 'Stand'],
    ['Run', 'Walk', 'Idle'],
    ['Sit', 'Idle'],
    ['Walk', 'Run', 'Idle'],
  ],
  bilal: [
    ['Idle', 'Stand'],
    ['Wave', 'Waving'],
    ['Talking', 'Talk'],
    ['Idle', 'Stand'],
  ],
  shamma: [
    ['Idle', 'Stand'],
    ['Waving Gesture', 'Wave', 'Waving'],
    ['Standing Arguing', 'Talking', 'Talk'],
    ['Waving Gesture', 'Idle'],
  ],
}

/**
 * Per-hero height — Blender cm exports don't measure the same (Bilal reads huge).
 * Shared camera distance so all three show full body with Yusuf-like padding.
 */
const BODY: Record<PlayHero, number> = {
  yusuf: 1.4,
  bilal: 1.05,
  shamma: 1.28,
}
const FRAME: Record<
  PlayHero,
  { position: [number, number, number]; lookAt: [number, number, number]; fov: number }
> = {
  // A bit farther + aimed higher so hair clears the top of the stage.
  yusuf: { position: [0, 0.74, 2.95], lookAt: [0, 0.7, 0], fov: 30 },
  bilal: { position: [0, 0.76, 3.2], lookAt: [0, 0.72, 0], fov: 30 },
  shamma: { position: [0, 0.66, 2.6], lookAt: [0, 0.62, 0], fov: 30 },
}

const STEP_MS = 2800
const _bone = new Vector3()

/** Live toe/foot → y=0. Idle hip motion otherwise floats heroes out of frame. */
function FootGround({ children }: { children: ReactNode }) {
  const ref = useRef<Group>(null)
  useFrame(() => {
    const root = ref.current
    if (!root) return
    root.position.y = 0
    root.updateWorldMatrix(true, true)

    let footY = Infinity
    root.traverse((obj) => {
      const bone = obj as Bone
      if (!bone.isBone) return
      const n = bone.name.toLowerCase()
      if (!(n.includes('toe') || n.includes('foot'))) return
      bone.getWorldPosition(_bone)
      footY = Math.min(footY, _bone.y)
    })
    if (!Number.isFinite(footY)) return
    root.position.y = -footY
  })
  return <group ref={ref}>{children}</group>
}

function HeroCamera({ heroId }: { heroId: PlayHero }) {
  const camera = useThree((state) => state.camera)
  const frame = FRAME[heroId]
  useFrame(() => {
    const cam = camera as PerspectiveCamera
    cam.position.set(...frame.position)
    cam.lookAt(...frame.lookAt)
    if (cam.fov !== frame.fov) {
      cam.fov = frame.fov
      cam.near = 0.1
      cam.far = 40
      cam.updateProjectionMatrix()
    }
  })
  return null
}

/** Compact full-body GLB preview — Mixamo-fitted + toe-grounded + showcase. */
export function HeroThumb({
  id,
  active = false,
  stageColor,
  className = 'hero-pick-stage',
  showcase = true,
}: {
  id: PlayHero
  active?: boolean
  stageColor?: string
  bodyHeight?: number
  className?: string
  showcase?: boolean
}) {
  const entry = characterById(id)
  const meta = HERO_THUMB_META[id]
  const frame = FRAME[id]
  const body = BODY[id]
  const reel = SHOWCASE[id]
  const [step, setStep] = useState(0)

  useEffect(() => {
    if (!showcase) return
    const timer = window.setInterval(() => {
      setStep((n) => (n + 1) % reel.length)
    }, STEP_MS)
    return () => window.clearInterval(timer)
  }, [showcase, reel.length])

  const requests = useMemo(() => {
    if (!showcase) return ['Idle']
    return reel[step] ?? ['Idle']
  }, [showcase, reel, step])

  const requestsKey = `${id}-show-${step}-${requests[0]}`

  if (!entry) return null
  return (
    <div className={className} style={{ background: stageColor ?? meta.stage }}>
      <Canvas
        dpr={[1, 1.75]}
        frameloop="always"
        camera={{ position: frame.position, fov: frame.fov, near: 0.1, far: 40 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => {
          gl.setClearColor(0x000000, 0)
          gl.toneMappingExposure = 1.32
        }}
        style={{ background: 'transparent' }}
      >
        <HeroCamera heroId={id} />
        <DemandInvalidate active={false} />
        <ambientLight intensity={1.5} />
        <hemisphereLight args={['#ffffff', '#ffd7a8', 0.9]} />
        <directionalLight position={[2.4, 4.5, 3]} intensity={2.15} color="#fffaf0" />
        <directionalLight position={[-2.4, 2.2, 1.8]} intensity={0.9} color="#ffe8c8" />
        <Suspense fallback={null}>
          <FootGround>
            <group rotation={[0, 0.18, 0]}>
              <CharacterRoot
                characterId={id}
                url={entry.url}
                targetHeight={body}
                requests={requests}
                requestsKey={requestsKey}
                aliases={entry.aliases as Partial<Record<string, string[]>> | undefined}
                priority
                castShadow={false}
                keepOriginalColors
                lockGround
                animFps={active ? 60 : 30}
              />
            </group>
          </FootGround>
        </Suspense>
      </Canvas>
    </div>
  )
}
