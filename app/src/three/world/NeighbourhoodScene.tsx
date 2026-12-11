import { OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Component, useEffect, useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import type { MapPlaceId } from '../../data/mapPlaces'
import { preloadGlbs } from '../AssetCache'
import { HubCast } from './HubCast'
import { HubDressing } from './HubDressing'
import { LocationMarker } from './LocationMarker'
import { ANCHORS, HUB_FRAME, PLACE_ORDER, ROAD } from './layout'
import { CityBlock } from './locations/CityBlock'
import { HomeBuilding } from './locations/HomeBuilding'
import { KitchenCutaway } from './locations/KitchenCutaway'
import { MosqueBuilding } from './locations/MosqueBuilding'
import { ParkArea } from './locations/ParkArea'
import { SchoolBuilding } from './locations/SchoolBuilding'
import { YardArea } from './locations/YardArea'
import { GrassCarpet, LampPost, Ribbon, RoadDashes, RoundTree } from './props'
import { WorldAtmosphere } from './WorldAtmosphere'

export type NeighbourhoodPin = {
  id: MapPlaceId
  title: string
  color: string
  emoji: string
  locked: boolean
}

type Props = {
  places: NeighbourhoodPin[]
  selectedId: MapPlaceId | null
  heroId: 'yusuf' | 'mariyam'
  cheering: boolean
  onSelect: (id: MapPlaceId) => void
  onPoke: () => void
  onReady?: () => void
  onCastError?: () => void
}

type BoundaryProps = { children: ReactNode; fallback: ReactNode }
type BoundaryState = { failed: boolean }

export class WorldErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false }

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true }
  }

  render() {
    if (this.state.failed) return this.props.fallback
    return this.props.children
  }
}

function Place({ id, children }: { id: MapPlaceId; children: ReactNode }) {
  const anchor = ANCHORS[id]
  return (
    <group position={[anchor.x, 0, anchor.z]} rotation={[0, anchor.rotY, 0]}>
      {children}
    </group>
  )
}

const _dir = new THREE.Vector3()
const _right = new THREE.Vector3()
const _up = new THREE.Vector3()
const _rel = new THREE.Vector3()
const _worldUp = new THREE.Vector3(0, 1, 0)
const FRAME_POINTS = [
  new THREE.Vector3(HUB_FRAME.minX, 0.15, HUB_FRAME.minZ),
  new THREE.Vector3(HUB_FRAME.maxX, 0.15, HUB_FRAME.minZ),
  new THREE.Vector3(HUB_FRAME.minX, HUB_FRAME.roof, HUB_FRAME.minZ),
  new THREE.Vector3(HUB_FRAME.maxX, HUB_FRAME.roof, HUB_FRAME.minZ),
  new THREE.Vector3(HUB_FRAME.minX, 0.15, HUB_FRAME.maxZ),
  new THREE.Vector3(HUB_FRAME.maxX, 0.15, HUB_FRAME.maxZ),
  new THREE.Vector3(HUB_FRAME.minX, 3.2, HUB_FRAME.maxZ),
  new THREE.Vector3(HUB_FRAME.maxX, 3.2, HUB_FRAME.maxZ),
]

