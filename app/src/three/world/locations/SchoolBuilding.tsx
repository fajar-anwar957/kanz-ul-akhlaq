import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { paint, plaster } from '../materials'
import { Door, FrontPath, PalmTree, WindowPane } from '../props'
import { makeClockFace, makeSign } from '../textures'

export const SCHOOL_SPOTS: Record<string, [number, number, number]> = {
  bus: [2.7, 0.9, 1.85],
  bell: [-1.85, 3.7, 0.55],
  desk: [0.35, 0.7, 1.45],
}

function Student({ position, shirt }: { position: [number, number, number]; shirt: string }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.16, 0]} material={paint('#2c3f86')}>
        <boxGeometry args={[0.16, 0.14, 0.14]} />
      </mesh>
      <mesh position={[0, 0.42, 0]} castShadow material={paint(shirt)}>
        <capsuleGeometry args={[0.11, 0.22, 4, 8]} />
      </mesh>
      <mesh position={[0, 0.74, 0]} material={paint('#f3c7a5')}>
        <sphereGeometry args={[0.12, 10, 8]} />
      </mesh>
    </group>
  )
}

function SchoolBus({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.48, 0]} castShadow material={paint('#f0c419', { roughness: 0.42 })}>
        <boxGeometry args={[2.15, 0.78, 0.82]} />
      </mesh>
      <mesh position={[-0.95, 0.5, 0]} material={paint('#f6d34a')}>
        <boxGeometry args={[0.28, 0.7, 0.78]} />
      </mesh>
      {[-0.35, 0.25, 0.8].map((x) => (
        <mesh key={x} position={[x, 0.55, 0.42]} material={paint('#16324f', { roughness: 0.2, metalness: 0.1 })}>
          <boxGeometry args={[0.38, 0.32, 0.04]} />
        </mesh>
      ))}
      {[-0.62, 0.62].map((x) =>
        [-0.36, 0.36].map((z) => (
          <mesh key={`${x}-${z}`} position={[x, 0.18, z]} rotation={[0, 0, Math.PI / 2]} material={paint('#22262e')}>
            <cylinderGeometry args={[0.16, 0.16, 0.1, 12]} />
          </mesh>
        )),
      )}
    </group>
  )
}

export function SchoolBuilding({ explore = false }: { explore?: boolean }) {
  const clock = useMemo(() => makeClockFace(), [])
  const sign = useMemo(() => makeSign('SCHOOL', '#1f4f9a', '#fffaf0'), [])
  const flag = useRef<THREE.Mesh>(null)
  useEffect(() => () => {
    clock.dispose()
    sign.dispose()
  }, [clock, sign])
  useFrame(({ clock: timer }) => {
    const mesh = flag.current
    if (!mesh) return
    mesh.rotation.y = Math.sin(timer.elapsedTime * 1.6) * 0.35
  })

  return (
    <group>
      <mesh position={[0.3, 0.02, 0.5]} receiveShadow material={paint('#d9e7c8')}>
        <boxGeometry args={[7.2, 0.04, 4.4]} />
      </mesh>
      <mesh position={[0.55, 1.15, 0]} castShadow receiveShadow material={plaster}>
        <boxGeometry args={[4.6, 2.25, 2.5]} />
      </mesh>
      <mesh position={[0.55, 2.35, 0]} material={paint('#e36a32')}>
        <boxGeometry args={[4.9, 0.16, 2.75]} />
      </mesh>

      <mesh position={[-1.85, 1.85, 0.05]} castShadow material={paint('#f4efe4')}>
        <boxGeometry args={[1.15, 3.6, 1.25]} />
      </mesh>
      <mesh position={[-1.85, 3.72, 0.05]} material={paint('#d4543a')}>
        <coneGeometry args={[0.78, 0.55, 4]} />
      </mesh>
      <mesh position={[-1.85, 2.85, 0.7]} material={paint('#fff')}>
        <circleGeometry args={[0.38, 20]} />
      </mesh>
      <mesh position={[-1.85, 2.85, 0.72]}>
        <planeGeometry args={[0.62, 0.62]} />
        <meshBasicMaterial map={clock} transparent />
      </mesh>
      <mesh position={[-1.85, 3.55, 0.55]} material={paint('#f6d34a', { emissive: '#e7b423', emissiveIntensity: 0.25 })}>
        <sphereGeometry args={[0.08, 8, 8]} />
      </mesh>

      <mesh position={[0.7, 2.05, 1.28]}>
        <planeGeometry args={[1.7, 0.42]} />
        <meshBasicMaterial map={sign} transparent />
      </mesh>

      <Door position={[0.15, 0.62, 1.28]} color="#1f4f9a" />
      {[-0.85, 1.15, 1.9].map((x) => (
        <WindowPane key={x} position={[x, 1.25, 1.28]} size={[0.48, 0.62]} />
      ))}
      <mesh position={[0.15, 0.12, 1.55]} receiveShadow material={paint('#d9c3a2')}>
        <boxGeometry args={[1.3, 0.16, 0.55]} />
      </mesh>

      <SchoolBus position={[2.75, 0, 1.85]} />
      <Student position={[-0.55, 0, 1.7]} shirt="#3d7dff" />
      <Student position={[-0.15, 0, 1.85]} shirt="#f0c419" />
      <Student position={[0.55, 0, 1.72]} shirt="#e0567a" />

      <mesh position={[3.15, 1.15, -0.4]} material={paint('#3d4a5c')}>
        <cylinderGeometry args={[0.03, 0.03, 2.3, 6]} />
      </mesh>
      <mesh ref={flag} position={[3.38, 2.05, -0.4]} material={paint('#e23d3d')}>
        <boxGeometry args={[0.42, 0.26, 0.02]} />
      </mesh>

      <FrontPath z={1.7} length={explore ? 1.8 : 2.5} width={1.2} />
      <PalmTree position={[-3.2, 0, -0.6]} scale={1.05} />
      <PalmTree position={[3.5, 0, -1.1]} scale={0.9} />
    </group>
  )
}
