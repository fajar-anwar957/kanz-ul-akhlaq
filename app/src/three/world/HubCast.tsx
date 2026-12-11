import { useEffect, useMemo, useState } from 'react'
import { CHARACTER_REGISTRY, type CharacterEntry } from '../characterRegistry'
import { CharacterRoot } from '../CharacterRoot'
import { preloadGlbs } from '../AssetCache'
import { getQualityConfig, useActiveTier } from '../quality'

type Pose = 'stand' | 'sit'

type Slot = {
  id: string
  position: [number, number, number]
  yaw: number
  height: number
  waveOnCheer: boolean
  pose: Pose
}

/** Gentle arc: back row deeper (-z), front row closer (+z), wing characters slightly forward. */
function curveZ(rowBack: number, rowFront: number, x: number, halfSpan: number): number {
  const t = Math.min(1, Math.abs(x) / Math.max(halfSpan, 0.01))
  return rowBack + (rowFront - rowBack) * t
}

function curveYaw(x: number, halfSpan: number): number {
  const t = Math.max(-1, Math.min(1, x / Math.max(halfSpan, 0.01)))
  return -t * 0.14
}

/**
 * Neighbourhood cast arranged like a family photograph:
 * grandparents center back, adults on the wings, kids mid and front, pets at one end.
 */
function buildSlots(heroId: 'yusuf' | 'mariyam'): Slot[] {
  const halfSpan = 2.15
  const yusufFront: [number, number, number] =
    heroId === 'yusuf' ? [0, 0, curveZ(-0.76, 1.14, 0, halfSpan)] : [-0.88, 0, curveZ(-0.76, 1.1, -0.88, halfSpan)]
  const mariyamMid: [number, number, number] =
    heroId === 'mariyam' ? [0.02, 0, curveZ(-0.78, 0.44, 0.02, halfSpan)] : [-0.1, 0, curveZ(-0.78, 0.4, -0.1, halfSpan)]
  const ahmadFront: [number, number, number] =
    heroId === 'yusuf' ? [-0.92, 0, curveZ(-0.76, 1.12, -0.92, halfSpan)] : [0.06, 0, curveZ(-0.76, 1.12, 0.06, halfSpan)]

  const back = (id: string, x: number, height: number, waveOnCheer = true): Slot => ({
    id,
    position: [x, 0, curveZ(-0.8, -0.56, x, halfSpan)],
    yaw: curveYaw(x, halfSpan),
    height,
    waveOnCheer,
    pose: 'stand',
  })

  return [
    // Back row (tallest): uncle, abbu, dada & dadi center, ammi, aunty
    back('uncle_saeed', -2.12, 1.76),
    back('abbu', -1.27, 1.78),
    back('dada_jan', -0.42, 1.7),
    back('dadi_jan', 0.43, 1.62),
    back('ammi', 1.28, 1.7),
    back('aunty_amina', 2.13, 1.68),

    // Middle row: older kids
    {
      id: 'bilal',
      position: [-1.48, 0, curveZ(-0.78, 0.38, -1.48, halfSpan)],
      yaw: curveYaw(-1.48, halfSpan),
      height: 1.4,
      waveOnCheer: true,
      pose: 'stand',
    },
    {
      id: 'mariyam',
      position: mariyamMid,
      yaw: heroId === 'mariyam' ? curveYaw(mariyamMid[0], halfSpan) * 0.35 : curveYaw(mariyamMid[0], halfSpan),
      height: 1.38,
      waveOnCheer: false,
      pose: 'stand',
    },
    {
      id: 'shamma',
      position: [1.38, 0, curveZ(-0.78, 0.4, 1.38, halfSpan)],
      yaw: curveYaw(1.38, halfSpan),
      height: 1.32,
      waveOnCheer: true,
      pose: 'stand',
    },

    // Front row: youngest sitting
    { id: 'ahmad', position: ahmadFront, yaw: curveYaw(ahmadFront[0], halfSpan) * 0.85, height: 1.22, waveOnCheer: true, pose: 'sit' },
    { id: 'yusuf', position: yusufFront, yaw: heroId === 'yusuf' ? 0 : curveYaw(yusufFront[0], halfSpan) * 0.6, height: 1.28, waveOnCheer: false, pose: 'sit' },
    {
      id: 'hamza',
      position: [0.9, 0, curveZ(-0.76, 1.1, 0.9, halfSpan)],
      yaw: curveYaw(0.9, halfSpan) * 0.85,
      height: 1.22,
      waveOnCheer: true,
      pose: 'sit',
    },

    // Pets at the left end, cow farthest out
    {
      id: 'billu',
      position: [-1.98, 0, curveZ(-0.7, 1.62, -1.98, halfSpan)],
      yaw: 0.18,
      height: 0.52,
      waveOnCheer: false,
      pose: 'sit',
    },
    {
      id: 'doggi',
      position: [-1.32, 0, curveZ(-0.68, 1.68, -1.32, halfSpan)],
      yaw: 0.14,
      height: 0.5,
      waveOnCheer: false,
      pose: 'sit',
    },
    {
      id: 'cow',
      position: [-2.78, 0, curveZ(-0.64, 1.22, -2.78, halfSpan)],
      yaw: 0.22,
      height: 1.12,
      waveOnCheer: false,
      pose: 'stand',
    },
  ]
}

