import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import type { Group } from 'three'
import { BlossomTree, Bush, FlowerBed, PineTree, RoundTree } from '../props'
import { grass, grassDark, grassLite, paint, soil, stone, wood, woodDark } from '../materials'
import { makeFootball } from '../textures'

export const YARD_SPOTS: Record<string, [number, number, number]> = {
  goal: [1.45, 0.85, 0.35],
  laundry: [-1.25, 1.15, -0.15],
  ball: [0.15, 0.35, 1.15],
}

function Goal() {
  const lines = [-0.45, -0.15, 0.15, 0.45]
  return (
    <group position={[1.45, 0, 0.35]}>
      <mesh position={[-0.7, 0.55, 0]} castShadow material={paint('#f7f7f7')}>
        <boxGeometry args={[0.06, 1.1, 0.06]} />
      </mesh>
      <mesh position={[0.7, 0.55, 0]} castShadow material={paint('#f7f7f7')}>
        <boxGeometry args={[0.06, 1.1, 0.06]} />
      </mesh>
      <mesh position={[0, 1.08, 0]} material={paint('#f7f7f7')}>
        <boxGeometry args={[1.5, 0.06, 0.06]} />
      </mesh>
      {lines.map((y) => (
        <mesh key={y} position={[0, 0.55 + y, 0]} material={paint('#ffffff', { opacity: 0.45, roughness: 0.4 })}>
          <boxGeometry args={[1.32, 0.015, 0.015]} />
        </mesh>
      ))}
      {[-0.45, -0.15, 0.15, 0.45].map((x) => (
        <mesh key={x} position={[x, 0.55, 0]} material={paint('#ffffff', { opacity: 0.45, roughness: 0.4 })}>
          <boxGeometry args={[0.015, 0.95, 0.015]} />
        </mesh>
      ))}
    </group>
  )
}

