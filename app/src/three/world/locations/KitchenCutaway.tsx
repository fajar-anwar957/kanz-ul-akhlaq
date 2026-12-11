import { useEffect, useMemo } from 'react'
import { FlowerBed, FrontPath } from '../props'
import { glassMat, paint, wood, woodDark } from '../materials'
import { makeKitchenFloor } from '../textures'

export const KITCHEN_SPOTS: Record<string, [number, number, number]> = {
  fridge: [1.25, 1.05, -0.55],
  table: [0.15, 0.75, 1.15],
  steam: [-0.35, 1.45, -0.85],
}

export function KitchenCutaway({ explore = false }: { explore?: boolean }) {
  const floor = useMemo(() => makeKitchenFloor(), [])
  useEffect(() => () => floor.dispose(), [floor])

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]} receiveShadow>
        <planeGeometry args={[3.6, 3.1]} />
        <meshStandardMaterial map={floor} roughness={0.8} />
      </mesh>
      <mesh position={[0, 1.15, -1.45]} castShadow receiveShadow material={paint('#fff6ea')}>
        <boxGeometry args={[3.6, 2.3, 0.16]} />
      </mesh>
      <mesh position={[-1.75, 1.15, 0]} castShadow material={paint('#f3e2c8')}>
        <boxGeometry args={[0.16, 2.3, 3.1]} />
      </mesh>
      <mesh position={[1.75, 1.15, 0]} castShadow material={paint('#f3e2c8')}>
        <boxGeometry args={[0.16, 2.3, 3.1]} />
      </mesh>
      <mesh position={[0, 2.35, -0.15]} castShadow material={paint('#e7a15a')}>
        <boxGeometry args={[3.9, 0.12, 3.5]} />
      </mesh>
      <mesh position={[0, 2.15, 1.35]} material={woodDark}>
        <boxGeometry args={[3.4, 0.1, 0.16]} />
      </mesh>

      <mesh position={[0, 0.48, -1.05]} castShadow material={wood}>
        <boxGeometry args={[3.15, 0.85, 0.55]} />
      </mesh>
      <mesh position={[0, 0.92, -1.05]} material={paint('#f7f3ee')}>
        <boxGeometry args={[3.2, 0.08, 0.62]} />
      </mesh>
      {[-1.05, -0.35, 0.35].map((x) => (
        <mesh key={x} position={[x, 1.55, -1.28]} material={paint('#f4d7a8')}>
          <boxGeometry args={[0.62, 0.55, 0.32]} />
        </mesh>
      ))}

      <mesh position={[1.25, 0.85, -0.55]} castShadow material={paint('#f7fafc')}>
        <boxGeometry args={[0.7, 1.55, 0.62]} />
      </mesh>
      <mesh position={[1.25, 0.95, -0.22]} material={paint('#d5dee8', { metalness: 0.25, roughness: 0.35 })}>
        <boxGeometry args={[0.62, 0.9, 0.04]} />
      </mesh>

      <mesh position={[-0.35, 0.55, -0.85]} material={paint('#4a5568', { metalness: 0.3, roughness: 0.4 })}>
        <boxGeometry args={[0.7, 0.12, 0.55]} />
      </mesh>
      <mesh position={[-0.5, 0.64, -0.85]} material={paint('#2c333d')}>
        <cylinderGeometry args={[0.1, 0.1, 0.06, 10]} />
      </mesh>
      <mesh position={[-0.15, 0.7, -0.85]} material={paint('#c4512c')}>
        <cylinderGeometry args={[0.12, 0.1, 0.1, 10]} />
      </mesh>
      <mesh position={[-0.15, 0.95, -0.85]} material={paint('#e8eef2', { opacity: 0.55, roughness: 0.2 })}>
        <sphereGeometry args={[0.08, 8, 6]} />
      </mesh>

      <mesh position={[-1.15, 0.55, -0.95]} material={paint('#9fd4ea', { roughness: 0.2, metalness: 0.15 })}>
        <boxGeometry args={[0.5, 0.12, 0.38]} />
      </mesh>
      <mesh position={[-1.15, 1.15, -1.32]} material={glassMat}>
        <boxGeometry args={[0.55, 0.45, 0.04]} />
      </mesh>

      <group position={[0.15, 0, 1.15]}>
        <mesh position={[0, 0.42, 0]} castShadow material={wood}>
          <boxGeometry args={[1.15, 0.08, 0.7]} />
        </mesh>
        {[[-0.45, -0.25], [0.45, -0.25], [-0.45, 0.25], [0.45, 0.25]].map(([x, z]) => (
          <mesh key={`${x}-${z}`} position={[x!, 0.2, z!]} material={woodDark}>
            <boxGeometry args={[0.06, 0.4, 0.06]} />
          </mesh>
        ))}
        <mesh position={[0, 0.48, 0]} material={paint('#fff')}>
          <cylinderGeometry args={[0.12, 0.12, 0.03, 10]} />
        </mesh>
      </group>

      <group position={[-0.85, 0, 1.55]} rotation={[0, 0.4, 0]}>
        <mesh position={[0, 0.28, 0]} material={wood}>
          <boxGeometry args={[0.38, 0.08, 0.38]} />
        </mesh>
        {[-0.14, 0.14].map((x) => (
          <mesh key={x} position={[x, 0.14, 0]} material={woodDark}>
            <boxGeometry args={[0.05, 0.28, 0.05]} />
          </mesh>
        ))}
      </group>

      <FlowerBed
        items={[
          { position: [1.55, 0, 1.7], color: '#ff5d8f' },
          { position: [1.9, 0, 1.45], color: '#ffd23f' },
          { position: [-1.7, 0, 1.65], color: '#fffaf0' },
        ]}
      />
      <FrontPath z={1.7} length={explore ? 1.5 : 2.3} width={0.85} />
      <pointLight position={[0, 1.8, -0.2]} intensity={explore ? 0.85 : 0.45} distance={6} color="#ffe0b0" />
    </group>
  )
}
