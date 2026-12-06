import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { addGround, box, tree } from './helpers'

export function buildOutdoor(physics: RAPIER.World): THREE.Group {
  const root = new THREE.Group()
  root.name = 'place-outdoor'
  addGround(root, physics, 22, '#81C784')

  const path = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 12),
    new THREE.MeshStandardMaterial({ color: '#D7CCC8', roughness: 1 }),
  )
  path.rotation.x = -Math.PI / 2
  path.position.set(0, 0.02, 1)
  path.receiveShadow = true
  root.add(path)

  // Colourful play boxes
  const colors = ['#FF8A65', '#4FC3F7', '#FFD54F', '#CE93D8', '#A5D6A7']
  const plots: [number, number, number, number][] = [
    [-5, 0.6, -1, 1.2],
    [5.5, 0.8, 2, 1.6],
    [-4, 0.5, 5, 1],
    [4, 1.0, -3, 2],
    [-7, 0.7, 3, 1.4],
  ]
  plots.forEach(([x, h, z, s], i) => {
    root.add(box(s, h * 2, s, colors[i % colors.length], x, h, z, physics))
  })

  // Door frame to home
  root.add(box(0.25, 2.4, 0.25, '#8D6E63', -1, 1.2, -4.5, physics))
  root.add(box(0.25, 2.4, 0.25, '#8D6E63', 1, 1.2, -4.5, physics))
  root.add(box(2.25, 0.25, 0.25, '#8D6E63', 0, 2.35, -4.5, physics))
  root.add(box(1.6, 2.1, 0.12, '#26C6DA', 0, 1.05, -4.5))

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