/** Distance that keeps every lot inside the padded frame for this viewport. */
function frameOverview(width: number, height: number, position: THREE.Vector3, target: THREE.Vector3) {
  const narrow = width / Math.max(height, 1) < 0.85
  const fov = narrow ? 40 : width < 980 ? 36 : 32
  const phi = narrow ? 0.76 : 0.7
  const heading = narrow ? 0.05 : 0.12
  target.set(0, 1.2, (HUB_FRAME.minZ + HUB_FRAME.maxZ) / 2)
  _dir.set(Math.sin(phi) * Math.sin(heading), Math.cos(phi), Math.sin(phi) * Math.cos(heading)).normalize()
  const vHalf = THREE.MathUtils.degToRad(fov) * 0.5
  const hHalf = Math.atan(Math.tan(vHalf) * (width / Math.max(height, 1)))
  const tanV = Math.tan(vHalf)
  const tanH = Math.tan(hHalf)
  const padX = narrow ? 0.02 : 0.028
  const padTop = narrow ? 0.04 : 0.04
  const padBot = narrow ? 0.05 : 0.045
  let lo = 12
  let hi = 140
  let best = 140
  for (let step = 0; step < 16; step += 1) {
    const dist = (lo + hi) * 0.5
    position.copy(target).addScaledVector(_dir, dist)
    _right.crossVectors(_worldUp, _dir)
    if (_right.lengthSq() < 1e-8) _right.set(1, 0, 0)
    _right.normalize()
    _up.crossVectors(_dir, _right).normalize()
    let fits = true
    for (const point of FRAME_POINTS) {
      _rel.copy(point).sub(position)
      const depth = -_rel.dot(_dir)
      if (depth < 0.4) {
        fits = false
        break
      }
      const ndcX = _rel.dot(_right) / depth / tanH
      const ndcY = _rel.dot(_up) / depth / tanV
      if (ndcX < -1 + padX || ndcX > 1 - padX || ndcY < -1 + padBot || ndcY > 1 - padTop) {
        fits = false
        break
      }
    }
    if (fits) {
      best = dist
      hi = dist
    } else lo = dist
  }
  position.copy(target).addScaledVector(_dir, best)
  return fov
}

function CameraRig({ focus }: { focus: { x: number; z: number } | null }) {
  const camera = useThree((state) => state.camera)
  const controls = useRef<OrbitControlsImpl>(null)
  const dragging = useRef(false)
  const userMoved = useRef(false)
  const posed = useRef(false)
  const desired = useRef(new THREE.Vector3())
  const look = useRef(new THREE.Vector3())
  const focusKey = focus ? `${focus.x.toFixed(2)}:${focus.z.toFixed(2)}` : 'home'

  useEffect(() => {
    userMoved.current = false
  }, [focusKey])

  useEffect(() => {
    const perspective = camera as THREE.PerspectiveCamera
    perspective.clearViewOffset()
    perspective.updateProjectionMatrix()
  }, [camera])

  useFrame((state, delta) => {
    const orbit = controls.current
    if (!orbit) return
    if (dragging.current) return
    if (userMoved.current) return

    const { width, height } = state.size
    if (width < 2 || height < 2) return
    const narrow = width < 860
    let fov = narrow ? 40 : 34
    if (focus) {
      desired.current.set(focus.x + (narrow ? 3.2 : 5.2), narrow ? 7.2 : 6.6, focus.z + (narrow ? 6.4 : 7.2))
      look.current.set(focus.x, 1.35, focus.z)
    } else {
      fov = frameOverview(width, height, desired.current, look.current)
      desired.current.x += Math.sin(state.clock.elapsedTime / 3.4) * (narrow ? 0.12 : 0.28)
    }
    const alpha = posed.current ? 1 - Math.exp(-delta * 2.8) : 1
    posed.current = true
    camera.position.lerp(desired.current, alpha)
    orbit.target.lerp(look.current, alpha)
    const perspective = camera as THREE.PerspectiveCamera
    if (Math.abs(perspective.fov - fov) > 0.25) {
      perspective.fov = fov
      perspective.updateProjectionMatrix()
    }
  })

  return (
    <OrbitControls
      ref={controls}
      enablePan={false}
      enableDamping
      dampingFactor={0.09}
      minPolarAngle={0.38}
      maxPolarAngle={1.22}
      minDistance={6.5}
      maxDistance={90}
      onStart={() => {
        dragging.current = true
        userMoved.current = true
      }}
      onEnd={() => {
        dragging.current = false
      }}
    />
  )
}

