import { Door, FlowerBed, FrontPath, GableRoof, RoundTree, WindowPane } from '../props'
import { paint, plasterWarm } from '../materials'

export const HOME_SPOTS: Record<string, [number, number, number]> = {
  door: [0, 0.9, 1.55],
  garden: [-1.55, 0.45, 1.9],
  window: [0.85, 2.35, 1.35],
}

function Picket({ width, z }: { width: number; z: number }) {
  const posts = []
  const count = 9
  for (let i = 0; i <= count; i += 1) {
    const x = -width / 2 + (width / count) * i
    posts.push(
      <mesh key={i} position={[x, 0.28, z]} material={paint('#fffdf8')}>
        <boxGeometry args={[0.06, 0.56, 0.045]} />
      </mesh>,
    )
  }
  return (
    <group>
      {posts}
      <mesh position={[0, 0.42, z]} material={paint('#fffdf8')}>
        <boxGeometry args={[width, 0.05, 0.04]} />
      </mesh>
    </group>
  )
}

export function HomeBuilding({ explore = false }: { explore?: boolean }) {
  return (
    <group>
      <mesh position={[0, 0.02, 0.4]} receiveShadow material={paint('#d7f0c4', { roughness: 1 })}>
        <boxGeometry args={[5.4, 0.04, 4.6]} />
      </mesh>
      <mesh position={[0, 0.95, 0]} castShadow receiveShadow material={plasterWarm}>
        <boxGeometry args={[3.35, 1.85, 2.55]} />
      </mesh>
      <mesh position={[0, 2.35, -0.05]} castShadow receiveShadow material={paint('#fff6ea')}>
        <boxGeometry args={[3.15, 1.05, 2.4]} />
      </mesh>
      <group position={[0, 2.9, -0.05]}>
        <GableRoof width={3.55} depth={2.85} height={0.95} color="#e36a32" />
      </group>
      <mesh position={[1.35, 3.15, -0.7]} castShadow material={paint('#d4543a')}>
        <boxGeometry args={[0.28, 0.7, 0.28]} />
      </mesh>
      <mesh position={[1.35, 3.52, -0.7]} material={paint('#6a6f78')}>
        <boxGeometry args={[0.36, 0.1, 0.36]} />
      </mesh>

      <Door position={[0, 0.62, 1.3]} color="#b34343" />
      <WindowPane position={[-0.95, 1.05, 1.3]} />
      <WindowPane position={[0.95, 1.05, 1.3]} />
      <WindowPane position={[-0.85, 2.35, 1.22]} size={[0.5, 0.55]} />
      <WindowPane position={[0.85, 2.35, 1.22]} size={[0.5, 0.55]} />
      <WindowPane position={[-1.7, 1.15, 0.2]} size={[0.45, 0.6]} />
      <WindowPane position={[1.7, 1.15, -0.2]} size={[0.45, 0.6]} />

      <group position={[0, 1.85, 1.22]}>
        <mesh receiveShadow material={paint('#f7e2c8')}>
          <boxGeometry args={[1.5, 0.08, 0.55]} />
        </mesh>
        {[-0.65, -0.32, 0, 0.32, 0.65].map((x) => (
          <mesh key={x} position={[x, 0.22, 0.24]} material={paint('#fff')}>
            <boxGeometry args={[0.05, 0.36, 0.04]} />
          </mesh>
        ))}
        <mesh position={[0, 0.38, 0.24]} material={paint('#fff')}>
          <boxGeometry args={[1.4, 0.04, 0.04]} />
        </mesh>
      </group>

      <Picket width={4.6} z={2.15} />
      <mesh position={[-2.3, 0.28, 0.9]} material={paint('#fffdf8')}>
        <boxGeometry args={[0.05, 0.56, 2.4]} />
      </mesh>
      <mesh position={[2.3, 0.28, 0.9]} material={paint('#fffdf8')}>
        <boxGeometry args={[0.05, 0.56, 2.4]} />
      </mesh>

      <FrontPath z={1.45} length={explore ? 2.2 : 3.05} />
      <RoundTree position={[-2.15, 0, -1.15]} scale={1.05} />
      <FlowerBed
        items={[
          { position: [-1.55, 0, 1.7], color: '#ff5d8f' },
          { position: [-1.85, 0, 1.45], color: '#ffd23f' },
          { position: [-1.25, 0, 1.45], color: '#fff' },
          { position: [1.45, 0, 1.7], color: '#ff8a3d' },
          { position: [1.75, 0, 1.45], color: '#d56bff' },
          { position: [1.2, 0, 1.5], color: '#ff5d8f' },
        ]}
      />
      <mesh position={[1.55, 0.18, 1.15]} material={paint('#e07a3d')}>
        <cylinderGeometry args={[0.16, 0.14, 0.28, 8]} />
      </mesh>
      <mesh position={[1.55, 0.38, 1.15]} material={paint('#3eaf4a', { flat: true })}>
        <sphereGeometry args={[0.16, 6, 5]} />
      </mesh>
    </group>
  )
}
