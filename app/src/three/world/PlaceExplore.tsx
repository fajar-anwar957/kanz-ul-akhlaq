import { Html, OrbitControls } from '@react-three/drei'
import { Canvas, useThree } from '@react-three/fiber'
import { Component, useEffect, useMemo, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import type { MapPlaceId } from '../../data/mapPlaces'
import { EXPLORE_CAM } from './layout'
import { paint } from './materials'
import { PlaceCast } from './PlaceCast'
import { PlaceModels, WorldGlb } from './WorldGlb'
import { CityBlock } from './locations/CityBlock'
import { HomeBuilding } from './locations/HomeBuilding'
import { KitchenCutaway } from './locations/KitchenCutaway'
import { MosqueBuilding, MosqueCourtyard } from './locations/MosqueBuilding'
import { ParkArea, PARK_SPOTS } from './locations/ParkArea'
import { SchoolBuilding, SCHOOL_SPOTS } from './locations/SchoolBuilding'
import { YardArea, YARD_SPOTS } from './locations/YardArea'
import { StoriesStall, STORIES_SPOTS } from './locations/StoriesStall'
import { HOME_SPOTS } from './locations/HomeBuilding'
import { KITCHEN_SPOTS } from './locations/KitchenCutaway'
import { CITY_SPOTS } from './locations/CityBlock'
import { MOSQUE_SPOTS } from './locations/MosqueBuilding'
import { WorldAtmosphere } from './WorldAtmosphere'
import { AdaptiveQuality } from '../AdaptiveQuality'
import { ApplyRendererQuality } from '../CanvasQuality'
import { getQualityConfig, useActiveTier } from '../quality'

const SPOTS: Record<MapPlaceId, Record<string, [number, number, number]>> = {
  mosque: MOSQUE_SPOTS,
  home: HOME_SPOTS,
  school: SCHOOL_SPOTS,
  park: PARK_SPOTS,
  kitchen: KITCHEN_SPOTS,
  city: CITY_SPOTS,
  yard: YARD_SPOTS,
  stories: STORIES_SPOTS,
}

const GROUND: Record<MapPlaceId, string> = {
  mosque: '#c6e2a4',
  home: '#7dce63',
  school: '#8edc72',
  park: '#62c255',
  kitchen: '#7dce63',
  city: '#c9dcb4',
  yard: '#5fbe4e',
  stories: '#f5d4e8',
}

type Spot = { id: string; label: string; reward: number }

type Props = {
  placeId: MapPlaceId
  label: string
  scene: string
  spots: Spot[]
  found: string[]
  cheering: boolean
  onSpot: (id: string, label: string, reward: number) => void
}

function frameCamera(placeId: MapPlaceId, width: number, height: number) {
  const cam = EXPLORE_CAM[placeId]
  const aspect = width / Math.max(1, height)
  const phone = width < 860
  const wide = aspect >= 1.2
  // Keep the set in frame: slightly closer on phones, a touch higher/farther on ultrawide.
  const pull = phone ? 0.62 : wide ? 1.05 : 0.92
  const lift = phone ? 0.82 : wide ? 1.18 : 1.0
  const pos: [number, number, number] = [
    cam.target[0] + (cam.pos[0] - cam.target[0]) * pull,
    cam.target[1] + (cam.pos[1] - cam.target[1]) * lift + (wide ? 0.8 : 0),
    cam.target[2] + (cam.pos[2] - cam.target[2]) * pull,
  ]
  // Aim a bit lower on wide screens so grass fills the lower half instead of empty sky.
  const target: [number, number, number] = [
    cam.target[0],
    cam.target[1] - (wide ? 0.35 : 0),
    cam.target[2],
  ]
  const fov = phone ? Math.min(48, cam.fov + 4) : wide ? Math.min(46, cam.fov + 6) : cam.fov
  return { pos, target, fov, phone, wide }
}

function ViewportSync() {
  const gl = useThree((state) => state.gl)
  const camera = useThree((state) => state.camera)
  const setSize = useThree((state) => state.setSize)

  useEffect(() => {
    const el = gl.domElement.parentElement?.parentElement ?? gl.domElement.parentElement
    if (!el || typeof ResizeObserver === 'undefined') return

    const apply = () => {
      const width = Math.max(1, Math.round(el.clientWidth))
      const height = Math.max(1, Math.round(el.clientHeight))
      setSize(width, height)
      const perspective = camera as THREE.PerspectiveCamera
      if (typeof perspective.aspect === 'number') {
        perspective.aspect = width / Math.max(1, height)
        perspective.updateProjectionMatrix()
      }
      gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    }

    apply()
    const ro = new ResizeObserver(() => apply())
    ro.observe(el)
    window.addEventListener('resize', apply)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', apply)
    }
  }, [gl, camera, setSize])

  return null
}