function SelectRing({ id }: { id: MapPlaceId | null }) {
  const group = useRef<THREE.Group>(null)
  useFrame((_, delta) => {
    if (group.current) group.current.rotation.y += delta * 0.35
  })
  if (!id) return null
  const anchor = ANCHORS[id]
  return (
    <group ref={group} position={[anchor.x, 0.07, anchor.z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[2.05, 2.32, 40]} />
        <meshBasicMaterial color="#ffe14a" transparent opacity={0.9} side={THREE.DoubleSide} />
      </mesh>
    </group>
  )
}

function SceneBody({ places, selectedId, heroId, cheering, onSelect, onPoke, onCastError }: Omit<Props, 'onReady'>) {
  const focus = selectedId ? ANCHORS[selectedId] : null
  const byId = new Map(places.map((place) => [place.id, place]))

  return (
    <>
      <color attach="background" args={['#8ec8ff']} />
      <fog attach="fog" args={['#c9e8b4', 150, 420]} />
      <hemisphereLight args={['#d7f0ff', '#6fbf55', 0.7]} />
      <ambientLight intensity={0.42} color="#fff4e2" />
      <directionalLight
        position={[14, 24, 12]}
        intensity={1.75}
        color="#fff3d4"
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-near={2}
        shadow-camera-far={70}
        shadow-camera-left={-26}
        shadow-camera-right={26}
        shadow-camera-top={26}
        shadow-camera-bottom={-26}
        shadow-bias={-0.00035}
      />
      <WorldAtmosphere />
      <GrassCarpet />
      <HubDressing />
      <Ribbon points={ROAD} width={2.35} y={0.02} color="#efe6d8" closed />
      <Ribbon points={ROAD} width={1.7} y={0.04} color="#7b8794" closed />
      <RoadDashes points={ROAD} />
      <Place id="mosque"><MosqueBuilding /></Place>
      <Place id="home"><HomeBuilding /></Place>
      <Place id="school"><SchoolBuilding /></Place>
      <Place id="park"><ParkArea /></Place>
      <Place id="kitchen"><KitchenCutaway /></Place>
      <Place id="city"><CityBlock /></Place>
      <Place id="yard"><YardArea /></Place>
      <RoundTree position={[-3.4, 0, -2.2]} scale={0.85} />
      <RoundTree position={[3.5, 0, -1.8]} scale={0.8} />
      <RoundTree position={[-2.6, 0, 2.5]} scale={0.72} />
      <RoundTree position={[2.8, 0, 2.7]} scale={0.78} />
      <LampPost position={[-4.6, 0, -3.4]} />
      <LampPost position={[4.7, 0, -3.1]} />
      <LampPost position={[-4.4, 0, 3.5]} />
      <LampPost position={[4.5, 0, 3.6]} />
      <LampPost position={[-1.4, 0, 10.4]} />
      <LampPost position={[1.6, 0, 10.6]} />
      <SelectRing id={selectedId} />
      <HubCast heroId={heroId} cheering={cheering} onPoke={onPoke} onError={() => onCastError?.()} />
      {PLACE_ORDER.map((id) => {
        const place = byId.get(id)
        if (!place) return null
        return (
          <LocationMarker
            key={id}
            id={id}
            title={place.title}
            color={place.color}
            emoji={place.emoji}
            locked={place.locked}
            selected={selectedId === id}
            onSelect={onSelect}
          />
        )
      })}
      <CameraRig focus={focus} />
    </>
  )
}

const HUB_CANVAS_CSS = `
.hub-map > .hub-canvas,
.loc-stage > .hub-canvas,
.hub > .hub-canvas,
.loc > .hub-canvas {
  position: absolute;
  inset: 0;
  width: 100% !important;
  height: 100% !important;
  max-width: none !important;
  z-index: 0;
}
.hub-canvas,
.hub-canvas > div,
.hub-canvas canvas {
  width: 100% !important;
  height: 100% !important;
  max-width: none !important;
  max-height: none !important;
  display: block;
}
`

export function NeighbourhoodScene(props: Props) {
  const { onReady, heroId, ...scene } = props
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    const onVis = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  useEffect(() => {
    const heroUrl = heroId === 'mariyam' ? '/models/mariyam_shape.glb' : '/models/yusuf.glb'
    void preloadGlbs([heroUrl, '/models/billu.glb', '/models/doggi.glb', '/models/bilal.glb'])
  }, [heroId])

  return (
    <div className="hub-canvas">
      <style>{HUB_CANVAS_CSS}</style>
      <Canvas
        shadows
        dpr={[1, 1.5]}
        frameloop={hidden ? 'never' : 'always'}
        style={{ width: '100%', height: '100%', display: 'block' }}
        gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
        camera={{ position: [4.6, 34, 32], fov: 32, near: 0.2, far: 900 }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping
          gl.toneMappingExposure = 1.08
          onReady?.()
        }}
      >
        <SceneBody {...scene} heroId={heroId} />
      </Canvas>
    </div>
  )
}
