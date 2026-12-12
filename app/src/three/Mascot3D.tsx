import { Suspense } from 'react'
import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import * as THREE from 'three'
import type { Hero, Mood } from '../types'
import { isGirlHero } from '../types'
import { CharacterRoot } from './CharacterRoot'
import { characterById } from './characterRegistry'
import { Zuzu3D, type ZuzuGesture } from './Zuzu3D'

export type MascotGesture = 'none' | 'wave' | 'slap' | 'talk' | 'cheer'

type Props = {
  hero: Hero
  mood: Mood
  gesture?: MascotGesture
  kurta?: string
  capColor?: string
  capOn?: boolean
  onTap?: () => void
}

/** Map legacy mascot gestures onto Zuzu's clip set (guide mascot). */
function toZuzuGesture(gesture: MascotGesture, mood: Mood): ZuzuGesture {
  if (gesture === 'wave') return 'wave'
  if (gesture === 'talk') return 'talk'
  if (gesture === 'cheer') return 'cheer'
  if (gesture === 'slap') return 'surprised'
  if (mood === 'talk') return 'talk'
  if (mood === 'cheer' || mood === 'happy') return 'cheer'
  if (mood === 'think') return 'think'
  if (mood === 'sad') return 'sad'
  return 'none'
}

function HeroModel({
  hero,
  mood,
  kurta,
  capColor,
  capOn,
  onTap,
}: {
  hero: Hero
  mood: Mood
  kurta?: string
  capColor?: string
  capOn?: boolean
  onTap?: () => void
}) {
  const sway = useRef<THREE.Group>(null)
  const entry = characterById(hero === 'mariyam' ? 'mariyam' : hero)
  const requests =
    mood === 'sleep' ? ['Sit', 'Idle']
      : mood === 'talk' ? ['Talking', 'Wave', 'Idle']
        : mood === 'cheer' || mood === 'happy' ? ['Wave', 'Excited', 'Idle']
          : ['Idle', 'Wave']

  useFrame(({ clock }) => {
    const root = sway.current
    if (!root) return
    const t = clock.elapsedTime
    const bob = mood === 'sleep' ? 0.01 : mood === 'cheer' ? 0.07 : 0.04
    root.position.y = Math.sin(t * 1.6) * bob
    root.rotation.y = Math.sin(t * 0.7) * 0.08
  })

  if (!entry) {
    return (
      <Zuzu3D mood={mood} gesture={toZuzuGesture('none', mood)} onTap={onTap} />
    )
  }

  return (
    <group
      ref={sway}
      onClick={(event) => {
        event.stopPropagation()
        onTap?.()
      }}
    >
      <CharacterRoot
        characterId={entry.id}
        url={entry.url}
        targetHeight={entry.targetHeight}
        requests={requests}
        requestsKey={`${entry.id}-${mood}`}
        aliases={entry.aliases as Partial<Record<string, string[]>> | undefined}
        priority
        clothesColor={kurta}
        hatColor={capOn ? (capColor ?? '#3B2A6B') : null}
      />
    </group>
  )
}

/**
 * Portrait-stage mascot for the child's chosen hero (Yusuf / Bilal / Shamma).
 * Zuzu remains the AI guide elsewhere.
 */
export function Mascot3D(props: Props) {
  const gesture = props.gesture ?? 'none'
  // Room / night stages show the playable hero; fall back to Zuzu only if needed.
  const showHero = props.hero === 'yusuf' || props.hero === 'bilal' || props.hero === 'shamma' || isGirlHero(props.hero)
  return (
    <Suspense fallback={null}>
      {showHero ? (
        <HeroModel
          hero={props.hero}
          mood={props.mood}
          kurta={props.kurta}
          capColor={props.capColor}
          capOn={props.capOn}
          onTap={props.onTap}
        />
      ) : (
        <Zuzu3D
          mood={props.mood}
          gesture={toZuzuGesture(gesture, props.mood)}
          onTap={props.onTap}
        />
      )}
    </Suspense>
  )
}
