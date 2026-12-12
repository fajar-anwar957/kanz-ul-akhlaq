import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { addGround, box, tree } from './helpers'

/**
 * Home yard — calf pen, chicken coop, path, door back to the house.
 * Replaces the old colourful play-boxes with simple yard props.
 */
export function buildOutdoor(physics: RAPIER.World): THREE.Group {
  const root = new THREE.Group()
  root.name = 'place-outdoor'
  addGround(root, physics, 22, '#81C784')
  const groundMesh = root.children.find(
    (c) => c instanceof THREE.Mesh && (c.geometry as THREE.BufferGeometry)?.type === 'CircleGeometry',
  )
  if (groundMesh) groundMesh.name = 'yard_ground'

  const path = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 12),
    new THREE.MeshStandardMaterial({ color: '#D7CCC8', roughness: 1 }),
  )
  path.name = 'yard_path'
  path.rotation.x = -Math.PI / 2
  path.position.set(0, 0.02, 1)
  path.receiveShadow = true
  root.add(path)

  // Calf pen near water bowl / pen (~4.2, 2.5) — world-space props
  addCalfPen(root, physics, 4.2, 2.5)

  // Chicken coop near coop spot (~5, 3)
  addChickenCoop(root, physics, 5.2, 3.4)

  // Low wood fence strip by the pen
  root.add(box(0.12, 0.7, 2.4, '#8D6E63', 2.7, 0.35, 2.5, physics))
  root.add(box(0.12, 0.7, 2.4, '#8D6E63', 5.7, 0.35, 2.5, physics))

  // Door posts + invisible opening collider (no teal placeholder panel)
  root.add(box(0.25, 2.4, 0.25, '#8D6E63', -1, 1.2, -4.5, physics))
  root.add(box(0.25, 2.4, 0.25, '#8D6E63', 1, 1.2, -4.5, physics))
  root.add(box(2.25, 0.25, 0.25, '#8D6E63', 0, 2.35, -4.5, physics))
  const doorPanel = box(1.6, 2.1, 0.12, '#26C6DA', 0, 1.05, -4.5)
  doorPanel.name = 'outdoor_door_opening'
  doorPanel.visible = false
  root.add(doorPanel)

  // Water trough near the calf
  root.add(box(0.7, 0.28, 0.45, '#90A4AE', 3.6, 0.14, 2.0, physics))

  for (const [tx, tz] of [
    [-8, 6],
    [8, 7],
    [-9, -2],
    [9, -1],
    [-6, 9],
    [6, 10],
  ]) {
    root.add(tree(tx, tz, physics))
  }

  return root
}

function addCalfPen(
  root: THREE.Group,
  physics: RAPIER.World,
  x: number,
  z: number,
): void {
  const rail = '#A1887F'
  const post = '#6D4C41'
  const g = new THREE.Group()
  g.name = 'yard-calf-pen'
  for (const [px, pz] of [
    [-1.1, -1.0],
    [1.1, -1.0],
    [-1.1, 1.0],
    [1.1, 1.0],
  ]) {
    g.add(box(0.14, 1.1, 0.14, post, x + px, 0.55, z + pz, physics))
  }
  g.add(box(2.2, 0.1, 0.1, rail, x, 0.35, z - 1.0, physics))
  g.add(box(2.2, 0.1, 0.1, rail, x, 0.75, z - 1.0, physics))
  g.add(box(2.2, 0.1, 0.1, rail, x, 0.35, z + 1.0, physics))
  g.add(box(2.2, 0.1, 0.1, rail, x, 0.75, z + 1.0, physics))
  g.add(box(0.1, 0.1, 2.0, rail, x - 1.1, 0.35, z, physics))
  g.add(box(0.1, 0.1, 2.0, rail, x - 1.1, 0.75, z, physics))
  g.add(box(0.1, 0.1, 2.0, rail, x + 1.1, 0.35, z, physics))
  g.add(box(0.1, 0.1, 2.0, rail, x + 1.1, 0.75, z, physics))
  const straw = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, 0.08, 1.6),
    new THREE.MeshStandardMaterial({ color: '#F0E68C', roughness: 1 }),
  )
  straw.position.set(x, 0.04, z)
  straw.receiveShadow = true
  g.add(straw)
  root.add(g)
}

function addChickenCoop(
  root: THREE.Group,
  physics: RAPIER.World,
  x: number,
  z: number,
): void {
  const g = new THREE.Group()
  g.name = 'yard-chicken-coop'
  g.add(box(1.6, 1.0, 1.2, '#D7CCC8', x, 0.5, z, physics))
  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(1.9, 0.12, 1.45),
    new THREE.MeshStandardMaterial({ color: '#EF6C00', roughness: 0.85 }),
  )
  roof.position.set(x, 1.1, z)
  roof.rotation.z = 0.08
  roof.castShadow = true
  g.add(roof)
  g.add(box(0.45, 0.55, 0.08, '#5D4037', x, 0.35, z + 0.62))
  g.add(box(0.5, 0.2, 0.35, '#A1887F', x + 0.85, 0.35, z, physics))
  root.add(g)
}
