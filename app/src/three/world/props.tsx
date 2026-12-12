import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useActiveTier } from '../quality'
import { hubCameraBusy } from './cameraBusy'
import { glassMat, goldMat, leafDark, leafLite, leafMid, paint, plaster, waterMat, wood, woodDark } from './materials'

type Vec3 = [number, number, number]

export function Block({
  position,
  size,
  color,
  roughness = 0.8,
  metalness = 0.02,
  cast = false,
  receive = false,
  radius = 0,
}: {
  position: Vec3
  size: Vec3
  color: string
  roughness?: number
  metalness?: number
  cast?: boolean
  receive?: boolean
  radius?: number
}) {
  const material = paint(color, { roughness, metalness })
  if (radius > 0) {
    return (
      <mesh position={position} castShadow={cast} receiveShadow={receive} material={material}>
        <boxGeometry args={size} />
      </mesh>
    )
  }
  return (
    <mesh position={position} castShadow={cast} receiveShadow={receive} material={material}>
      <boxGeometry args={size} />
    </mesh>
  )
}

export function WindowPane({ position, size = [0.55, 0.7] }: { position: Vec3; size?: [number, number] }) {
  const [w, h] = size
  return (
    <group position={position}>
      <mesh material={paint('#fffaf2', { roughness: 0.5 })}>
        <boxGeometry args={[w + 0.1, h + 0.1, 0.06]} />
      </mesh>
      <mesh position={[0, 0, 0.02]} material={glassMat}>
        <boxGeometry args={[w, h, 0.04]} />
      </mesh>
      <mesh position={[0, 0, 0.045]} material={paint('#fffaf2')}>
        <boxGeometry args={[0.035, h, 0.02]} />
      </mesh>
      <mesh position={[0, 0, 0.045]} material={paint('#fffaf2')}>
        <boxGeometry args={[w, 0.035, 0.02]} />
      </mesh>
    </group>
  )
}

export function Door({ position, color = '#8d3d3d' }: { position: Vec3; color?: string }) {
  return (
    <group position={position}>
      <mesh castShadow material={paint(color, { roughness: 0.62 })}>
        <boxGeometry args={[0.62, 1.15, 0.08]} />
      </mesh>
      <mesh position={[0.18, 0, 0.05]} material={goldMat}>
        <sphereGeometry args={[0.045, 8, 8]} />
      </mesh>
      <mesh position={[0, 0.62, 0]} material={paint('#f4e2c0')}>
        <boxGeometry args={[0.72, 0.08, 0.1]} />
      </mesh>
    </group>
  )
}

export function GableRoof({
  width,
  depth,
  height,
  color,
}: {
  width: number
  depth: number
  height: number
  color: string
}) {
  const geom = useMemo(() => {
    const hw = width / 2
    const hd = depth / 2
    const positions = new Float32Array([
      -hw, 0, -hd, hw, 0, -hd, hw, 0, hd, -hw, 0, hd, 0, height, -hd, 0, height, hd,
    ])
    const indices = [0, 4, 1, 3, 2, 5, 0, 3, 5, 0, 5, 4, 1, 4, 5, 1, 5, 2]
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
  }, [width, depth, height])

  useEffect(() => () => geom.dispose(), [geom])

  return (
    <group>
      <mesh geometry={geom} castShadow material={paint(color, { roughness: 0.74, side: THREE.DoubleSide })} />
      <mesh position={[0, height * 0.55, 0]} material={paint('#c4512c', { roughness: 0.7 })}>
        <boxGeometry args={[0.12, 0.08, depth * 0.92]} />
      </mesh>
    </group>
  )
}

export function RoundTree({ position, scale = 1 }: { position: Vec3; scale?: number }) {
  return (
    <group position={position} scale={scale}>
      <mesh position={[0, 0.45, 0]} castShadow material={woodDark}>
        <cylinderGeometry args={[0.09, 0.13, 0.9, 6]} />
      </mesh>
      <mesh position={[0, 1.15, 0]} castShadow material={leafMid}>
        <sphereGeometry args={[0.55, 8, 6]} />
      </mesh>
      <mesh position={[0.28, 1.0, 0.12]} castShadow material={leafDark}>
        <sphereGeometry args={[0.38, 7, 6]} />
      </mesh>
      <mesh position={[-0.22, 1.22, -0.08]} castShadow material={leafLite}>
        <sphereGeometry args={[0.36, 7, 6]} />
      </mesh>
    </group>
  )
}

