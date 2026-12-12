import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { CHARACTER_REGISTRY, type CharacterEntry } from '../characterRegistry'
import { CharacterRoot } from '../CharacterRoot'
import { preloadGlbs } from '../AssetCache'
import { getQualityConfig, useActiveTier } from '../quality'

type Slot = {
  id: string
  position: [number, number, number]
  yaw: number
  height: number
  waveOnCheer: boolean
}

/** White / untextured hub meshes — keep them out of the family photo (unless chosen hero). */
const HUB_UNTEXTURED = new Set(['mariyam', 'ahmad'])

export type HubHeroId = 'yusuf' | 'mariyam' | 'bilal' | 'shamma'

/** Photo heights. Kids share one size so Bilal matches Yusuf and Shamma; adults stay taller so their faces clear the front row. */
const KID = 1.08
const H = {
  uncle: 1.64,
  abbu: 1.66,
  dada: 1.6,
  dadi: 1.52,
  ammi: 1.56,
  aunty: 1.54,
  bilal: KID,
  yusuf: KID,
  hamza: KID,
  shamma: KID,
  mariyam: KID,
} as const

function faceCamera(x: number): number {
  return Math.max(-0.12, Math.min(0.12, -x * 0.06))
}

function buildSlots(heroId: HubHeroId): Slot[] {
  // Two rows with enough depth that adult faces show above the kids.
  const BACK_Z = -1.05
  const FRONT_Z = 0.72

  const backRow: Slot[] = [
    { id: 'uncle_saeed', position: [-1.55, 0, BACK_Z], yaw: faceCamera(-1.55), height: H.uncle, waveOnCheer: true },
    { id: 'abbu', position: [-0.92, 0, BACK_Z], yaw: faceCamera(-0.92), height: H.abbu, waveOnCheer: true },
    { id: 'dada_jan', position: [-0.3, 0, BACK_Z - 0.04], yaw: faceCamera(-0.3), height: H.dada, waveOnCheer: true },
    { id: 'dadi_jan', position: [0.3, 0, BACK_Z - 0.04], yaw: faceCamera(0.3), height: H.dadi, waveOnCheer: true },
    { id: 'ammi', position: [0.92, 0, BACK_Z], yaw: faceCamera(0.92), height: H.ammi, waveOnCheer: true },
    { id: 'aunty_amina', position: [1.55, 0, BACK_Z], yaw: faceCamera(1.55), height: H.aunty, waveOnCheer: true },
  ]

  // Front kids — chosen hero a step forward near center.
  const frontIds =
    heroId === 'mariyam'
      ? (['bilal', 'yusuf', 'mariyam', 'shamma'] as string[])
      : (() => {
          const others = (['bilal', 'yusuf', 'hamza', 'shamma'] as const).filter((id) => id !== heroId)
          return [others[0]!, others[1]!, heroId, others[2]!]
        })()

  const frontXs = [-0.72, -0.24, 0.24, 0.72]
  const kidHeight: Record<string, number> = {
    bilal: H.bilal,
    yusuf: H.yusuf,
    hamza: H.hamza,
    shamma: H.shamma,
    mariyam: H.mariyam,
  }

  const frontRow: Slot[] = frontIds.map((id, index) => {
    const x = frontXs[index] ?? 0
    const isHero = id === heroId
    return {
      id,
      position: [x, 0, FRONT_Z + (isHero ? 0.1 : 0)] as [number, number, number],
      yaw: faceCamera(x),
      height: kidHeight[id] ?? 1.14,
      waveOnCheer: !isHero,
    }
  })

  return [...backRow, ...frontRow].filter((slot) => slot.id === heroId || !HUB_UNTEXTURED.has(slot.id))
}

function entryFor(id: string): CharacterEntry | undefined {
  return CHARACTER_REGISTRY.find((item) => item.id === id)
}

/** Everyone stands. A few wave when cheering. */
function requestsFor(slot: Slot, cheering: boolean): string[] {
  if (cheering && slot.waveOnCheer) return ['Wave', 'Idle']
  return ['Idle']
}

function ellipsePath(rx: number, rz: number, cx: number, cz: number, count: number): [number, number][] {
  const points: [number, number][] = []
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2
    points.push([cx + Math.cos(angle) * rx, cz + Math.sin(angle) * rz])
  }
  return points
}

function pointOnLoop(points: [number, number][], t: number): { x: number; z: number; yaw: number } {
  const n = points.length
  const wrapped = ((t % 1) + 1) % 1
  const scaled = wrapped * n
  const i = Math.floor(scaled) % n
  const f = scaled - Math.floor(scaled)
  const a = points[i]!
  const b = points[(i + 1) % n]!
  const dx = b[0] - a[0]
  const dz = b[1] - a[1]
  return {
    x: a[0] + dx * f,
    z: a[1] + dz * f,
    yaw: Math.atan2(dx, dz),
  }
}