function ExploreCamera({ placeId }: { placeId: MapPlaceId }) {
  const camera = useThree((state) => state.camera)
  const width = useThree((state) => state.size.width)
  const height = useThree((state) => state.size.height)
  const frame = useMemo(() => frameCamera(placeId, width, height), [placeId, width, height])
  const target = useMemo(() => new THREE.Vector3(...frame.target), [frame])

  useEffect(() => {
    camera.position.set(...frame.pos)
    camera.lookAt(target)
    const perspective = camera as THREE.PerspectiveCamera
    perspective.fov = frame.fov
    perspective.aspect = width / Math.max(1, height)
    perspective.updateProjectionMatrix()
  }, [camera, frame, target, width, height])

  return (
    <OrbitControls
      makeDefault
      target={target}
      enablePan={false}
      enableDamping
      autoRotate
      autoRotateSpeed={frame.wide ? 0.12 : 0.28}
      minPolarAngle={0.45}
      maxPolarAngle={1.28}
      minDistance={frame.phone ? 2.15 : 3.4}
      maxDistance={frame.phone ? 11 : 16}
    />
  )
}

function ExploreWorld({
  placeId,
  spots,
  found,
  cheering,
  onSpot,
}: Omit<Props, 'label' | 'scene'>) {
  const width = useThree((state) => state.size.width)
  const tier = useActiveTier()
  const quality = getQualityConfig(tier)
  const anchors = SPOTS[placeId]
  const [fitPlace, setFitPlace] = useState(placeId)
  const [fitScale, setFitScale] = useState(1)
  if (fitPlace !== placeId) {
    setFitPlace(placeId)
    setFitScale(1)
  }

  return (
    <>
      <color attach="background" args={['#9ad4ff']} />
      <hemisphereLight args={['#d7f0ff', '#7dba62', 0.7]} />
      <ambientLight intensity={0.4} color="#fff1dc" />
      <directionalLight
        position={[6, 10, 5]}
        intensity={1.45}
        color="#fff3d4"
        castShadow={quality.shadows}
        shadow-mapSize-width={quality.shadowMap}
        shadow-mapSize-height={quality.shadowMap}
        shadow-camera-near={0.5}
        shadow-camera-far={24}
        shadow-camera-left={-8}
        shadow-camera-right={8}
        shadow-camera-top={8}
        shadow-camera-bottom={-8}
        shadow-bias={-0.0004}
      />
      <WorldAtmosphere />
      {/* Wide underlay so ultrawide viewports never show empty clear-color voids */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]} receiveShadow>
        <circleGeometry args={[48, 48]} />
        <meshStandardMaterial color={GROUND[placeId]} roughness={1} metalness={0} />
      </mesh>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.02, 0]}
        receiveShadow
        material={paint(GROUND[placeId], { roughness: 0.95 })}
      >
        <circleGeometry args={[16, 40]} />
      </mesh>
      {placeId === 'mosque' ? (
        <PlaceModels
          models={[{ url: '/worlds/mosque/exterior.glb', fitWidth: 7.8 }]}
          procedural={<MosqueBuilding explore />}
          onFit={setFitScale}
        >
          <WorldGlb url="/worlds/mosque/interior.glb" fitWidth={3.4} position={[4.7, 0, 0.15]} fallback={null} />
          <MosqueCourtyard explore />
        </PlaceModels>
      ) : null}
      {placeId === 'home' ? (
        <PlaceModels
          models={[
            { url: '/worlds/home/exterior.glb', fitWidth: 8 },
            { url: '/worlds/home/living_room.glb', fitWidth: 5.6 },
          ]}
          procedural={<HomeBuilding explore />}
          onFit={setFitScale}
        />
      ) : null}
      {placeId === 'school' ? (
        <PlaceModels
          models={[{ url: '/worlds/school/exterior.glb', fitWidth: 8 }]}
          procedural={<SchoolBuilding explore />}
          onFit={setFitScale}
        />
      ) : null}
      {placeId === 'park' ? <ParkArea explore /> : null}
      {placeId === 'kitchen' ? (
        <PlaceModels
          models={[{ url: '/worlds/kitchen/interior.glb', fitWidth: 5.4 }]}
          procedural={<KitchenCutaway explore />}
          onFit={setFitScale}
        />
      ) : null}
      {placeId === 'city' ? (
        <PlaceModels
          models={[{ url: '/worlds/city/exterior.glb', fitWidth: 8 }]}
          procedural={<CityBlock explore />}
          onFit={setFitScale}
        />
      ) : null}
      {placeId === 'yard' ? <YardArea explore /> : null}
      {placeId === 'stories' ? <StoriesStall explore /> : null}
      <PlaceCast placeId={placeId} cheering={cheering} fitScale={fitScale} />
      {spots.map((spot) => {
        const at = anchors[spot.id]
        if (!at) return null
        const done = found.includes(spot.id)
        return (
          <Html key={spot.id} position={at} center distanceFactor={width < 800 ? 8 : 10} zIndexRange={[8, 0]}>
            <button
              type="button"
              className={`loc-hot${done ? ' done' : ''}`}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation()
                onSpot(spot.id, spot.label, spot.reward)
              }}
              aria-label={spot.label}
            >
              {done ? '✓' : '✨'}
            </button>
          </Html>
        )
      })}
      <ViewportSync />
      <ExploreCamera placeId={placeId} />
    </>
  )
}

