import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { addGround, box } from './helpers'

export function buildMosque(physics: RAPIER.World): THREE.Group {
  const root = new THREE.Group()
  root.name = 'place-mosque'
  addGround(root, physics, 16, '#C8E6C9')

  // Courtyard tiles
  const court = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 6),
    new THREE.MeshStandardMaterial({ color: '#E0F2F1', roughness: 0.85 }),
  )
  court.rotation.x = -Math.PI / 2
  court.position.set(0, 0.03, 2)
  root.add(court)

  // Main hall
  root.add(box(8, 3.4, 6, '#E0F7FA', 0, 1.7, -2.5, physics))
  // Dome
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(2.2, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#80CBC4', roughness: 0.4 }),
  )
  dome.position.set(0, 3.4, -2.5)
  dome.castShadow = true
  root.add(dome)
  // Minaret
  root.add(box(0.7, 5.2, 0.7, '#B2DFDB', 4.2, 2.6, -4.2, physics))
  const cap = new THREE.Mesh(
    new THREE.ConeGeometry(0.55, 0.8, 10),
    new THREE.MeshStandardMaterial({ color: '#26A69A' }),
  )
  cap.position.set(4.2, 5.5, -4.2)
  root.add(cap)

  // Entrance arch
  root.add(box(2.2, 2.6, 0.25, '#4DB6AC', 0, 1.3, 0.55, physics))
  // Prayer mats (soft, no collider)
  root.add(box(1.2, 0.04, 2.0, '#81C784', -1.5, 0.04, -2.2))
  root.add(box(1.2, 0.04, 2.0, '#66BB6A', 0, 0.04, -2.2))
  root.add(box(1.2, 0.04, 2.0, '#81C784', 1.5, 0.04, -2.2))

  // Book shelf
  root.add(box(1.6, 1.5, 0.4, '#A1887F', -3.2, 0.75, -1.2, physics))

  return root
}
