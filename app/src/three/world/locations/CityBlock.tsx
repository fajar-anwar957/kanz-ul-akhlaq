import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import type { Group } from 'three'
import { LampPost, PalmTree, RoundTree } from '../props'
import { glassMat, paint } from '../materials'

export const CITY_SPOTS: Record<string, [number, number, number]> = {
  car: [1.1, 0.55, 1.7],
  shopfront: [-0.55, 1.15, 1.45],
  palm: [2.15, 1.5, -0.35],
}

function Tower({
  position,
  size,
  color,
  windowColor,
}: {
  position: [number, number, number]
  size: [number, number, number]
  color: string
  windowColor: string
}) {
  const [w, h, d] = size
  const rows = Math.max(2, Math.floor(h / 0.55))
  const windows = []
  for (let row = 0; row < rows; row += 1) {
    windows.push(
      <mesh key={row} position={[0, -h / 2 + 0.45 + row * 0.5, d / 2 + 0.01]} material={paint(windowColor, { emissive: windowColor, emissiveIntensity: 0.18, roughness: 0.2 })}>
        <boxGeometry args={[w * 0.55, 0.22, 0.04]} />
      </mesh>,
    )
  }
  return (
    <group position={position}>
      <mesh position={[0, h / 2, 0]} castShadow receiveShadow material={paint(color, { roughness: 0.55 })}>
        <boxGeometry args={[w, h, d]} />
      </mesh>
      {windows}
    </group>
  )
}

function Car({ position, color }: { position: [number, number, number]; color: string }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.22, 0]} castShadow material={paint(color, { roughness: 0.4, metalness: 0.15 })}>
        <boxGeometry args={[0.85, 0.28, 0.42]} />
      </mesh>
      <mesh position={[0.05, 0.42, 0]} material={paint(color, { roughness: 0.35 })}>
        <boxGeometry args={[0.42, 0.22, 0.38]} />
      </mesh>
      <mesh position={[0.08, 0.42, 0]} material={glassMat}>
        <boxGeometry args={[0.28, 0.14, 0.4]} />
      </mesh>
      {[-0.24, 0.24].map((x) => (
        <mesh key={x} position={[x, 0.1, 0.18]} rotation={[0, 0, Math.PI / 2]} material={paint('#222')}>
          <cylinderGeometry args={[0.09, 0.09, 0.08, 10]} />
        </mesh>
      ))}
    </group>
  )
}

export function CityBlock({ explore = false }: { explore?: boolean }) {
  const traffic = useRef<Group>(null)
  useFrame(({ clock }) => {
    const root = traffic.current
    if (!root || explore) return
    const t = (clock.elapsedTime * 0.35) % 2
    const x = -1.6 + t * 1.6
    root.position.x = x
  })

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0.35]} receiveShadow>
        <planeGeometry args={[6.4, 4.6]} />
        <meshStandardMaterial color="#d5e4c4" roughness={1} />
      </mesh>
      <mesh position={[0, 0.04, 1.85]} receiveShadow material={paint('#6d7784', { roughness: 0.86 })}>
        <boxGeometry args={[6.2, 0.05, 1.15]} />
      </mesh>
      <mesh position={[0, 0.07, 1.85]} material={paint('#f6d34a')}>
        <boxGeometry args={[0.9, 0.01, 0.08]} />
      </mesh>
      <mesh position={[-1.3, 0.07, 1.85]} material={paint('#f6d34a')}>
        <boxGeometry args={[0.7, 0.01, 0.08]} />
      </mesh>
      <mesh position={[1.4, 0.07, 1.85]} material={paint('#f6d34a')}>
        <boxGeometry args={[0.7, 0.01, 0.08]} />
      </mesh>
      <mesh position={[0, 0.03, 1.15]} receiveShadow material={paint('#efe4d4')}>
        <boxGeometry args={[6.2, 0.04, 0.45]} />
      </mesh>

      <Tower position={[-1.7, 0, -0.55]} size={[1.15, 3.6, 1.05]} color="#f4fbff" windowColor="#8fd0ff" />
      <Tower position={[-0.35, 0, -0.85]} size={[1.05, 5.1, 1.0]} color="#d7ecff" windowColor="#4aa8ff" />
      <mesh position={[-0.35, 5.35, -0.85]} material={paint('#9fd4ff', { emissive: '#7ec8ff', emissiveIntensity: 0.2, metalness: 0.2 })}>
        <coneGeometry args={[0.18, 0.7, 8]} />
      </mesh>
      <Tower position={[1.05, 0, -0.4]} size={[1.35, 2.5, 1.15]} color="#f7e7c4" windowColor="#fff3c4" />
      <Tower position={[2.15, 0, -0.7]} size={[0.85, 3.1, 0.85]} color="#e8f4ff" windowColor="#5eb0ff" />

      <group position={[-0.55, 0, 1.15]}>
        <mesh position={[0, 0.7, 0]} castShadow material={paint('#fffaf2')}>
          <boxGeometry args={[1.4, 1.35, 0.7]} />
        </mesh>
        <mesh position={[0, 1.15, 0.36]} material={paint('#e0567a')}>
          <boxGeometry args={[1.5, 0.12, 0.35]} />
        </mesh>
        <mesh position={[0, 0.7, 0.36]} material={glassMat}>
          <boxGeometry args={[0.7, 0.55, 0.04]} />
        </mesh>
      </group>

      <group ref={traffic}>
        <Car position={[0, 0, 1.7]} color="#e23d3d" />
      </group>
      <Car position={[-1.55, 0, 2.05]} color="#f0c419" />
      <Car position={[1.85, 0, 1.55]} color="#3d7dff" />

      <LampPost position={[-2.6, 0, 1.15]} />
      <LampPost position={[2.7, 0, 1.2]} />
      <PalmTree position={[2.15, 0, 0.35]} scale={0.85} />
      <PalmTree position={[-2.55, 0, -0.2]} scale={0.95} />
      <RoundTree position={[0.55, 0, 0.55]} scale={0.7} />
    </group>
  )
}
