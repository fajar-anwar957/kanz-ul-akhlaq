import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'

export function addGround(
  root: THREE.Group,
  physics: RAPIER.World,
  size = 24,
  color = '#81C784',
): void {
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(size, 48),
    new THREE.MeshStandardMaterial({ color, roughness: 0.95 }),
  )
  ground.name = 'yard_ground'
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  root.add(ground)
  physics.createCollider(RAPIER.ColliderDesc.cuboid(size, 0.1, size).setTranslation(0, -0.1, 0))
}

export function box(
  w: number,
  h: number,
  d: number,
  color: string,
  x: number,
  y: number,
  z: number,
  physics?: RAPIER.World,
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color, roughness: 0.55 }),
  )
  mesh.position.set(x, y, z)
  mesh.castShadow = true
  mesh.receiveShadow = true
  if (physics) {
    physics.createCollider(
      RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y, z),
    )
  }
  return mesh
}

export function tree(x: number, z: number, physics?: RAPIER.World): THREE.Group {
  const g = new THREE.Group()
  g.name = 'tree'
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.2, 1.1, 8),
    new THREE.MeshStandardMaterial({ color: '#6D4C41' }),
  )
  trunk.name = 'tree_trunk'
  trunk.position.y = 0.55
  trunk.castShadow = true
  const leaves = new THREE.Mesh(
    new THREE.SphereGeometry(1.05, 12, 10),
    new THREE.MeshStandardMaterial({ color: '#43A047', roughness: 0.85 }),
  )
  leaves.name = 'tree_leaves'
  leaves.position.y = 1.85
  leaves.castShadow = true
  g.add(trunk, leaves)
  g.position.set(x, 0, z)
  if (physics) {
    // Trunk capsule only — leaves stay walkable under the canopy
    physics.createCollider(
      RAPIER.ColliderDesc.cuboid(0.22, 0.55, 0.22).setTranslation(x, 0.55, z),
    )
  }
  return g
}
