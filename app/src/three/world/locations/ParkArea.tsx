import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { Bench, BlossomTree, Bush, FlowerBed, FrontPath, PalmTree, PineTree, RoundTree } from '../props'
import { grass, grassDark, grassLite, paint, stone, waterMat, wood, woodDark } from '../materials'

export const PARK_SPOTS: Record<string, [number, number, number]> = {
  swing: [-1.35, 1.15, 0.55],
  swan: [0.85, 0.55, 1.15],
  bridge: [0.15, 0.55, 2.05],
}

function Gazebo() {
  const posts = [0, 1, 2, 3, 4, 5]
  return (
    <group position={[-0.2, 0, -0.85]}>
      <mesh position={[0, 0.06, 0]} receiveShadow material={paint('#e7c49a')}>
        <cylinderGeometry args={[1.15, 1.15, 0.1, 6]} />
      </mesh>
      {posts.map((i) => {
        const angle = (i / 6) * Math.PI * 2
        return (
          <mesh key={i} position={[Math.cos(angle) * 0.9, 0.7, Math.sin(angle) * 0.9]} material={paint('#fffaf2')}>
            <cylinderGeometry args={[0.05, 0.06, 1.2, 6]} />
          </mesh>
        )
      })}
      <mesh position={[0, 1.45, 0]} castShadow material={paint('#e36a32')}>
        <coneGeometry args={[1.35, 0.7, 6]} />
      </mesh>
      <mesh position={[0, 1.82, 0]} material={paint('#f6d34a', { metalness: 0.4, roughness: 0.35 })}>
        <sphereGeometry args={[0.08, 8, 8]} />
      </mesh>
    </group>
  )
}

function Swan({ position, yaw = 0 }: { position: [number, number, number]; yaw?: number }) {
  return (
    <group position={position} rotation={[0, yaw, 0]}>
      <mesh scale={[1.1, 0.7, 0.75]} castShadow material={paint('#fffdf8')}>
        <sphereGeometry args={[0.22, 10, 8]} />
      </mesh>
      <mesh position={[0.16, 0.22, 0]} rotation={[0, 0, -0.7]} material={paint('#fffdf8')}>
        <cylinderGeometry args={[0.035, 0.045, 0.32, 6]} />
      </mesh>
      <mesh position={[0.28, 0.36, 0]} material={paint('#fffdf8')}>
        <sphereGeometry args={[0.07, 8, 8]} />
      </mesh>
      <mesh position={[0.36, 0.34, 0]} rotation={[0, 0, Math.PI / 2]} material={paint('#f08a2a')}>
        <coneGeometry args={[0.03, 0.1, 6]} />
      </mesh>
    </group>
  )
}

