import { Suspense } from 'react'
import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import * as THREE from 'three'
import type { Mood } from '../types'
import { CharacterRoot } from './CharacterRoot'
import { Zuzu3D, type ZuzuGesture } from './Zuzu3D'

export type MascotGesture = 'none' | 'wave' | 'slap' | 'talk' | 'cheer'

type Props = {
  hero: 'yusuf' | 'mariyam'
  mood: Mood
  gesture?: MascotGesture
  kurta?: string
  capColor?: string
  capOn?: boolean
  onTap?: () => void
}

const GIRL_URL = '/models/mariyam_shape.glb'

/** Map legacy mascot gestures onto Zuzu's clip set (main AI mascot). */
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

function MariyamModel({ mood, onTap }: { mood: Mood; onTap?: () => void }) {
  const sway = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    const root = sway.current
    if (!root) return
    const t = clock.elapsedTime
    const bob = mood === 'sleep' ? 0.01 : mood === 'cheer' ? 0.07 : 0.04
    root.position.y = Math.sin(t * 1.6) * bob
    root.rotation.z = Math.sin(t * 1.1) * (mood === 'sad' ? 0.02 : 0.05)
    root.rotation.y = Math.sin(t * 0.7) * 0.12 + (mood === 'think' ? 0.25 : 0)
    root.rotation.x = mood === 'sad' ? 0.15 : 0
  })
  return (
    <group
      ref={sway}
      onClick={(event) => {
        event.stopPropagation()
        onTap?.()
      }}
    >
      <CharacterRoot characterId="mariyam" url={GIRL_URL} targetHeight={1.42} logical="Idle" priority />
    </group>
  )
}

/**
 * Portrait-stage mascot. Boy / default host slot is Zuzu (official AI mascot).
 * Bilal remains a playable HubCast / story NPC via characterRegistry — not here.
 */
export function Mascot3D(props: Props) {
  const gesture = props.gesture ?? 'none'
  return (
    <Suspense fallback={null}>
      {props.hero === 'mariyam' ? (
        <MariyamModel mood={props.mood} onTap={props.onTap} />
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
