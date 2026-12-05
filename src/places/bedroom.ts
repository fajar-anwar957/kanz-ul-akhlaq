import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { box } from './helpers'

export function buildBedroom(physics: RAPIER.World): THREE.Group {
  const root = new THREE.Group()
  root.name = 'place-bedroom'

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 9),
    new THREE.MeshStandardMaterial({ color: '#F8BBD0', roughness: 0.92 }),
  )
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  root.add(floor)
  physics.createCollider(RAPIER.ColliderDesc.cuboid(6, 0.1, 5.5).setTranslation(0, -0.1, 0))

  root.add(box(10, 3, 0.2, '#FCE4EC', 0, 1.5, -4.3, physics))
  root.add(box(0.2, 3, 9, '#F3E5F5', -4.8, 1.5, 0, physics))
  root.add(box(0.2, 3, 9, '#F3E5F5', 4.8, 1.5, 0, physics))

  // Bed
  root.add(box(2.4, 0.45, 1.6, '#CE93D8', 2.2, 0.35, -1.6, physics))
  root.add(box(2.4, 0.25, 1.6, '#E1BEE7', 2.2, 0.7, -1.6))
  root.add(box(0.7, 0.25, 0.5, '#FFF9C4', 2.6, 0.9, -2.1))

  // Desk
  root.add(box(1.6, 0.12, 0.8, '#A1887F', -2.4, 0.75, 1.0, physics))
  root.add(box(0.12, 0.7, 0.12, '#6D4C41', -3.0, 0.35, 0.7))
  root.add(box(0.12, 0.7, 0.12, '#6D4C41', -1.8, 0.35, 0.7))
  root.add(box(0.12, 0.7, 0.12, '#6D4C41', -3.0, 0.35, 1.3))
  root.add(box(0.12, 0.7, 0.12, '#6D4C41', -1.8, 0.35, 1.3))

  // Rug
  root.add(box(2.8, 0.04, 2.0, '#80DEEA', 0, 0.03, 0.3))

  // Door
  root.add(box(1.5, 2.2, 0.1, '#80CBC4', 0, 1.1, 4.2))

  // Window
  root.add(box(1.8, 1.3, 0.08, '#B3E5FC', -2, 1.9, -4.18))

  return root
}
