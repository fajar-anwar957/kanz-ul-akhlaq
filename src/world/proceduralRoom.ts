import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'

/**
 * Procedural stand-in for modern_room.glb.
 * When a real GLB is placed at /models/modern_room.glb, the loader uses that instead.
 */
export function createProceduralModernRoom(physicsWorld: RAPIER.World): THREE.Group {
  const root = new THREE.Group()
  root.name = 'modern_room'

  const wallMat = new THREE.MeshStandardMaterial({ color: '#E3F2FD', roughness: 0.85 })
  const floorMat = new THREE.MeshStandardMaterial({ color: '#D7CCC8', roughness: 0.75 })
  const woodMat = new THREE.MeshStandardMaterial({ color: '#A1887F', roughness: 0.65 })
  const softMat = new THREE.MeshStandardMaterial({ color: '#80DEEA', roughness: 0.7 })
  const accentMat = new THREE.MeshStandardMaterial({ color: '#FFCC80', roughness: 0.55 })

  const W = 7
  const D = 8
  const H = 3.2

  const floor = new THREE.Mesh(new THREE.BoxGeometry(W, 0.12, D), floorMat)
  floor.position.y = -0.06
  floor.receiveShadow = true
  root.add(floor)

  // Walls
  const back = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.15), wallMat)
  back.position.set(0, H / 2, -D / 2)
  back.receiveShadow = true
  const left = new THREE.Mesh(new THREE.BoxGeometry(0.15, H, D), wallMat)
  left.position.set(-W / 2, H / 2, 0)
  const right = left.clone()
  right.position.x = W / 2
  // Front wall with door gap
  const frontL = new THREE.Mesh(new THREE.BoxGeometry(2.4, H, 0.15), wallMat)
  frontL.position.set(-2.3, H / 2, D / 2)
  const frontR = new THREE.Mesh(new THREE.BoxGeometry(2.4, H, 0.15), wallMat)
  frontR.position.set(2.3, H / 2, D / 2)
  const frontTop = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.0, 0.15), wallMat)
  frontTop.position.set(0, H - 0.5, D / 2)
  root.add(back, left, right, frontL, frontR, frontTop)

  // Ceiling strip
  const ceiling = new THREE.Mesh(
    new THREE.BoxGeometry(W, 0.08, D),
    new THREE.MeshStandardMaterial({ color: '#FFFDE7', roughness: 1 }),
  )
  ceiling.position.y = H
  root.add(ceiling)

  // Window
  const windowGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(1.8, 1.4),
    new THREE.MeshStandardMaterial({
      color: '#81D4FA',
      transparent: true,
      opacity: 0.55,
      roughness: 0.1,
      metalness: 0.2,
    }),
  )
  windowGlass.position.set(0, 1.8, -D / 2 + 0.1)
  root.add(windowGlass)

  // Sofa
  const sofa = new THREE.Group()
  sofa.position.set(0, 0, -2.4)
  const seat = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.4, 0.9), softMat)
  seat.position.y = 0.35
  seat.castShadow = true
  const backrest = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.7, 0.25), softMat)
  backrest.position.set(0, 0.75, -0.35)
  backrest.castShadow = true
  sofa.add(seat, backrest)
  root.add(sofa)

  // Table
  const table = new THREE.Group()
  table.position.set(1.8, 0, 0.2)
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.8), woodMat)
  top.position.y = 0.5
  top.castShadow = true
  const legGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.5, 8)
  for (const [lx, lz] of [
    [-0.45, -0.28],
    [0.45, -0.28],
    [-0.45, 0.28],
    [0.45, 0.28],
  ]) {
    const leg = new THREE.Mesh(legGeo, woodMat)
    leg.position.set(lx, 0.25, lz)
    table.add(leg)
  }
  table.add(top)
  root.add(table)

  // Desk
  const desk = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.08, 0.55), woodMat)
  desk.position.set(-2.6, 0.5, 1.2)
  desk.castShadow = true
  root.add(desk)
  const deskLeg = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.45, 0.08), woodMat)
  deskLeg.position.set(-2.6, 0.22, 1.2)
  root.add(deskLeg)

  // Bed
  const bed = new THREE.Group()
  bed.position.set(2.4, 0, -2.4)
  const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.35, 2.0), accentMat)
  mattress.position.y = 0.3
  mattress.castShadow = true
  const pillow = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.15, 0.35),
    new THREE.MeshStandardMaterial({ color: '#FFF9C4' }),
  )
  pillow.position.set(0, 0.55, -0.7)
  bed.add(mattress, pillow)
  root.add(bed)

  // TV stand + screen
  const tvStand = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 1.2), woodMat)
  tvStand.position.set(-2.4, 0.25, -1.6)
  tvStand.castShadow = true
  const tv = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.7, 1.0),
    new THREE.MeshStandardMaterial({ color: '#263238', emissive: '#1565C0', emissiveIntensity: 0.35 }),
  )
  tv.position.set(-2.15, 0.95, -1.6)
  root.add(tvStand, tv)

  // Warm lamp
  const lamp = new THREE.PointLight('#FFE082', 0.8, 8)
  lamp.position.set(2.2, 2.2, 1.5)
  root.add(lamp)

  // Physics colliders
  physicsWorld.createCollider(RAPIER.ColliderDesc.cuboid(W / 2, 0.1, D / 2).setTranslation(0, -0.1, 0))
  physicsWorld.createCollider(RAPIER.ColliderDesc.cuboid(W / 2, H / 2, 0.08).setTranslation(0, H / 2, -D / 2))
  physicsWorld.createCollider(RAPIER.ColliderDesc.cuboid(0.08, H / 2, D / 2).setTranslation(-W / 2, H / 2, 0))
  physicsWorld.createCollider(RAPIER.ColliderDesc.cuboid(0.08, H / 2, D / 2).setTranslation(W / 2, H / 2, 0))
  physicsWorld.createCollider(RAPIER.ColliderDesc.cuboid(1.2, H / 2, 0.08).setTranslation(-2.3, H / 2, D / 2))
  physicsWorld.createCollider(RAPIER.ColliderDesc.cuboid(1.2, H / 2, 0.08).setTranslation(2.3, H / 2, D / 2))
  // Furniture blockers
  physicsWorld.createCollider(RAPIER.ColliderDesc.cuboid(1.2, 0.4, 0.45).setTranslation(0, 0.4, -2.4))
  physicsWorld.createCollider(RAPIER.ColliderDesc.cuboid(0.6, 0.4, 0.4).setTranslation(1.8, 0.4, 0.2))
  physicsWorld.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 0.35, 0.28).setTranslation(-2.6, 0.35, 1.2))
  physicsWorld.createCollider(RAPIER.ColliderDesc.cuboid(0.7, 0.3, 1.0).setTranslation(2.4, 0.3, -2.4))
  physicsWorld.createCollider(RAPIER.ColliderDesc.cuboid(0.25, 0.5, 0.6).setTranslation(-2.4, 0.5, -1.6))

  return root
}
