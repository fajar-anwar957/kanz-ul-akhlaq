import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { addGround, box, tree } from './helpers'

export function buildSchool(physics: RAPIER.World): THREE.Group {
  const root = new THREE.Group()
  root.name = 'place-school'
  addGround(root, physics, 20, '#AED581')

  // School building
  root.add(box(10, 4, 4, '#BBDEFB', 0, 2, -6, physics))
  root.add(box(10.4, 0.4, 4.4, '#EF9A9A', 0, 4.2, -6))
  // Door
  root.add(box(1.6, 2.2, 0.15, '#8D6E63', 0, 1.1, -3.95))
  // Windows
  root.add(box(1.5, 1.2, 0.1, '#E1F5FE', -3, 2.4, -3.95))
  root.add(box(1.5, 1.2, 0.1, '#E1F5FE', 3, 2.4, -3.95))

  // Yard path
  const path = new THREE.Mesh(
    new THREE.PlaneGeometry(3, 10),
    new THREE.MeshStandardMaterial({ color: '#D7CCC8', roughness: 1 }),
  )
  path.rotation.x = -Math.PI / 2
  path.position.set(0, 0.02, 1)
  root.add(path)

  // Bench
  root.add(box(2.2, 0.15, 0.55, '#A1887F', -3.2, 0.55, 1.2, physics))
  root.add(box(0.15, 0.5, 0.55, '#8D6E63', -4.1, 0.25, 1.2))
  root.add(box(0.15, 0.5, 0.55, '#8D6E63', -2.3, 0.25, 1.2))

  root.add(tree(5, 3))
  root.add(tree(-6, 4))
  root.add(tree(6, -2))

  // Flag pole
  root.add(box(0.08, 3.2, 0.08, '#90A4AE', 4, 1.6, -2))
  root.add(box(0.8, 0.5, 0.05, '#66BB6A', 4.4, 2.9, -2))

  return root
}
