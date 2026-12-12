import type { MapPlaceId } from '../../data/mapPlaces'
import { useActiveTier } from '../quality'
import { ANCHORS, PLACE_ORDER, ROAD_ELLIPSE } from './layout'
import { paint } from './materials'
import { BlossomTree, Bush, FlowerBed, PalmTree, PineTree, RoundTree } from './props'

const PLOT: Record<MapPlaceId, { color: string; radius: number }> = {
  mosque: { color: '#efe6cf', radius: 4.15 },
  home: { color: '#d7f0c0', radius: 3.35 },
  school: { color: '#e7e3c4', radius: 4.05 },
  park: { color: '#8ed36a', radius: 3.9 },
  kitchen: { color: '#f3ddb8', radius: 2.55 },
  city: { color: '#d5e0ea', radius: 3.7 },
  yard: { color: '#b6e48a', radius: 3.7 },
  stories: { color: '#f8c4dc', radius: 2.35 },
}

const TREES: { kind: 'round' | 'palm' | 'pine' | 'blossom'; at: [number, number]; scale: number }[] = [
  { kind: 'palm', at: [-12.2, -6.4], scale: 1.25 },
  { kind: 'palm', at: [-5.2, -10.6], scale: 1.15 },
  { kind: 'round', at: [-2.6, -11.2], scale: 1.2 },
  { kind: 'blossom', at: [3.2, -10.8], scale: 1.15 },
  { kind: 'pine', at: [12.4, -5.8], scale: 1.25 },
  { kind: 'round', at: [5.6, -11.0], scale: 1.05 },
  { kind: 'pine', at: [-12.6, 3.4], scale: 1.3 },
  { kind: 'blossom', at: [-5.6, 4.6], scale: 1.05 },
  { kind: 'palm', at: [12.2, 3.8], scale: 1.2 },
  { kind: 'round', at: [4.8, 4.4], scale: 1.1 },
  { kind: 'blossom', at: [-1.2, 11.2], scale: 1.2 },
  { kind: 'round', at: [2.4, 11.6], scale: 1.15 },
  { kind: 'pine', at: [-3.4, 13.4], scale: 1.05 },
  { kind: 'palm', at: [3.6, 13.8], scale: 1.1 },
  { kind: 'round', at: [-14.6, -1.2], scale: 1.35 },
  { kind: 'blossom', at: [14.8, -1.4], scale: 1.3 },
  { kind: 'pine', at: [-14.2, 6.5], scale: 1.2 },
  { kind: 'palm', at: [14.4, 6.2], scale: 1.15 },
  { kind: 'round', at: [0.2, -14.2], scale: 1.35 },
  { kind: 'blossom', at: [-8.2, -13.6], scale: 1.15 },
  { kind: 'pine', at: [8.4, -13.4], scale: 1.2 },
  { kind: 'palm', at: [-4.2, -14.6], scale: 1.2 },
  { kind: 'round', at: [4.4, -14.4], scale: 1.15 },
  { kind: 'blossom', at: [-2.4, 17.2], scale: 1.15 },
  { kind: 'round', at: [2.6, 17.6], scale: 1.2 },
  { kind: 'pine', at: [-3.6, 21.5], scale: 1.15 },
  { kind: 'palm', at: [3.8, 22.2], scale: 1.1 },
  { kind: 'blossom', at: [-2.2, 26.4], scale: 1.05 },
  { kind: 'round', at: [2.4, 27.2], scale: 1.1 },
  { kind: 'pine', at: [0.2, 31.2], scale: 1.2 },
]

const BUSHES: { at: [number, number]; color: string; scale: number }[] = [
  { at: [-4.6, -6.2], color: '#2f9a3a', scale: 1.1 },
  { at: [4.4, -6.0], color: '#46b84d', scale: 1.05 },
  { at: [-4.8, 5.2], color: '#3eaf4a', scale: 0.95 },
  { at: [4.6, 5.0], color: '#2f9a3a', scale: 1 },
  { at: [-1.6, 9.6], color: '#46b84d', scale: 0.9 },
  { at: [1.8, 9.8], color: '#3eaf4a', scale: 0.85 },
  { at: [0.2, 12.4], color: '#2f9a3a', scale: 1.1 },
]

