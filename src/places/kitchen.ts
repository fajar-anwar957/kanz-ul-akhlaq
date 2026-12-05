import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { box } from './helpers'

export function buildKitchen(physics: RAPIER.World): THREE.Group {
  const root = new THREE.Group()
  root.name = 'place-kitchen'

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 10),
    new THREE.MeshStandardMaterial({ color: '#FFE0B2', roughness: 0.9 }),
  )
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  root.add(floor)
  physics.createCollider(RAPIER.ColliderDesc.cuboid(8, 0.1, 7).setTranslation(0, -0.1, 0))

  // Walls
  root.add(box(12, 3.2, 0.2, '#FFF8E1', 0, 1.6, -4.8, physics))
  root.add(box(0.2, 3.2, 10, '#FFF3E0', -5.8, 1.6, 0, physics))
  root.add(box(0.2, 3.2, 10, '#FFF3E0', 5.8, 1.6, 0, physics))

  // Counters
  root.add(box(4.5, 0.9, 1.1, '#8D6E63', -2.4, 0.45, -3.6, physics))
  root.add(box(4.5, 0.08, 1.1, '#ECEFF1', -2.4, 0.94, -3.6))
  // Fridge
  root.add(box(1.1, 2.2, 1.0, '#E3F2FD', 3.8, 1.1, -3.5, physics))
  // Table + chairs
  root.add(box(2.2, 0.12, 1.2, '#A1887F', 0, 0.78, 0.2, physics))
  for (const [x, z] of [
    [-0.7, 0.2],
    [0.7, 0.2],
    [-0.7, -0.5],
    [0.7, -0.5],
  ]) {
    root.add(box(0.12, 0.75, 0.12, '#6D4C41', x, 0.38, z))
  }
  root.add(box(0.45, 0.55, 0.45, '#FFCC80', -1.3, 0.35, 1.1, physics))
  root.add(box(0.45, 0.55, 0.45, '#FFCC80', 1.3, 0.35, 1.1, physics))

  // Soft window glow
  root.add(box(2.2, 1.4, 0.08, '#81D4FA', 0, 2.0, -4.68))

  // Door opening marker
  root.add(box(1.6, 2.2, 0.1, '#80CBC4', 0, 1.1, 4.6))

  return root
}
