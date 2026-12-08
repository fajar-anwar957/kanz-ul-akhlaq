import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { addGround, box } from './helpers'
import { decorateMosqueInterior } from './mosqueInteriorProps'

/** Built-module courtyard stand: ~6 m south of the arched door, facing it. */
export const MOSQUE_BUILT_DOOR = { x: 0, y: 1.4, z: 0.55 }
export const MOSQUE_BUILT_SPAWN = { x: 0, y: 0, z: 6.55 }
export const MOSQUE_BUILT_SPAWN_FACING = { x: 0, z: -1 }

export function buildMosque(physics: RAPIER.World): THREE.Group {
  const root = new THREE.Group()
  root.name = 'place-mosque'
  addGround(root, physics, 16, '#C8E6C9')

  // Courtyard tiles (extends far enough that the 6 m spawn still stands on them)
  const court = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 14),
    new THREE.MeshStandardMaterial({ color: '#E0F2F1', roughness: 0.85 }),
  )
  court.name = 'mosque_courtyard_floor'
  court.rotation.x = -Math.PI / 2
  court.position.set(0, 0.03, 3.5)
  root.add(court)

  // Main hall shell (walls only — open front for entrance)
  root.add(box(8, 3.4, 0.35, '#E0F7FA', 0, 1.7, -5.4, physics))
  root.add(box(0.35, 3.4, 6, '#E0F7FA', -4.0, 1.7, -2.5, physics))
  root.add(box(0.35, 3.4, 6, '#E0F7FA', 4.0, 1.7, -2.5, physics))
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

  // Entrance posts + soft glow so the arched door reads from 6 m away
  root.add(box(0.35, 2.6, 0.25, '#4DB6AC', -1.2, 1.3, 0.55, physics))
  root.add(box(0.35, 2.6, 0.25, '#4DB6AC', 1.2, 1.3, 0.55, physics))
  root.add(box(2.4, 0.35, 0.25, '#4DB6AC', 0, 2.5, 0.55, physics))
  const doorGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.2, 2.4),
    new THREE.MeshBasicMaterial({
      color: 0xffe082,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  )
  doorGlow.name = 'mosque_door_glow'
  doorGlow.position.set(0, 1.35, 0.62)
  root.add(doorGlow)
  const doorLight = new THREE.PointLight(0xffe082, 1.0, 6, 2)
  doorLight.position.set(0, 1.6, 0.9)
  root.add(doorLight)

  // Hall floor marker (walkable)
  const hallFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(7.2, 5.4),
    new THREE.MeshStandardMaterial({ color: '#ECEFF1', roughness: 0.9 }),
  )
  hallFloor.name = 'mosque_prayer_hall_floor'
  hallFloor.rotation.x = -Math.PI / 2
  hallFloor.position.set(0, 0.04, -2.4)
  root.add(hallFloor)

  // Built-module props (same set as GLB interior decorate, shifted to local hall)
  const hall = new THREE.Group()
  hall.name = 'mosque-built-hall'
  hall.position.set(-5.3, 0, -6)
  decorateMosqueInterior(hall)
  root.add(hall)

  return root
}