const BEDS: { at: [number, number, number]; color: string }[][] = [
  [
    { at: [-4.2, 0, -9.4], color: '#ff5d8f' },
    { at: [-3.7, 0, -9.8], color: '#ffd23f' },
    { at: [-4.6, 0, -9.9], color: '#fffaf0' },
    { at: [-3.3, 0, -9.2], color: '#ff8a3d' },
  ],
  [
    { at: [3.6, 0, -9.5], color: '#d56bff' },
    { at: [4.2, 0, -9.9], color: '#ff5d8f' },
    { at: [3.2, 0, -10.1], color: '#ffe566' },
    { at: [4.7, 0, -9.3], color: '#fffaf0' },
  ],
  [
    { at: [-0.4, 0, 9.2], color: '#ff5d8f' },
    { at: [0.3, 0, 9.6], color: '#ffd23f' },
    { at: [0.9, 0, 9.1], color: '#fffaf0' },
    { at: [-1.0, 0, 9.5], color: '#ff8a3d' },
    { at: [1.5, 0, 9.7], color: '#d56bff' },
  ],
  [
    { at: [-2.2, 0, 12.2], color: '#ff6b6b' },
    { at: [-1.4, 0, 12.6], color: '#ffe566' },
    { at: [1.2, 0, 12.4], color: '#ff5d8f' },
    { at: [2.1, 0, 12.8], color: '#fffaf0' },
  ],
  [
    { at: [-1.6, 0, 18.4], color: '#ff5d8f' },
    { at: [1.5, 0, 19.2], color: '#ffd23f' },
    { at: [-0.4, 0, 23.5], color: '#fffaf0' },
    { at: [1.8, 0, 24.2], color: '#d56bff' },
    { at: [-1.8, 0, 27.6], color: '#ff8a3d' },
    { at: [0.8, 0, 28.4], color: '#ffe566' },
  ],
  [
    { at: [-11.4, 0, -2.2], color: '#ffd23f' },
    { at: [-11.8, 0, -1.5], color: '#ff5d8f' },
    { at: [-11.2, 0, -0.8], color: '#fffaf0' },
  ],
  [
    { at: [11.5, 0, -2.4], color: '#d56bff' },
    { at: [11.9, 0, -1.6], color: '#ff8a3d' },
    { at: [11.3, 0, -0.9], color: '#ffe566' },
  ],
]

function Tree({ kind, at, scale }: (typeof TREES)[number]) {
  const position: [number, number, number] = [at[0], 0, at[1]]
  if (kind === 'palm') return <PalmTree position={position} scale={scale} />
  if (kind === 'pine') return <PineTree position={position} scale={scale} />
  if (kind === 'blossom') return <BlossomTree position={position} scale={scale} />
  return <RoundTree position={position} scale={scale} />
}

function ApproachPaths() {
  const { rx, rz, cz } = ROAD_ELLIPSE
  return (
    <group>
      {PLACE_ORDER.map((id) => {
        const anchor = ANCHORS[id]
        const dx = anchor.x
        const dz = anchor.z - cz
        const len = Math.hypot(dx, dz) || 1
        const ux = dx / len
        const uz = dz / len
        const road = 1 / Math.sqrt((ux * ux) / (rx * rx) + (uz * uz) / (rz * rz))
        const start = road + 1.15
        const end = len - 2.05
        if (end - start < 0.8) return null
        const x1 = ux * start
        const z1 = cz + uz * start
        const x2 = ux * end
        const z2 = cz + uz * end
        const span = Math.hypot(x2 - x1, z2 - z1)
        const rot = Math.atan2(x2 - x1, z2 - z1)
        return (
          <group key={id} position={[(x1 + x2) / 2, 0.045, (z1 + z2) / 2]} rotation={[0, rot, 0]}>
            <mesh receiveShadow material={paint('#f3d7aa', { roughness: 0.94 })}>
              <boxGeometry args={[0.92, 0.035, span]} />
            </mesh>
            <mesh position={[-0.5, 0.002, 0]} material={paint('#e2b888')}>
              <boxGeometry args={[0.07, 0.02, span]} />
            </mesh>
            <mesh position={[0.5, 0.002, 0]} material={paint('#e2b888')}>
              <boxGeometry args={[0.07, 0.02, span]} />
            </mesh>
          </group>
        )
      })}
    </group>
  )
}

export function HubDressing() {
  const low = useActiveTier() === 'low'
  return (
    <group>
      {PLACE_ORDER.map((id) => {
        const anchor = ANCHORS[id]
        const plot = PLOT[id]
        return (
          <mesh
            key={id}
            rotation={[-Math.PI / 2, 0, 0]}
            position={[anchor.x, 0.006, anchor.z]}
            receiveShadow
            material={paint(plot.color, { roughness: 1 })}
          >
            <circleGeometry args={[plot.radius, 22]} />
          </mesh>
        )
      })}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0.25]} receiveShadow material={paint('#f6ead2', { roughness: 0.9 })}>
        <circleGeometry args={[1.45, 20]} />
      </mesh>
      <ApproachPaths />
      {TREES.map((tree) => (
        <Tree key={`${tree.kind}-${tree.at[0]}-${tree.at[1]}`} {...tree} />
      ))}
      {BUSHES.map((bush) => (
        <Bush key={`${bush.at[0]}-${bush.at[1]}`} position={[bush.at[0], 0.2, bush.at[1]]} color={bush.color} scale={bush.scale} />
      ))}
      {BEDS.map((items, index) => (
        <FlowerBed
          key={index}
          sway={!low}
          items={items.map((item) => ({ position: item.at, color: item.color }))}
        />
      ))}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.032, 21.5]} receiveShadow material={paint('#f3d7aa', { roughness: 0.95 })}>
        <planeGeometry args={[1.05, 18]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0.2]} position={[0, 0.03, 12.2]} receiveShadow material={paint('#e7c49a', { roughness: 0.95 })}>
        <planeGeometry args={[1.15, 3.4]} />
      </mesh>
      <mesh position={[0, 0.05, 14.2]} material={paint('#f7f1e4', { roughness: 0.85 })}>
        <cylinderGeometry args={[0.7, 0.78, 0.1, 8]} />
      </mesh>
    </group>
  )
}