export function PalmTree({ position, scale = 1 }: { position: Vec3; scale?: number }) {
  const fronds = [0, 1, 2, 3, 4, 5]
  return (
    <group position={position} scale={scale}>
      <mesh position={[0.05, 0.9, 0]} rotation={[0, 0, 0.08]} castShadow material={wood}>
        <cylinderGeometry args={[0.07, 0.11, 1.8, 6]} />
      </mesh>
      {fronds.map((i) => (
        <mesh
          key={i}
          position={[Math.cos((i / 6) * Math.PI * 2) * 0.35, 1.85, Math.sin((i / 6) * Math.PI * 2) * 0.35]}
          rotation={[0.9, (i / 6) * Math.PI * 2, 0]}
          material={leafDark}
        >
          <boxGeometry args={[0.16, 0.05, 0.85]} />
        </mesh>
      ))}
      <mesh position={[0, 1.82, 0]} material={leafLite}>
        <sphereGeometry args={[0.16, 6, 5]} />
      </mesh>
    </group>
  )
}

export function PineTree({ position, scale = 1 }: { position: Vec3; scale?: number }) {
  return (
    <group position={position} scale={scale}>
      <mesh position={[0, 0.45, 0]} castShadow material={woodDark}>
        <cylinderGeometry args={[0.08, 0.12, 0.9, 6]} />
      </mesh>
      <mesh position={[0, 1.05, 0]} castShadow material={leafDark}>
        <coneGeometry args={[0.55, 0.7, 7]} />
      </mesh>
      <mesh position={[0, 1.45, 0]} castShadow material={leafMid}>
        <coneGeometry args={[0.4, 0.58, 7]} />
      </mesh>
      <mesh position={[0, 1.8, 0]} castShadow material={leafLite}>
        <coneGeometry args={[0.26, 0.48, 7]} />
      </mesh>
    </group>
  )
}

export function BlossomTree({ position, scale = 1 }: { position: Vec3; scale?: number }) {
  const blossom = paint('#ff8fab', { roughness: 0.62 })
  const blossomLite = paint('#fffaf0', { roughness: 0.6 })
  return (
    <group position={position} scale={scale}>
      <mesh position={[0, 0.42, 0]} castShadow material={woodDark}>
        <cylinderGeometry args={[0.08, 0.12, 0.84, 6]} />
      </mesh>
      <mesh position={[0, 1.1, 0]} castShadow material={leafMid}>
        <sphereGeometry args={[0.48, 8, 6]} />
      </mesh>
      <mesh position={[0.22, 1.22, 0.08]} material={blossom}>
        <sphereGeometry args={[0.1, 6, 5]} />
      </mesh>
      <mesh position={[-0.18, 1.18, -0.06]} material={blossomLite}>
        <sphereGeometry args={[0.09, 6, 5]} />
      </mesh>
      <mesh position={[0.05, 1.32, -0.12]} material={blossom}>
        <sphereGeometry args={[0.08, 6, 5]} />
      </mesh>
      <mesh position={[-0.08, 0.95, 0.2]} material={blossomLite}>
        <sphereGeometry args={[0.07, 6, 5]} />
      </mesh>
    </group>
  )
}

export function Bush({ position, color = '#3eaf4a', scale = 1 }: { position: Vec3; color?: string; scale?: number }) {
  return (
    <mesh position={position} scale={scale} castShadow material={paint(color, { flat: true, roughness: 0.85 })}>
      <sphereGeometry args={[0.28, 7, 5]} />
    </mesh>
  )
}

const FLOWER_COLORS = ['#ff5d8f', '#ffd23f', '#ff8a3d', '#fffaf0', '#d56bff', '#ff6b6b']

