import { useFrame } from '@react-three/fiber'
import { Suspense, useRef } from 'react'
import * as THREE from 'three'
import type { Mood } from '../types'
import { characterById } from './characterRegistry'
import { CharacterRoot } from './CharacterRoot'
import { play } from '../sound'

type Props = {
  mood?: Mood
  stage?: number
  meow?: boolean
  onTap?: () => void
}

const CLIP: Record<Mood, string[]> = {
  idle: ['Idle'],
  happy: ['Trot', 'Walk', 'Idle'],
  cheer: ['Run', 'Trot', 'Idle'],
  talk: ['Meow', 'Talking', 'Idle'],
  think: ['Sit', 'Idle'],
  sad: ['Sit', 'Idle'],
  sleep: ['Sit', 'Idle'],
}

const BILLU = characterById('billu')

function Cat({ mood = 'idle', stage = 0, meow = false, onTap }: Props) {
  const sway = useRef<THREE.Group>(null)
  const requests = meow ? ['Meow', 'Idle'] : CLIP[mood]
  const height = (BILLU?.targetHeight ?? 0.62) + stage * 0.08

  useFrame(({ clock }) => {
    const root = sway.current
    if (!root) return
    const t = clock.elapsedTime
    if (mood === 'happy' || mood === 'cheer') root.rotation.y = Math.sin(t * 2) * 0.2
    else root.rotation.y = 0
    if (mood === 'sad') root.rotation.x = 0.2
    else if (mood !== 'sleep') root.rotation.x = 0
    if (mood === 'sleep') root.rotation.z = -0.15
    else root.rotation.z = Math.sin(t * 1.4) * 0.03
  }, 1)

  return (
    <group
      ref={sway}
      onClick={(event) => {
        event.stopPropagation()
        play('meow')
        onTap?.()
      }}
    >
      <CharacterRoot
        url={BILLU?.url ?? '/models/billu.glb'}
        targetHeight={height}
        aliases={BILLU?.aliases as Partial<Record<string, string[]>> | undefined}
        requests={requests}
        requestsKey={requests.join('|')}
      />
      {stage > 0 ? (
        <mesh position={[0, height * 0.8, 0.05]} castShadow>
          <torusGeometry args={[0.08, 0.018, 8, 16]} />
          <meshStandardMaterial color={stage > 1 ? '#F6C343' : '#E0567A'} />
        </mesh>
      ) : null}
    </group>
  )
}

export function Billu3D(props: Props) {
  return (
    <Suspense fallback={null}>
      <Cat {...props} />
    </Suspense>
  )
}
