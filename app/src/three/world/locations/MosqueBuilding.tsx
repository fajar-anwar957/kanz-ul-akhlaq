import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { goldMat, paint, plaster, waterMat } from '../materials'
import { FlowerBed, FrontPath, PalmTree, WindowPane } from '../props'
import { makeMosqueFloor } from '../textures'

export const MOSQUE_SPOTS: Record<string, [number, number, number]> = {
  minaret: [2.55, 4.3, 0.85],
  fountain: [0, 0.85, 1.35],
  mat: [-0.7, 0.35, -0.85],
}

function Arch({ position, width = 0.72, height = 1.35 }: { position: [number, number, number]; width?: number; height?: number }) {
  const rise = height - width / 2
  const pillar = 0.1
  return (
    <group position={position}>
      <mesh position={[-(width / 2 - pillar / 2), rise / 2, 0]} castShadow material={plaster}>
        <boxGeometry args={[pillar, rise, 0.22]} />
      </mesh>
      <mesh position={[width / 2 - pillar / 2, rise / 2, 0]} castShadow material={plaster}>
        <boxGeometry args={[pillar, rise, 0.22]} />
      </mesh>
      <mesh position={[0, rise, 0.02]} material={goldMat}>
        <torusGeometry args={[width / 2 - 0.02, 0.045, 8, 18, Math.PI]} />
      </mesh>
      <mesh position={[0, rise + 0.16, 0]} material={plaster}>
        <boxGeometry args={[width, 0.28, 0.22]} />
      </mesh>
    </group>
  )
}

function Minaret({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.15, 0]} receiveShadow material={paint('#e7d3a4')}>
        <cylinderGeometry args={[0.46, 0.5, 0.3, 8]} />
      </mesh>
      <mesh position={[0, 2.15, 0]} castShadow material={plaster}>
        <cylinderGeometry args={[0.26, 0.32, 3.7, 12]} />
      </mesh>
      <mesh position={[0, 2.7, 0]} material={goldMat}>
        <torusGeometry args={[0.34, 0.045, 8, 16]} />
      </mesh>
      <mesh position={[0, 4.15, 0]} castShadow material={plaster}>
        <cylinderGeometry args={[0.18, 0.22, 0.55, 10]} />
      </mesh>
      <mesh position={[0, 4.62, 0]} castShadow material={goldMat}>
        <coneGeometry args={[0.26, 0.62, 10]} />
      </mesh>
      <mesh position={[0, 5.02, 0]} material={goldMat}>
        <sphereGeometry args={[0.055, 8, 8]} />
      </mesh>
      <WindowPane position={[0, 2.4, 0.28]} size={[0.22, 0.42]} />
    </group>
  )
}