function entryFor(id: string): CharacterEntry | undefined {
  return CHARACTER_REGISTRY.find((item) => item.id === id)
}

/** Sitters use Sit/Kneeling; cheer waves only for standing casters. */
function requestsFor(slot: Slot, cheering: boolean): string[] {
  if (slot.pose === 'sit') return ['Sit', 'Kneeling', 'Idle']
  if (cheering && slot.waveOnCheer) return ['Wave', 'Idle']
  return ['Idle']
}

export function HubCast({
  heroId,
  cheering,
  onPoke,
  onError,
}: {
  heroId: 'yusuf' | 'mariyam'
  cheering: boolean
  onPoke: () => void
  onError: () => void
}) {
  const slots = useMemo(() => buildSlots(heroId), [heroId])
  const [shown, setShown] = useState(6)
  const tier = useActiveTier()
  const bgAnimFps = getQualityConfig(tier).bgAnimFps

  useEffect(() => {
    const urls = slots
      .slice(0, shown)
      .map((slot) => entryFor(slot.id)?.url)
      .filter((url): url is string => Boolean(url))
    if (urls.length) void preloadGlbs(urls)
  }, [slots, shown])

  useEffect(() => {
    setShown(6)
  }, [heroId])

  useEffect(() => {
    if (shown >= slots.length) return
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
      cancelIdleCallback?: (id: number) => void
    }
    if (win.requestIdleCallback) {
      const id = win.requestIdleCallback(() => setShown((count) => Math.min(slots.length, count + 3)), {
        timeout: 700,
      })
      return () => win.cancelIdleCallback?.(id)
    }
    const id = window.setTimeout(() => setShown((count) => Math.min(slots.length, count + 3)), 380)
    return () => window.clearTimeout(id)
  }, [shown, slots.length, heroId])

  return (
    <group name="HubCast" position={[0, 0, 0.15]}>
      {slots.slice(0, shown).map((slot) => {
        const entry = entryFor(slot.id)
        if (!entry) return null
        const interactive = slot.id === heroId || slot.id === 'billu' || slot.id === 'doggi'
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
              animFps={interactive ? 60 : bgAnimFps}
              aliases={entry.aliases as Partial<Record<string, string[]>> | undefined}
              logical="Idle"
              requests={requestsFor(slot, cheering)}
              requestsKey={
                slot.pose === 'sit'
                  ? `sit:${slot.id}`
                  : cheering
                    ? `wave:${slot.id}`
                    : `idle:${slot.id}`
              }
              castShadow
              onError={slot.id === heroId ? onError : undefined}
            />
          </group>
        )
      })}
    </group>
  )
}