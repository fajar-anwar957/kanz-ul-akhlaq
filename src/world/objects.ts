import * as THREE from 'three'
import type { RecipeObject, SpotDef } from '../types/data'
import { sound } from '../audio/sound'

export function placeRecipeObjects(
  objects: RecipeObject[],
  spots: SpotDef[],
  parent: THREE.Group,
): THREE.Group {
  const root = new THREE.Group()
  root.name = 'recipe-objects'

  for (const obj of objects) {
    const spot = spots.find((s) => s.id === obj.spotId)
    if (!spot) continue
    const mesh = createObjectMesh(obj)
    const ox = obj.offset?.x ?? 0
    const oy = obj.offset?.y ?? 0.5
    const oz = obj.offset?.z ?? 0
    mesh.position.set(spot.position.x + ox, spot.position.y + oy, spot.position.z + oz)
    mesh.userData.objectId = obj.id
    mesh.userData.label = obj.label
    root.add(mesh)
  }

  parent.add(root)
  return root
}

function createObjectMesh(obj: RecipeObject): THREE.Mesh {
  let geo: THREE.BufferGeometry
  if (obj.id.includes('book')) {
    geo = new THREE.BoxGeometry(0.35, 0.06, 0.28)
  } else if (obj.id.includes('cup')) {
    geo = new THREE.CylinderGeometry(0.08, 0.07, 0.14, 12)
  } else {
    geo = new THREE.BoxGeometry(0.28, 0.14, 0.18)
  }
  const mat = new THREE.MeshStandardMaterial({
    color: obj.color,
    roughness: 0.45,
    metalness: 0.05,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.castShadow = true
  // Pop-in scale animation marker
  mesh.scale.setScalar(0.01)
  animatePop(mesh)
  return mesh
}

function animatePop(mesh: THREE.Object3D): void {
  sound.play('pop', 0.35)
  const start = performance.now()
  const tick = (): void => {
    const t = Math.min(1, (performance.now() - start) / 320)
    const s = bounceOut(t)
    mesh.scale.setScalar(s)
    if (t < 1) requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

function bounceOut(t: number): number {
  const n1 = 7.5625
  const d1 = 2.75
  if (t < 1 / d1) return n1 * t * t
  if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75
  if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375
  return n1 * (t -= 2.625 / d1) * t + 0.984375
}

export function clearRecipeObjects(root: THREE.Group | null): void {
  if (!root) return
  root.parent?.remove(root)
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose()
      const m = obj.material
      if (Array.isArray(m)) m.forEach((x) => x.dispose())
      else m.dispose()
    }
  })
}