const ANIMAL_LOOPS: Record<string, [number, number][]> = {
  billu: ellipsePath(6.2, 4.6, 0.2, 0.4, 18),
  doggi: ellipsePath(8.4, 6.2, -0.4, 0.8, 20),
  cow: ellipsePath(11.2, 8.4, 0, 1.2, 22),
}

/** Pets stroll the neighbourhood instead of posing in the family photo. */
function WanderingAnimal({
  id,
  height,
  speed,
  phase,
  requests,
  onPoke,
}: {
  id: string
  height: number
  speed: number
  phase: number
  requests: string[]
  onPoke?: () => void
}) {
  const group = useRef<THREE.Group>(null)
  const travel = useRef(phase)
  const entry = entryFor(id)
  const loop = ANIMAL_LOOPS[id]
  const tier = useActiveTier()

  useFrame((_, delta) => {
    const root = group.current
    if (!root || !loop) return
    travel.current = (travel.current + delta * speed) % 1
    const at = pointOnLoop(loop, travel.current)
    root.position.set(at.x, 0, at.z)
    root.rotation.y = at.yaw
  })

  if (!entry || !loop) return null

  return (
    <group ref={group}>
      <group
        onClick={
          onPoke
            ? (event) => {
                event.stopPropagation()
                onPoke()
              }
            : undefined
        }
      >
        <CharacterRoot
          url={entry.url}
          characterId={id}
          targetHeight={height}
          priority={id !== 'cow'}
          animFps={id === 'cow' ? 0 : tier === 'low' ? 20 : 30}
          aliases={entry.aliases as Partial<Record<string, string[]>> | undefined}
          logical="Walk"
          requests={requests}
          requestsKey={`walk:${id}`}
          castShadow={false}
        />
      </group>
    </group>
  )
}

export function HubAnimals({ onPoke }: { onPoke: () => void }) {
  return (
    <group name="HubAnimals">
      <WanderingAnimal id="billu" height={0.38} speed={0.045} phase={0.1} requests={['Walk', 'Trot', 'Idle']} onPoke={onPoke} />
      <WanderingAnimal id="doggi" height={0.36} speed={0.055} phase={0.45} requests={['Walk', 'Trot', 'Idle']} onPoke={onPoke} />
      <WanderingAnimal id="cow" height={0.72} speed={0.028} phase={0.7} requests={['Idle']} />
    </group>
  )
}

export function HubCast({
  heroId,
  cheering,
  onPoke,
  onError,
}: {
  heroId: HubHeroId
  cheering: boolean
  onPoke: () => void
  onError: () => void
}) {
  const slots = useMemo(() => buildSlots(heroId), [heroId])
  const tier = useActiveTier()
  const bgAnimFps = getQualityConfig(tier).bgAnimFps
  const [shown, setShown] = useState(Math.min(10, slots.length))

  useEffect(() => {
    const urls = slots
      .slice(0, shown)
      .map((slot) => entryFor(slot.id)?.url)
      .filter((url): url is string => Boolean(url))
    if (urls.length) void preloadGlbs(urls)
  }, [slots, shown])

  useEffect(() => {
    setShown(Math.min(10, slots.length))
  }, [heroId, slots.length])

  useEffect(() => {
    if (shown >= slots.length) return
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
      cancelIdleCallback?: (id: number) => void
    }
    if (win.requestIdleCallback) {
      const id = win.requestIdleCallback(() => setShown((count) => Math.min(slots.length, count + 4)), {
        timeout: 500,
      })
      return () => win.cancelIdleCallback?.(id)
    }
    const id = window.setTimeout(() => setShown((count) => Math.min(slots.length, count + 4)), 280)
    return () => window.clearTimeout(id)
  }, [shown, slots.length, heroId])

  return (
    <group name="HubCast" position={[0, 0, 0.12]}>
      {slots.slice(0, shown).map((slot) => {
        const entry = entryFor(slot.id)
        if (!entry) return null
        const interactive = slot.id === heroId
        return (
          <group
            key={slot.id}
            position={slot.position}
            rotation={[0, slot.yaw, 0]}
            onClick={
              interactive
                ? (event) => {
                    event.stopPropagation()
                    onPoke()
                  }
                : undefined
            }
          >
            <CharacterRoot
              url={entry.url}
              characterId={slot.id}
              targetHeight={slot.height}
              priority={interactive}
              animFps={interactive ? (tier === 'low' ? 30 : 60) : Math.max(bgAnimFps, 12)}
              aliases={entry.aliases as Partial<Record<string, string[]>> | undefined}
              logical="Idle"
              requests={requestsFor(slot, cheering)}
              requestsKey={cheering && slot.waveOnCheer ? `wave:${slot.id}` : `idle:${slot.id}`}
              castShadow={interactive && tier !== 'low'}
              onError={slot.id === heroId ? onError : undefined}
            />
          </group>
        )
      })}
    </group>
  )
}
