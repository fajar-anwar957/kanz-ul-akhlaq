import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

/** Prop ids that exist under public/props/*.glb */
export const PROP_FILES: Record<string, string> = {
  book: 'book',
  cake_slice: 'cake_slice',
  coins: 'coins',
  dustbin: 'dustbin',
  egg: 'egg',
  egg_basket: 'egg_basket',
  flower_pot: 'flower_pot',
  football: 'football',
  glasses: 'glasses',
  grain_bag: 'grain_bag',
  litter_bottle: 'litter_bottle',
  litter_paper: 'litter_paper',
  litter_wrapper: 'litter_wrapper',
  pencil: 'pencil',
  plate: 'plate',
  prayer_cap: 'prayer_cap',
  school_bag: 'school_bag',
  tea_cup: 'tea_cup',
  teddy: 'teddy',
  toy_car: 'toy_car',
  wallet: 'wallet',
  water_bucket: 'water_bucket',
  watering_can: 'watering_can',
}

const loader = new GLTFLoader()
const cache = new Map<string, THREE.Object3D>()

function fallbackMesh(color: number): THREE.Mesh {
  return new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 12, 10),
    new THREE.MeshStandardMaterial({ color, roughness: 0.55 }),
  )
}

/** Spawn a real prop GLB when available; otherwise a soft sphere stand-in. */
export function makePropVisual(
  propId: string | undefined,
  color: number,
  onReady: (obj: THREE.Object3D) => void,
): void {
  const file = propId ? PROP_FILES[propId] : undefined
  if (!file) {
    onReady(fallbackMesh(color))
    return
  }

  const cached = cache.get(file)
  if (cached) {
    onReady(cached.clone(true))
    return
  }

  loader.load(
    `/props/${file}.glb`,
    (gltf) => {
      cache.set(file, gltf.scene)
      onReady(gltf.scene.clone(true))
    },
    undefined,
    () => onReady(fallbackMesh(color)),
  )
}