function Laundry() {
  const clothes = useRef<Group>(null)
  useFrame(({ clock }) => {
    const root = clothes.current
    if (!root) return
    root.children.forEach((child, index) => {
      child.rotation.z = Math.sin(clock.elapsedTime * 1.5 + index) * 0.12
    })
  })
  return (
    <group position={[-1.25, 0, -0.15]}>
      <mesh position={[-0.7, 0.7, 0]} material={woodDark}>
        <cylinderGeometry args={[0.04, 0.04, 1.4, 6]} />
      </mesh>
      <mesh position={[0.7, 0.7, 0]} material={woodDark}>
        <cylinderGeometry args={[0.04, 0.04, 1.4, 6]} />
      </mesh>
      <mesh position={[0, 1.35, 0]} material={paint('#d9d3cc')}>
        <boxGeometry args={[1.55, 0.03, 0.03]} />
      </mesh>
      <group ref={clothes}>
        {['#7eb6ff', '#ff8fab', '#ffe08a', '#b8f2c8', '#f7f7f7'].map((color, index) => (
          <mesh key={color} position={[-0.62 + index * 0.3, 1.08, 0]} material={paint(color)}>
            <boxGeometry args={[0.2, 0.4, 0.02]} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

function VeggiePatch({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]} receiveShadow material={soil}>
        <planeGeometry args={[1.5, 0.7]} />
      </mesh>
      {[-0.5, -0.25, 0, 0.25, 0.5].map((x, index) => (
        <group key={x} position={[x, 0, index % 2 === 0 ? -0.12 : 0.12]}>
          <mesh position={[0, 0.1, 0]} material={grassDark}>
            <coneGeometry args={[0.07, 0.16, 5]} />
          </mesh>
          <mesh position={[0, 0.16, 0]} material={paint(index % 2 === 0 ? '#e23d3d' : '#f08a2a')}>
            <sphereGeometry args={[0.045, 6, 5]} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

export function YardArea({ explore = false }: { explore?: boolean }) {
  const ball = useMemo(() => makeFootball(), [])
  useEffect(() => () => ball.dispose(), [ball])

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.1, 0.02, 0.25]} receiveShadow material={grass}>
        <circleGeometry args={[3.45, 28]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.35, 0.028, 0.45]} receiveShadow material={grassLite}>
        <circleGeometry args={[1.7, 20]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.4, 0.03, 0.5]} material={paint('#f7f7f7')}>
        <ringGeometry args={[1.15, 1.2, 24]} />
      </mesh>
      <mesh position={[0.4, 0.032, 0.15]} material={paint('#f7f7f7')}>
        <boxGeometry args={[2.3, 0.012, 0.04]} />
      </mesh>
      <mesh position={[0.4, 0.032, 0.95]} material={paint('#f7f7f7')}>
        <boxGeometry args={[2.3, 0.012, 0.04]} />
      </mesh>
      <mesh position={[-0.7, 0.032, 0.55]} material={paint('#f7f7f7')}>
        <boxGeometry args={[0.04, 0.012, 0.85]} />
      </mesh>
      <mesh position={[1.5, 0.032, 0.55]} material={paint('#f7f7f7')}>
        <boxGeometry args={[0.04, 0.012, 0.85]} />
      </mesh>

      <mesh position={[0, 0.7, -1.45]} castShadow material={paint('#f6d7b8')}>
        <boxGeometry args={[3.6, 1.45, 0.28]} />
      </mesh>
      <mesh position={[0, 1.5, -1.45]} material={paint('#e36a32')}>
        <boxGeometry args={[3.8, 0.16, 0.42]} />
      </mesh>
      <mesh position={[-1.55, 0.35, -1.15]} material={grassDark}>
        <boxGeometry args={[0.35, 0.55, 1.1]} />
      </mesh>
      <mesh position={[1.7, 0.28, -1.05]} material={grassDark}>
        <boxGeometry args={[1.15, 0.42, 0.32]} />
      </mesh>

      <Goal />
      <mesh position={[0.15, 0.16, 1.15]} castShadow>
        <sphereGeometry args={[0.16, 12, 10]} />
        <meshStandardMaterial map={ball} roughness={0.55} />
      </mesh>
      <mesh position={[-0.85, 0.12, 1.45]} castShadow>
        <sphereGeometry args={[0.12, 10, 8]} />
        <meshStandardMaterial map={ball} roughness={0.55} />
      </mesh>

      <Laundry />
      <VeggiePatch position={[-1.55, 0, 1.15]} />
      <VeggiePatch position={[1.85, 0, -0.55]} />

      <group position={[-0.2, 0, 1.85]}>
        <mesh position={[0, 0.42, 0]} castShadow material={wood}>
          <boxGeometry args={[1.05, 0.07, 0.6]} />
        </mesh>
        {[[-0.4, -0.22], [0.4, -0.22], [-0.4, 0.22], [0.4, 0.22]].map(([x, z]) => (
          <mesh key={`${x}-${z}`} position={[x!, 0.2, z!]} material={woodDark}>
            <boxGeometry args={[0.05, 0.4, 0.05]} />
          </mesh>
        ))}
      </group>
      <mesh position={[0.85, 0, 1.95]} rotation={[0, -0.5, 0]}>
        <mesh position={[0, 0.28, 0]} material={paint('#e0567a')}>
          <boxGeometry args={[0.32, 0.06, 0.32]} />
        </mesh>
        <mesh position={[0, 0.14, 0]} material={woodDark}>
          <boxGeometry args={[0.05, 0.28, 0.05]} />
        </mesh>
      </mesh>

      <mesh position={[1.55, 0.16, -0.85]} material={paint('#f0c419')}>
        <boxGeometry args={[0.28, 0.28, 0.28]} />
      </mesh>
      <mesh position={[1.85, 0.12, -0.55]} material={paint('#3d7dff')}>
        <boxGeometry args={[0.22, 0.22, 0.22]} />
      </mesh>
      <mesh position={[1.4, 0.1, -0.45]} material={paint('#e23d3d')}>
        <boxGeometry args={[0.18, 0.18, 0.18]} />
      </mesh>
      <mesh position={[-0.35, 0.08, -0.85]} rotation={[0, 0.4, Math.PI / 2]} material={paint('#3d7dff')}>
        <cylinderGeometry args={[0.035, 0.035, 0.55, 6]} />
      </mesh>
      <mesh position={[-0.05, 0.1, -0.72]} material={paint('#d7ecff', { roughness: 0.3, metalness: 0.1 })}>
        <sphereGeometry args={[0.08, 8, 6]} />
      </mesh>

      {[-1.1, -0.7, -0.3, 0.15, 0.55].map((x, index) => (
        <mesh key={x} position={[x, 0.04, -0.95]} rotation={[-Math.PI / 2, 0, 0.2]} material={stone}>
          <circleGeometry args={[index % 2 === 0 ? 0.12 : 0.09, 7]} />
        </mesh>
      ))}

      <RoundTree position={[-2.25, 0, 1.35]} scale={0.9} />
      <PineTree position={[2.35, 0, 1.25]} scale={0.85} />
      <BlossomTree position={[-2.15, 0, -0.85]} scale={0.75} />
      <Bush position={[2.05, 0.2, 1.35]} color="#3eaf4a" />
      <Bush position={[-0.4, 0.16, -1.15]} scale={0.75} color="#2f9a3a" />
      <FlowerBed
        items={[
          { position: [-1.8, 0, 1.7], color: '#ff5d8f' },
          { position: [-1.45, 0, 1.9], color: '#ffd23f' },
          { position: [-2.05, 0, 1.5], color: '#fffaf0' },
          { position: [1.15, 0, -0.95], color: '#ff8a3d' },
          { position: [0.8, 0, -0.75], color: '#d56bff' },
          { position: [-1.95, 0, -0.35], color: '#ff5d8f' },
          { position: [2.15, 0, 0.45], color: '#ffe566' },
          { position: [1.9, 0, 0.75], color: '#ff8fab' },
          { position: [-0.9, 0, 2.15], color: '#fffaf0' },
        ]}
      />
      {explore ? null : (
        <mesh position={[0, 0.02, 2.55]} receiveShadow material={stone}>
          <boxGeometry args={[0.7, 0.03, 1.1]} />
        </mesh>
      )}
    </group>
  )
}
