import { useEffect, useState } from 'react'
import type { MapPlaceId } from '../../data/mapPlaces'
import { CharacterRoot } from '../CharacterRoot'
import { characterById } from '../characterRegistry'

type Member = {
  id: string
  position: [number, number, number]
  yaw: number
}

/**
 * People who belong in each explore scene.
 * The first one mounts immediately. The rest wait for an idle callback so a
 * location does not decode every GLB on the frame it opens.
 */
const CAST: Record<MapPlaceId, Member[]> = {
  mosque: [
    { id: 'bilal', position: [-1.15, 0, 2.65], yaw: 0.25 },
    { id: 'dada_jan', position: [1.2, 0, 2.85], yaw: -0.3 },
  ],
  home: [
    { id: 'ammi', position: [-0.85, 0, 1.75], yaw: 0.15 },
    { id: 'abbu', position: [0.7, 0, 1.95], yaw: -0.2 },
    { id: 'billu', position: [0.0, 0, 2.4], yaw: 0.05 },
  ],
  school: [
    { id: 'aunty_amina', position: [-0.15, 0, 1.85], yaw: 0.15 },
    { id: 'shamma', position: [0.95, 0, 2.15], yaw: -0.35 },
  ],
  park: [
    { id: 'billu', position: [0.15, 0, 0.45], yaw: 0.8 },
    { id: 'shamma', position: [-1.55, 0, 1.2], yaw: 0.4 },
  ],
  kitchen: [
    { id: 'ammi', position: [-1.05, 0, 0.35], yaw: 0.5 },
    { id: 'mariyam', position: [0.85, 0, 0.7], yaw: -0.2 },
  ],
  city: [
    { id: 'uncle_saeed', position: [-1.35, 0, 1.4], yaw: 0.5 },
    { id: 'aunty_amina', position: [1.25, 0, 1.65], yaw: -0.45 },
  ],
  yard: [
    { id: 'billu', position: [0.15, 0, 1.65], yaw: 0.2 },
    { id: 'cow', position: [-1.7, 0, 0.15], yaw: 0.9 },
    { id: 'chicken', position: [1.85, 0, 1.45], yaw: -0.6 },
  ],
  stories: [{ id: 'bilal', position: [0.05, 0, 1.45], yaw: 0.15 }],
}

function heightFor(targetHeight: number, group: string, fitScale: number): number {
  const scaled = targetHeight * (fitScale > 0 ? fitScale : 1)
  if (fitScale >= 0.75) return Math.min(2.2, Math.max(0.3, scaled))
  const min = group === 'animal' ? 0.42 : 0.72
  return Math.min(1.5, Math.max(min, scaled))
}

export function PlaceCast({
  placeId,
  cheering,
  fitScale,
}: {
  placeId: MapPlaceId
  cheering: boolean
  fitScale: number
}) {
  const members = CAST[placeId]
  const [shown, setShown] = useState(1)

  useEffect(() => {
    setShown(1)
  }, [placeId])

  useEffect(() => {
    if (shown >= members.length) return
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
      cancelIdleCallback?: (id: number) => void
    }
    if (win.requestIdleCallback) {
      const id = win.requestIdleCallback(() => setShown((count) => count + 1), { timeout: 900 })
      return () => win.cancelIdleCallback?.(id)
    }
    const id = window.setTimeout(() => setShown((count) => count + 1), 650)
    return () => window.clearTimeout(id)
  }, [shown, members.length, placeId])

  return (
    <group name="PlaceCast">
      {members.slice(0, shown).map((member) => {
        const entry = characterById(member.id)
        if (!entry) return null
        return (
          <group key={member.id} position={member.position} rotation={[0, member.yaw, 0]}>
            <CharacterRoot
              url={entry.url}
              targetHeight={heightFor(entry.targetHeight, entry.group, fitScale)}
              aliases={entry.aliases as Partial<Record<string, string[]>> | undefined}
              logical="Idle"
              requests={cheering ? ['Wave', 'Idle'] : ['Idle']}
              requestsKey={cheering ? 'cheer' : 'idle'}
              castShadow
            />
          </group>
        )
      })}
    </group>
  )
}