function Swings() {
  const seats = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    const root = seats.current
    if (!root) return
    root.rotation.z = Math.sin(clock.elapsedTime * 1.3) * 0.18
  })
  return (
    <group position={[-1.45, 0, 0.45]}>
      <mesh position={[-0.55, 0.85, 0]} castShadow material={woodDark}>
        <boxGeometry args={[0.08, 1.7, 0.08]} />
      </mesh>
      <mesh position={[0.55, 0.85, 0]} castShadow material={woodDark}>
        <boxGeometry args={[0.08, 1.7, 0.08]} />
      </mesh>
      <mesh position={[0, 1.65, 0]} material={wood}>
        <boxGeometry args={[1.3, 0.08, 0.08]} />
      </mesh>
      <group ref={seats} position={[0, 1.65, 0]}>
        {[-0.22, 0.28].map((x) => (
          <group key={x} position={[x, -1.65, 0]}>
            <mesh position={[0, 1.15, 0]} material={paint('#c9b089')}>
              <boxGeometry args={[0.02, 0.9, 0.02]} />
            </mesh>
            <mesh position={[0, 0.68, 0]} castShadow material={paint('#e0567a')}>
              <boxGeometry args={[0.28, 0.05, 0.12]} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  )
}

function Slide() {
  return (
    <group position={[1.7, 0, -0.15]}>
      <mesh position={[-0.15, 0.55, -0.35]} castShadow material={paint('#3d7dff')}>
        <boxGeometry args={[0.45, 1.1, 0.45]} />
      </mesh>
      <mesh position={[-0.15, 1.12, -0.35]} material={paint('#f0c419')}>
        <boxGeometry args={[0.5, 0.06, 0.5]} />
      </mesh>
      <mesh position={[0.35, 0.42, 0.25]} rotation={[0.7, 0, 0]} material={paint('#f0c419')}>
        <boxGeometry args={[0.42, 0.06, 1.15]} />
      </mesh>
      <mesh position={[0.35, 0.5, 0.25]} rotation={[0.7, 0, 0]} material={paint('#e0567a')}>
        <boxGeometry args={[0.5, 0.04, 1.15]} />
      </mesh>
      {[-0.08, 0.08].map((x) => (
        <mesh key={x} position={[x, 0.22, -0.15]} material={paint('#f7f7f7')}>
          <boxGeometry args={[0.05, 0.4, 0.05]} />
        </mesh>
      ))}
    </group>
  )
}

function Seesaw() {
  const board = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    const root = board.current
    if (!root) return
    root.rotation.z = Math.sin(clock.elapsedTime * 1.15) * 0.22
  })
  return (
    <group position={[1.15, 0, 0.55]}>
      <mesh position={[0, 0.22, 0]} material={woodDark}>
        <boxGeometry args={[0.16, 0.28, 0.16]} />
      </mesh>
      <group ref={board} position={[0, 0.4, 0]}>
        <mesh castShadow material={paint('#f0c419')}>
          <boxGeometry args={[1.35, 0.06, 0.22]} />
        </mesh>
        <mesh position={[-0.58, 0.1, 0]} material={paint('#e0567a')}>
          <boxGeometry args={[0.2, 0.08, 0.2]} />
        </mesh>
        <mesh position={[0.58, 0.1, 0]} material={paint('#3d7dff')}>
          <boxGeometry args={[0.2, 0.08, 0.2]} />
        </mesh>
      </group>
    </group>
  )
}