export function FlowerBed({
  items,
  sway = true,
}: {
  items: { position: Vec3; color?: string }[]
  sway?: boolean
}) {
  const ref = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    if (!sway) return
    // Skip while hub camera is zooming/orbiting — cheap but adds up across beds.
    if (hubCameraBusy.current) return
    const t = clock.elapsedTime
    const root = ref.current
    if (!root) return
    const kids = root.children
    for (let index = 0; index < kids.length; index += 1) {
      const child = kids[index]
      if (child) child.rotation.z = Math.sin(t * 1.35 + index * 0.8) * 0.08
    }
  })
  return (
    <group ref={ref}>
      {items.map((item, index) => (
        <group key={index} position={item.position}>
          <mesh position={[0, 0.16, 0]} material={leafDark}>
            <cylinderGeometry args={[0.012, 0.02, 0.32, 5]} />
          </mesh>
          <mesh position={[0, 0.34, 0]} material={paint(item.color ?? FLOWER_COLORS[index % FLOWER_COLORS.length])}>
            <sphereGeometry args={[0.09, 7, 6]} />
          </mesh>
          <mesh position={[0, 0.34, 0.02]} material={paint('#ffe566')}>
            <sphereGeometry args={[0.035, 6, 5]} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

export function Bench({ position, rotation = 0 }: { position: Vec3; rotation?: number }) {
  return (
    <group position={position} rotation={[0, rotation, 0]}>
      <mesh position={[-0.38, 0.22, 0]} material={woodDark}>
        <boxGeometry args={[0.08, 0.44, 0.08]} />
      </mesh>
      <mesh position={[0.38, 0.22, 0]} material={woodDark}>
        <boxGeometry args={[0.08, 0.44, 0.08]} />
      </mesh>
      <mesh position={[0, 0.42, 0]} castShadow material={wood}>
        <boxGeometry args={[0.95, 0.07, 0.32]} />
      </mesh>
      <mesh position={[0, 0.62, -0.13]} material={wood}>
        <boxGeometry args={[0.95, 0.28, 0.06]} />
      </mesh>
    </group>
  )
}

type TreeInstance = { position: Vec3; scale?: number }
type LampInstance = { position: Vec3 }

/** Instanced round trees (trunk + foliage) for hub props. */
export function InstancedRoundTrees({ trees }: { trees: TreeInstance[] }) {
  const trunkRef = useRef<THREE.InstancedMesh>(null)
  const foliageRef = useRef<THREE.InstancedMesh>(null)
  const _mat = useMemo(() => new THREE.Matrix4(), [])
  const _pos = useMemo(() => new THREE.Vector3(), [])
  const _quat = useMemo(() => new THREE.Quaternion(), [])
  const _scale = useMemo(() => new THREE.Vector3(), [])
  useEffect(() => {
    const trunk = trunkRef.current
    const foliage = foliageRef.current
    if (!trunk || !foliage) return
    trees.forEach((tree, index) => {
      const s = tree.scale ?? 1
      _pos.set(tree.position[0], 0.45 * s, tree.position[2])
      _scale.set(1 * s, 1 * s, 1 * s)
      _mat.compose(_pos, _quat, _scale)
      trunk.setMatrixAt(index, _mat)
      _pos.set(tree.position[0], 1.15 * s, tree.position[2])
      _scale.set(s, s, s)
      _mat.compose(_pos, _quat, _scale)
      foliage.setMatrixAt(index, _mat)
    })
    trunk.instanceMatrix.needsUpdate = true
    foliage.instanceMatrix.needsUpdate = true
  }, [trees, _mat, _pos, _quat, _scale])

  if (!trees.length) return null
  return (
    <group>
      <instancedMesh ref={trunkRef} args={[undefined, undefined, trees.length]} castShadow receiveShadow material={woodDark}>
        <cylinderGeometry args={[0.09, 0.13, 0.9, 6]} />
      </instancedMesh>
      <instancedMesh ref={foliageRef} args={[undefined, undefined, trees.length]} castShadow material={leafMid}>
        <sphereGeometry args={[0.55, 8, 6]} />
      </instancedMesh>
    </group>
  )
}

export function InstancedLampPosts({ lamps }: { lamps: LampInstance[] }) {
  const poleRef = useRef<THREE.InstancedMesh>(null)
  const bulbRef = useRef<THREE.InstancedMesh>(null)
  const _mat = useMemo(() => new THREE.Matrix4(), [])
  const _pos = useMemo(() => new THREE.Vector3(), [])
  const _quat = useMemo(() => new THREE.Quaternion(), [])
  const _scale = useMemo(() => new THREE.Vector3(1, 1, 1), [])
  const poleMat = useMemo(() => paint('#3d4a5c', { metalness: 0.35, roughness: 0.4 }), [])
  const bulbMat = useMemo(
    () => paint('#ffe9a8', { emissive: '#ffd36a', emissiveIntensity: 0.45, roughness: 0.35 }),
    [],
  )

  useEffect(() => {
    const pole = poleRef.current
    const bulb = bulbRef.current
    if (!pole || !bulb) return
    lamps.forEach((lamp, index) => {
      _pos.set(lamp.position[0], 0.7, lamp.position[2])
      _mat.compose(_pos, _quat, _scale)
      pole.setMatrixAt(index, _mat)
      _pos.set(lamp.position[0], 1.45, lamp.position[2])
      _mat.compose(_pos, _quat, _scale)
      bulb.setMatrixAt(index, _mat)
    })
    pole.instanceMatrix.needsUpdate = true
    bulb.instanceMatrix.needsUpdate = true
  }, [lamps, _mat, _pos, _quat, _scale])

  if (!lamps.length) return null
  return (
    <group>
      <instancedMesh ref={poleRef} args={[undefined, undefined, lamps.length]} material={poleMat}>
        <cylinderGeometry args={[0.04, 0.05, 1.4, 6]} />
      </instancedMesh>
      <instancedMesh ref={bulbRef} args={[undefined, undefined, lamps.length]} material={bulbMat}>
        <sphereGeometry args={[0.12, 8, 8]} />
      </instancedMesh>
    </group>
  )
}

export function LampPost({ position }: { position: Vec3 }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.7, 0]} material={paint('#3d4a5c', { metalness: 0.35, roughness: 0.4 })}>
        <cylinderGeometry args={[0.04, 0.05, 1.4, 6]} />
      </mesh>
      <mesh position={[0, 1.45, 0]} material={paint('#ffe9a8', { emissive: '#ffd36a', emissiveIntensity: 0.45, roughness: 0.35 })}>
        <sphereGeometry args={[0.12, 8, 8]} />
      </mesh>
      <mesh position={[0, 1.45, 0]} material={paint('#35506a', { metalness: 0.4, roughness: 0.35 })}>
        <cylinderGeometry args={[0.16, 0.12, 0.08, 8]} />
      </mesh>
    </group>
  )
}

export function FrontPath({ length = 2.8, z = 1.35, width = 0.9 }: { length?: number; z?: number; width?: number }) {
  return (
    <group>
      <mesh position={[0, 0.028, z + length / 2]} receiveShadow material={paint('#efd3a4', { roughness: 0.94 })}>
        <boxGeometry args={[width, 0.03, length]} />
      </mesh>
      <mesh position={[-(width / 2 + 0.06), 0.03, z + length / 2]} material={paint('#d9b888')}>
        <boxGeometry args={[0.08, 0.035, length]} />
      </mesh>
      <mesh position={[width / 2 + 0.06, 0.03, z + length / 2]} material={paint('#d9b888')}>
        <boxGeometry args={[0.08, 0.035, length]} />
      </mesh>
    </group>
  )
}

export function Ribbon({
  points,
  width,
  y,
  color,
  closed = false,
}: {
  points: Vec3[]
  width: number
  y: number
  color: string
  closed?: boolean
}) {
  const geom = useMemo(() => buildRibbon(points, width, y, closed), [points, width, y, closed])
  useEffect(() => () => geom.dispose(), [geom])
  return (
    <mesh geometry={geom} receiveShadow renderOrder={1} material={paint(color, { roughness: 0.9, side: THREE.DoubleSide })} />
  )
}

export function RoadDashes({ points }: { points: Vec3[] }) {
  const dashes = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3(
      points.map((point) => new THREE.Vector3(point[0], 0, point[2])),
      true,
    )
    const list: { pos: Vec3; rot: number }[] = []
    for (let i = 0; i < 26; i += 1) {
      const t = i / 26
      const point = curve.getPointAt(t)
      const tangent = curve.getTangentAt(t)
      list.push({ pos: [point.x, 0.05, point.z], rot: Math.atan2(tangent.x, tangent.z) })
    }
    return list
  }, [points])
  return (
    <group>
      {dashes.map((dash, index) => (
        <mesh key={index} position={dash.pos} rotation={[-Math.PI / 2, 0, dash.rot]} material={paint('#f6d34a')}>
          <planeGeometry args={[0.55, 0.09]} />
        </mesh>
      ))}
    </group>
  )
}