function Fountain() {
  const drops = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    const root = drops.current
    if (!root) return
    const t = clock.elapsedTime
    root.children.forEach((child, index) => {
      const cycle = (t * 0.7 + index * 0.16) % 1
      child.position.y = 0.2 + Math.sin(cycle * Math.PI) * 0.55
      const spread = 0.05 + cycle * 0.22
      child.position.x = Math.cos(index * 1.3) * spread
      child.position.z = Math.sin(index * 1.7) * spread
      child.scale.setScalar(0.7 + (1 - cycle) * 0.5)
    })
  })
  return (
    <group position={[0, 0, 1.35]}>
      <mesh position={[0, 0.14, 0]} receiveShadow material={paint('#f4e7cf')}>
        <cylinderGeometry args={[0.78, 0.88, 0.28, 8]} />
      </mesh>
      <mesh position={[0, 0.26, 0]} material={waterMat}>
        <cylinderGeometry args={[0.58, 0.58, 0.08, 16]} />
      </mesh>
      <mesh position={[0, 0.42, 0]} material={plaster}>
        <cylinderGeometry args={[0.12, 0.18, 0.28, 8]} />
      </mesh>
      <mesh position={[0, 0.58, 0]} material={goldMat}>
        <sphereGeometry args={[0.07, 8, 8]} />
      </mesh>
      <group ref={drops}>
        {Array.from({ length: 8 }, (_, index) => (
          <mesh key={index} material={waterMat}>
            <sphereGeometry args={[0.035, 6, 5]} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

/** Fountain, palms, and courtyard flowers. Stays up when the mosque GLB replaces the shell. */
export function MosqueCourtyard({ explore = false }: { explore?: boolean }) {
  return (
    <group>
      <Fountain />
      <FrontPath z={2.7} length={explore ? 2.2 : 2.6} width={1.15} />
      <PalmTree position={[-3.5, 0, -1.4]} scale={1.15} />
      <PalmTree position={[3.55, 0, -1.2]} scale={1.05} />
      <PalmTree position={[-3.3, 0, 2.1]} scale={0.9} />
      <PalmTree position={[3.4, 0, 2.2]} scale={0.95} />
      <FlowerBed
        items={[
          { position: [-2.2, 0, 1.7], color: '#ff5d8f' },
          { position: [-1.9, 0, 1.95], color: '#ffd23f' },
          { position: [-2.45, 0, 1.95], color: '#fffaf0' },
          { position: [2.15, 0, 1.7], color: '#ff8a3d' },
          { position: [2.5, 0, 1.95], color: '#d56bff' },
          { position: [1.85, 0, 1.95], color: '#ff5d8f' },
          { position: [-1.4, 0, 2.35], color: '#ffe566' },
          { position: [1.4, 0, 2.35], color: '#ff8a3d' },
        ]}
      />
      {explore ? (
        <>
          <pointLight position={[0, 3.4, -0.4]} intensity={0.7} distance={9} color="#ffe1a8" />
          {[-1.15, 1.15].map((x) => (
            <mesh key={x} position={[x, 1.55, -0.28]} material={paint('#ffe7a3', { emissive: '#ffcc66', emissiveIntensity: 0.55 })}>
              <sphereGeometry args={[0.08, 8, 8]} />
            </mesh>
          ))}
          <mesh position={[0, 0.05, -0.9]} material={paint('#c0392b')}>
            <boxGeometry args={[0.7, 0.03, 1.05]} />
          </mesh>
        </>
      ) : (
        <pointLight position={[0, 3.6, -1]} intensity={0.35} distance={7} color="#ffe1a8" />
      )}
    </group>
  )
}

export function MosqueBuilding({ explore = false }: { explore?: boolean }) {
  const floor = useMemo(() => makeMosqueFloor(), [])
  const dome = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#f6c94a',
        metalness: 0.74,
        roughness: 0.2,
        emissive: '#e39b12',
        emissiveIntensity: 0.28,
      }),
    [],
  )
  useEffect(() => () => {
    floor.dispose()
    dome.dispose()
  }, [floor, dome])
  useFrame(({ clock }) => {
    dome.emissiveIntensity = 0.22 + Math.sin(clock.elapsedTime * 1.15) * 0.08
  })

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.025, 0.15]} receiveShadow>
        <planeGeometry args={[6.8, 5.6]} />
        <meshStandardMaterial map={floor} roughness={0.82} />
      </mesh>

      <mesh position={[0, 0.08, -1.55]} receiveShadow material={paint('#f7f1e4')}>
        <boxGeometry args={[4.3, 0.12, 2.5]} />
      </mesh>
      <mesh position={[0, 1.15, -2.55]} castShadow receiveShadow material={plaster}>
        <boxGeometry args={[4.5, 2.2, 0.28]} />
      </mesh>
      <mesh position={[-2.15, 1.15, -1.55]} castShadow material={plaster}>
        <boxGeometry args={[0.22, 2.2, 2.3]} />
      </mesh>
      <mesh position={[2.15, 1.15, -1.55]} castShadow material={plaster}>
        <boxGeometry args={[0.22, 2.2, 2.3]} />
      </mesh>

      {[-1.15, 0, 1.15].map((x) => (
        <Arch key={x} position={[x, 0, -0.42]} />
      ))}
      <mesh position={[0, 2.15, -0.42]} castShadow material={plaster}>
        <boxGeometry args={[4.3, 0.28, 0.24]} />
      </mesh>

      <mesh position={[0, 0.04, -1.55]} receiveShadow material={paint('#1f8a6a')}>
        <boxGeometry args={[1.5, 0.04, 2.0]} />
      </mesh>
      <mesh position={[0, 0.06, -1.55]} material={paint('#c9a24a', { metalness: 0.4, roughness: 0.45 })}>
        <boxGeometry args={[1.62, 0.03, 2.12]} />
      </mesh>
      <mesh position={[0, 1.15, -2.38]} material={paint('#0e6b52')}>
        <boxGeometry args={[0.7, 1.3, 0.06]} />
      </mesh>
      <mesh position={[0, 1.7, -2.34]} material={goldMat}>
        <torusGeometry args={[0.32, 0.035, 8, 16, Math.PI]} />
      </mesh>

      <mesh position={[0, 2.45, -1.55]} castShadow material={plaster}>
        <cylinderGeometry args={[0.95, 1.15, 0.42, 16]} />
      </mesh>
      <mesh position={[0, 2.66, -1.55]} material={goldMat}>
        <torusGeometry args={[1.05, 0.05, 8, 20]} />
      </mesh>
      <mesh position={[0, 2.66, -1.55]} castShadow material={dome}>
        <sphereGeometry args={[1.22, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
      <group position={[0, 4.05, -1.55]}>
        <mesh material={goldMat}>
          <sphereGeometry args={[0.07, 8, 8]} />
        </mesh>
        <mesh position={[0.14, 0.2, 0]} rotation={[0, 0, -0.55]} material={goldMat}>
          <torusGeometry args={[0.16, 0.028, 8, 16]} />
        </mesh>
      </group>

      <Minaret position={[-2.55, 0, 0.85]} />
      <Minaret position={[2.55, 0, 0.85]} />

      <mesh position={[-3.15, 0.45, 0.2]} material={plaster}>
        <boxGeometry args={[0.16, 0.9, 4.2]} />
      </mesh>
      <mesh position={[3.15, 0.45, 0.2]} material={plaster}>
        <boxGeometry args={[0.16, 0.9, 4.2]} />
      </mesh>
      <Arch position={[0, 0, 2.55]} width={0.9} height={1.2} />

      <MosqueCourtyard explore={explore} />
    </group>
  )
}