function SwanPond() {
  return (
    <group position={[0.55, 0, 1.15]} rotation={[0, 0.35, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.035, 0]} receiveShadow material={stone}>
        <ringGeometry args={[1.05, 1.28, 7]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]} scale={[1.25, 0.82, 1]} material={waterMat}>
        <circleGeometry args={[1.02, 22]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0.7]} position={[0.95, 0.045, 0.28]} scale={[0.38, 0.95, 1]} material={waterMat}>
        <circleGeometry args={[0.46, 14]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[1.28, 0.05, 0.62]} material={waterMat}>
        <circleGeometry args={[0.24, 12]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-0.25, 0.055, 0.15]} material={grassLite}>
        <circleGeometry args={[0.16, 8]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0.4]} position={[0.35, 0.055, -0.2]} material={grassDark}>
        <circleGeometry args={[0.12, 8]} />
      </mesh>
      {[-0.7, -0.2, 0.55].map((x, index) => (
        <group key={x} position={[x, 0, -0.95]}>
          <mesh position={[0, 0.22, 0]} material={grassDark}>
            <cylinderGeometry args={[0.015, 0.02, 0.4, 5]} />
          </mesh>
          <mesh position={[0.04, 0.38, 0]} material={grassLite}>
            <coneGeometry args={[0.06, 0.16, 5]} />
          </mesh>
          <mesh position={[index === 1 ? 0.08 : 0, 0.46, 0]} material={paint('#c9a24a')}>
            <sphereGeometry args={[0.03, 6, 5]} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

const RIM_FLOWERS = [
  [-2.4, 0, -0.2],
  [-2.15, 0, 0.35],
  [-2.55, 0, 0.7],
  [2.35, 0, 0.4],
  [2.6, 0, 0.85],
  [2.2, 0, 1.15],
  [-0.9, 0, 2.55],
  [0.55, 0, 2.7],
  [1.15, 0, 2.45],
] as [number, number, number][]

export function ParkArea({ explore = false }: { explore?: boolean }) {
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.15, 0.02, 0.35]} receiveShadow material={grass}>
        <circleGeometry args={[3.55, 28]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-0.4, 0.025, -0.2]} receiveShadow material={grassLite}>
        <circleGeometry args={[1.35, 18]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[1.4, 0.025, 1.6]} receiveShadow material={grassDark}>
        <circleGeometry args={[1.05, 16]} />
      </mesh>
      <Gazebo />
      <SwanPond />
      <Swan position={[0.85, 0.28, 1.15]} />
      <Swan position={[0.2, 0.26, 1.45]} yaw={2.2} />
      <group position={[0.15, 0, 2.05]}>
        <mesh position={[0, 0.16, 0]} receiveShadow material={wood}>
          <boxGeometry args={[0.7, 0.08, 1.1]} />
        </mesh>
        <mesh position={[-0.32, 0.32, 0]} material={woodDark}>
          <boxGeometry args={[0.06, 0.28, 1.1]} />
        </mesh>
        <mesh position={[0.32, 0.32, 0]} material={woodDark}>
          <boxGeometry args={[0.06, 0.28, 1.1]} />
        </mesh>
      </group>
      <Swings />
      <Slide />
      <Seesaw />
      <mesh position={[-0.85, 0.04, 1.55]} rotation={[-Math.PI / 2, 0, 0.4]} material={paint('#e0567a', { roughness: 0.8 })}>
        <planeGeometry args={[0.7, 0.5]} />
      </mesh>
      <mesh position={[-0.7, 0.1, 1.45]} material={paint('#f0c419')}>
        <cylinderGeometry args={[0.08, 0.08, 0.06, 8]} />
      </mesh>
      {[-1.6, -1.1, -0.55, 0.1, 0.7, 1.3, 1.85].map((x, index) => (
        <mesh key={x} position={[x, 0.04, 0.15 + (index % 2) * 0.15]} rotation={[-Math.PI / 2, 0, 0]} material={stone}>
          <circleGeometry args={[0.11, 7]} />
        </mesh>
      ))}
      <Bench position={[1.15, 0, 1.85]} rotation={-0.4} />
      <Bench position={[-1.7, 0, 1.7]} rotation={0.5} />
      <RoundTree position={[-2.35, 0, -1.55]} scale={1.2} />
      <PineTree position={[2.25, 0, -1.65]} scale={1.15} />
      <BlossomTree position={[2.55, 0, 1.45]} scale={0.95} />
      <PalmTree position={[-2.2, 0, 1.85]} scale={0.85} />
      <RoundTree position={[-1.15, 0, -2.05]} scale={0.8} />
      <PineTree position={[0.85, 0, -1.95]} scale={0.75} />
      <BlossomTree position={[-2.55, 0, 0.15]} scale={0.7} />
      <Bush position={[-0.8, 0.2, -1.7]} />
      <Bush position={[1.1, 0.18, -1.55]} color="#2f9a3a" />
      <Bush position={[2.05, 0.16, 0.95]} scale={0.8} color="#46b84d" />
      <Bush position={[-1.85, 0.16, -0.55]} scale={0.7} />
      <FlowerBed
        items={[
          { position: [-0.4, 0, 2.3], color: '#ff5d8f' },
          { position: [0.0, 0, 2.45], color: '#ffd23f' },
          { position: [0.4, 0, 2.3], color: '#fffaf0' },
          { position: [1.6, 0, 0.85], color: '#ff8a3d' },
          { position: [1.9, 0, 0.6], color: '#d56bff' },
          { position: [-2.0, 0, 1.35], color: '#ff5d8f' },
          { position: [-1.7, 0, 1.1], color: '#ffe566' },
          ...RIM_FLOWERS.map((position, index) => ({
            position,
            color: ['#ff5d8f', '#ffd23f', '#fffaf0', '#ff8a3d', '#d56bff'][index % 5],
          })),
        ]}
      />
      <FrontPath z={2.55} length={explore ? 1.2 : 1.8} width={0.7} />
    </group>
  )
}
