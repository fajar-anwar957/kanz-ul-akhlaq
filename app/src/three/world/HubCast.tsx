import { useEffect, useMemo, useState } from 'react'
import { CHARACTER_REGISTRY, type CharacterEntry } from '../characterRegistry'
import { CharacterRoot } from '../CharacterRoot'
import { preloadGlbs } from '../AssetCache'

type Slot = {
  id: string
  position: [number, number, number]
  yaw: number
  height: number
  waveOnCheer: boolean
}

/**
 * Welcoming neighbourhood cast — every available roster GLB except the thief.
 * Positions form a loose front arc so nobody overlaps and feet stay on the grass.
 */
function buildSlots(heroId: 'yusuf' | 'mariyam'): Slot[] {
  const humans: Array<{ id: string; height: number; waveOnCheer: boolean }> = [
    // Yusuf has Idle/Walk/Run/Sit only — never request Wave (it would fall through to Run).
    { id: heroId, height: 2.05, waveOnCheer: false },
    { id: heroId === 'yusuf' ? 'mariyam' : 'yusuf', height: 1.95, waveOnCheer: false },
    { id: 'bilal', height: 1.9, waveOnCheer: true },
    { id: 'shamma', height: 1.75, waveOnCheer: true },
    { id: 'hamza', height: 1.85, waveOnCheer: true },
    { id: 'ahmad', height: 1.85, waveOnCheer: true },
    { id: 'ammi', height: 2.05, waveOnCheer: true },
    { id: 'abbu', height: 2.15, waveOnCheer: true },
    { id: 'dada_jan', height: 2.05, waveOnCheer: true },
    { id: 'dadi_jan', height: 1.95, waveOnCheer: true },
    { id: 'aunty_amina', height: 2.05, waveOnCheer: true },
    { id: 'uncle_saeed', height: 2.15, waveOnCheer: true },
  ]
  const pets: Array<{ id: string; height: number }> = [
    { id: 'billu', height: 0.95 },
    { id: 'doggi', height: 0.95 },
    { id: 'chicken', height: 0.55 },
    { id: 'cow', height: 1.35 },
  ]

  const arc: Slot[] = []
  const humanCount = humans.length
  humans.forEach((person, index) => {
    // Two shallow rows facing the camera (+Z).
    const row = index < 6 ? 0 : 1
    const col = index < 6 ? index : index - 6
    const cols = index < 6 ? 6 : humanCount - 6
    const spread = row === 0 ? 1.55 : 1.7
    const x = (col - (cols - 1) / 2) * spread
    const z = 0.35 + row * 1.55
    arc.push({
      id: person.id,
      position: [x, 0, z],
      yaw: -x * 0.1,
      height: person.height,
      waveOnCheer: person.waveOnCheer,
    })
  })

  pets.forEach((pet, index) => {
    const x = (index - (pets.length - 1) / 2) * 1.35
    arc.push({
      id: pet.id,
      position: [x, 0, -1.35],
      yaw: 0.12 - index * 0.06,
      height: pet.height,
      waveOnCheer: false,
    })
  })

  return arc
}

function entryFor(id: string): CharacterEntry | undefined {
  return CHARACTER_REGISTRY.find((item) => item.id === id)
}

/** Idle / Wave only. Never request Run, Trot, or Jump on hub load. */
function requestsFor(slot: Slot, cheering: boolean): string[] {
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
  const [shown, setShown] = useState(4)

  useEffect(() => {
    const urls = slots
      .map((slot) => entryFor(slot.id)?.url)
      .filter((url): url is string => Boolean(url))
    void preloadGlbs(urls)
  }, [slots])

  useEffect(() => {
    setShown(4)
  }, [heroId])

  useEffect(() => {
    if (shown >= slots.length) return
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
      cancelIdleCallback?: (id: number) => void
    }
    if (win.requestIdleCallback) {
      const id = win.requestIdleCallback(() => setShown((count) => Math.min(slots.length, count + 2)), {
        timeout: 700,
      })
      return () => win.cancelIdleCallback?.(id)
    }
    const id = window.setTimeout(() => setShown((count) => Math.min(slots.length, count + 2)), 420)
    return () => window.clearTimeout(id)
  }, [shown, slots.length, heroId])

  return (
    <group name="HubCast" position={[0, 0, 0.2]}>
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
              targetHeight={slot.height}
              aliases={entry.aliases as Partial<Record<string, string[]>> | undefined}
              logical="Idle"
              requests={requestsFor(slot, cheering)}
              requestsKey={cheering ? `wave:${slot.id}` : `idle:${slot.id}`}
              castShadow
              onError={slot.id === heroId ? onError : undefined}
            />
          </group>
        )
      })}
    </group>
  )
}
