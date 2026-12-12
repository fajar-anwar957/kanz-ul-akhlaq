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
  floor.name = 'kitchen_floor'
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  root.add(floor)
  physics.createCollider(RAPIER.ColliderDesc.cuboid(8, 0.1, 7).setTranslation(0, -0.1, 0))

  // Walls
  const wallBack = box(12, 3.2, 0.2, '#FFF8E1', 0, 1.6, -4.8, physics)
  wallBack.name = 'kitchen_wall_back'
  root.add(wallBack)
  const wallLeft = box(0.2, 3.2, 10, '#FFF3E0', -5.8, 1.6, 0, physics)
  wallLeft.name = 'kitchen_wall_left'
  root.add(wallLeft)
  const wallRight = box(0.2, 3.2, 10, '#FFF3E0', 5.8, 1.6, 0, physics)
  wallRight.name = 'kitchen_wall_right'
  root.add(wallRight)

  // Counters
  const counter = box(4.5, 0.9, 1.1, '#8D6E63', -2.4, 0.45, -3.6, physics)
  counter.name = 'kitchen_counter'
  root.add(counter)
  root.add(box(4.5, 0.08, 1.1, '#ECEFF1', -2.4, 0.94, -3.6))
  // Fridge
  const fridge = box(1.1, 2.2, 1.0, '#E3F2FD', 3.8, 1.1, -3.5, physics)
  fridge.name = 'kitchen_fridge'
  root.add(fridge)
  // Table + chairs
  const table = box(2.2, 0.12, 1.2, '#A1887F', 0, 0.78, 0.2, physics)
  table.name = 'kitchen_table'
  root.add(table)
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

  // Door opening — invisible (no teal placeholder panel)
  const door = box(1.6, 2.2, 0.1, '#80CBC4', 0, 1.1, 4.6)
  door.name = 'kitchen_door_opening'
  door.visible = false
  root.add(door)

  return root
}