type BoundaryProps = { children: ReactNode; fallback: ReactNode }
type BoundaryState = { failed: boolean }

class StageBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false }

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true }
  }

  render() {
    if (this.state.failed) return this.props.fallback
    return this.props.children
  }
}

export function PlaceStage({ placeId, label, scene, spots, found, cheering, onSpot }: Props) {
  const [ready, setReady] = useState(false)
  const [hidden, setHidden] = useState(false)
  const tier = useActiveTier()
  const quality = getQualityConfig(tier)
  const cam = EXPLORE_CAM[placeId]
  const fallback = <img className="loc-bg" src={`/scenes/${scene}.svg`} alt="" />

  useEffect(() => {
    const onVis = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  return (
    <StageBoundary fallback={fallback}>
      <div className="loc-canvas">
        {!ready ? (
          <div className="loc-boot">
            <span>Opening the {label}…</span>
          </div>
        ) : null}
        <Canvas
          shadows={quality.shadows}
          dpr={[quality.dprMin, quality.dprMax]}
          frameloop={hidden ? 'never' : 'always'}
          style={{ width: '100%', height: '100%', display: 'block' }}
          gl={{ antialias: quality.antialias, alpha: false, powerPreference: 'high-performance' }}
          camera={{ position: cam.pos, fov: cam.fov, near: 0.1, far: 80 }}
          onCreated={({ gl }) => {
            gl.toneMapping = THREE.ACESFilmicToneMapping
            gl.toneMappingExposure = 1.06
            gl.shadowMap.enabled = quality.shadows
            setReady(true)
          }}
        >
          <AdaptiveQuality />
          <ApplyRendererQuality />
          <ExploreWorld placeId={placeId} spots={spots} found={found} cheering={cheering} onSpot={onSpot} />
        </Canvas>
      </div>
    </StageBoundary>
  )
}