function buildRibbon(points: Vec3[], width: number, y: number, closed: boolean): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(
    points.map((point) => new THREE.Vector3(point[0], 0, point[2])),
    closed,
    'catmullrom',
    0.28,
  )
  const sampled = curve.getPoints(closed ? 80 : 20)
  const positions: number[] = []
  const up = new THREE.Vector3(0, 1, 0)
  for (let i = 0; i < sampled.length; i += 1) {
    const prev = sampled[(i - 1 + sampled.length) % sampled.length]!
    const next = sampled[(i + 1) % sampled.length]!
    const dir = new THREE.Vector3().subVectors(next, prev)
    dir.y = 0
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1)
    dir.normalize()
    const side = new THREE.Vector3().crossVectors(up, dir).normalize().multiplyScalar(width / 2)
    const point = sampled[i]!
    positions.push(point.x + side.x, y, point.z + side.z, point.x - side.x, y, point.z - side.z)
  }
  const indices: number[] = []
  const count = sampled.length
  const segments = closed ? count : count - 1
  for (let i = 0; i < segments; i += 1) {
    const i0 = i * 2
    const i1 = i * 2 + 1
    const j = ((i + 1) % count) * 2
    indices.push(i0, j, i1, i1, j, j + 1)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

export function SkyDome() {
  const geom = useMemo(() => {
    // Large enough that the overview camera stays inside the dome.
    const geometry = new THREE.SphereGeometry(640, 32, 20)
    const colors: number[] = []
    const position = geometry.attributes.position
    if (!position) return geometry
    const top = new THREE.Color('#7ec8ff')
    const mid = new THREE.Color('#c5e7ff')
    const horizon = new THREE.Color('#e7f6cf')
    for (let i = 0; i < position.count; i += 1) {
      const y = position.getY(i)
      const t = THREE.MathUtils.clamp((y + 24) / 200, 0, 1)
      const color = horizon.clone().lerp(mid, Math.min(1, t * 1.35)).lerp(top, Math.max(0, t - 0.28))
      colors.push(color.r, color.g, color.b)
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    return geometry
  }, [])
  useEffect(() => () => geom.dispose(), [geom])
  return (
    <mesh geometry={geom} frustumCulled={false}>
      <meshBasicMaterial side={THREE.BackSide} vertexColors fog={false} />
    </mesh>
  )
}

const LAWN_PATCHES: { at: [number, number]; radius: number; color: string }[] = [
  { at: [-6.2, 5.6], radius: 2.6, color: '#6fbf55' },
  { at: [5.4, 5.8], radius: 2.4, color: '#8ed36a' },
  { at: [0.2, 9.4], radius: 3.2, color: '#7ec85f' },
  { at: [-10.4, -4.2], radius: 2.5, color: '#4f9e40' },
  { at: [10.6, -3.6], radius: 2.7, color: '#63b44c' },
  { at: [-1.2, -10.6], radius: 2.4, color: '#9ad67a' },
  { at: [4.8, -10.2], radius: 2.2, color: '#58a844' },
  { at: [0, 16.5], radius: 3.4, color: '#8ed36a' },
  { at: [-3.2, 22], radius: 2.4, color: '#6fbf55' },
  { at: [3.4, 24], radius: 2.6, color: '#7dcc62' },
  { at: [0.4, 29], radius: 2.8, color: '#5aaa48' },
  { at: [-14.2, 1.2], radius: 2.4, color: '#7dcc62' },
  { at: [14.4, 0.4], radius: 2.3, color: '#4e9a3e' },
]

/** Trees just outside the lots so the meadow reads as a park, not a bare disc. */
const MEADOW_RIM: { kind: 'round' | 'pine' | 'palm'; at: [number, number]; scale: number }[] = [
  { kind: 'pine', at: [-30, -8], scale: 1.45 },
  { kind: 'palm', at: [-24, -18], scale: 1.35 },
  { kind: 'round', at: [-12, -24], scale: 1.4 },
  { kind: 'palm', at: [0.4, -28], scale: 1.3 },
  { kind: 'round', at: [14, -22], scale: 1.4 },
  { kind: 'pine', at: [26, -12], scale: 1.5 },
  { kind: 'palm', at: [32, -2], scale: 1.35 },
  { kind: 'round', at: [30, 12], scale: 1.4 },
  { kind: 'pine', at: [20, 22], scale: 1.35 },
  { kind: 'palm', at: [8, 30], scale: 1.25 },
  { kind: 'round', at: [-8, 32], scale: 1.35 },
  { kind: 'pine', at: [-22, 20], scale: 1.45 },
  { kind: 'palm', at: [-32, 8], scale: 1.3 },
  { kind: 'round', at: [-36, -2], scale: 1.5 },
  { kind: 'pine', at: [36, 4], scale: 1.4 },
  { kind: 'round', at: [4, 38], scale: 1.2 },
]

export function GrassCarpet() {
  const tier = useActiveTier()
  const lite = tier !== 'high'
  const segs = lite ? 16 : 28
  const patches = lite ? LAWN_PATCHES.slice(0, 4) : LAWN_PATCHES
  const rim = lite ? MEADOW_RIM.slice(0, 6) : MEADOW_RIM

  return (
    <group>
      {/* Fills the camera footprint so the neighbourhood is not a disc floating in sky. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.09, 2]} receiveShadow={!lite} material={paint('#2f7a32', { roughness: 1 })}>
        <planeGeometry args={[80, 80]} />
      </mesh>
      {!lite ? (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.06, 4]} receiveShadow material={paint('#3c8c36', { roughness: 1 })}>
          <circleGeometry args={[150, 32]} />
        </mesh>
      ) : null}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.045, 6]} receiveShadow={!lite} material={paint('#46943c', { roughness: 1 })}>
        <circleGeometry args={[lite ? 64 : 78, segs]} />
      </mesh>
      {!lite ? (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.03, 8]} receiveShadow material={paint('#3f8f38', { roughness: 1 })}>
          <circleGeometry args={[46, 28]} />
        </mesh>
      ) : null}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -0.2]} receiveShadow={!lite} material={paint('#5aaa48', { roughness: 0.98 })}>
        <circleGeometry args={[22, lite ? 20 : 40]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.014, 0.2]} receiveShadow={!lite} material={paint('#c6ef96', { roughness: 0.92 })}>
        <circleGeometry args={[3.15, lite ? 16 : 28]} />
      </mesh>
      {patches.map((patch) => (
        <mesh
          key={`${patch.at[0]}-${patch.at[1]}`}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[patch.at[0], 0.008, patch.at[1]]}
          receiveShadow={!lite}
          material={paint(patch.color, { roughness: 1 })}
        >
          <circleGeometry args={[patch.radius, lite ? 10 : 18]} />
        </mesh>
      ))}
      {(lite
        ? [
            [-9.5, -13.2, 2.4],
            [9.2, -12.8, 2.2],
            [0.2, 26.5, 2.6],
          ]
        : [
            [-9.5, -13.2, 2.4],
            [9.2, -12.8, 2.2],
            [-6.2, 18.5, 2.3],
            [6.4, 20.2, 2.2],
            [0.2, 26.5, 2.6],
          ]
      ).map((hill, index) => (
        <mesh
          key={index}
          position={[hill[0]!, -0.4, hill[1]!]}
          scale={[hill[2]!, 0.42, hill[2]! * 0.72]}
          receiveShadow={!lite}
          material={paint(index % 2 === 0 ? '#6fbf55' : '#4c9a3c', { roughness: 1 })}
        >
          <sphereGeometry args={[1, lite ? 8 : 12, lite ? 6 : 8]} />
        </mesh>
      ))}
      {rim.map((tree) => {
        const position: Vec3 = [tree.at[0], 0, tree.at[1]]
        if (tree.kind === 'palm') return <PalmTree key={`${tree.at[0]}-${tree.at[1]}`} position={position} scale={tree.scale} />
        if (tree.kind === 'pine') return <PineTree key={`${tree.at[0]}-${tree.at[1]}`} position={position} scale={tree.scale} />
        return <RoundTree key={`${tree.at[0]}-${tree.at[1]}`} position={position} scale={tree.scale} />
      })}
    </group>
  )
}

export { plaster }
