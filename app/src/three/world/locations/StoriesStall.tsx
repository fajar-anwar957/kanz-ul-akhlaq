import { paint } from '../materials'

export const STORIES_SPOTS: Record<string, [number, number, number]> = {
  books: [0, 0.55, 1.35],
  bench: [-0.85, 0.35, 1.1],
  lamp: [0.95, 0.9, 0.85],
}

/** Colourful story tent stall for the neighbourhood hub. */
export function StoriesStall({ explore }: { explore?: boolean }) {
  const scale = explore ? 1.15 : 0.92
  return (
    <group scale={scale}>
      <mesh position={[0, 0.12, 0]} receiveShadow material={paint('#e8c878', { roughness: 0.9 })}>
        <boxGeometry args={[1.6, 0.24, 1.2]} />
      </mesh>
      <mesh position={[0, 0.95, 0]} castShadow material={paint('#f06b9a', { roughness: 0.55 })}>
        <boxGeometry args={[1.75, 0.12, 1.35]} />
      </mesh>
      <mesh position={[0, 1.35, 0]} castShadow material={paint('#c44dff', { roughness: 0.5 })}>
        <coneGeometry args={[1.05, 0.65, 4]} />
      </mesh>
      <mesh position={[-0.55, 0.55, 0.52]} castShadow material={paint('#fff5e8', { roughness: 0.85 })}>
        <boxGeometry args={[0.35, 0.7, 0.12]} />
      </mesh>
      <mesh position={[0.2, 0.55, 0.52]} castShadow material={paint('#ffe566', { roughness: 0.85 })}>
        <boxGeometry args={[0.35, 0.7, 0.12]} />
      </mesh>
      <mesh position={[0.75, 0.55, 0.52]} castShadow material={paint('#8edcff', { roughness: 0.85 })}>
        <boxGeometry args={[0.35, 0.7, 0.12]} />
      </mesh>
      <mesh position={[0, 1.72, 0.15]} material={paint('#ffd23f', { emissive: '#ffd23f', emissiveIntensity: 0.35 })}>
        <boxGeometry args={[0.22, 0.28, 0.08]} />
      </mesh>
    </group>
  )
}