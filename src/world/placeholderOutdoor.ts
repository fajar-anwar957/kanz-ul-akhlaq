import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'

export function createPlaceholderOutdoor(
  groundColor: string,
  physicsWorld: RAPIER.World,
): THREE.Group {
  const root = new THREE.Group()
  root.name = 'outdoor'

  const groundMat = new THREE.MeshStandardMaterial({
    color: groundColor,
    roughness: 0.9,
  })
  const ground = new THREE.Mesh(new THREE.CircleGeometry(22, 48), groundMat)
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  root.add(ground)

  // Soft path
  const path = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 12),
    new THREE.MeshStandardMaterial({ color: '#D7CCC8', roughness: 1 }),
  )
  path.rotation.x = -Math.PI / 2
  path.position.set(0, 0.02, 1)
  path.receiveShadow = true
  root.add(path)

  const boxColors = ['#FF8A65', '#4FC3F7', '#FFD54F', '#81C784', '#CE93D8']
  const positions: [number, number, number, number][] = [
    [-5, 0.6, -1, 1.2],
    [5.5, 0.8, 2, 1.6],
    [-4, 0.5, 5, 1],
    [4, 1.0, -3, 2],
    [-7, 0.7, 3, 1.4],
  ]

  positions.forEach(([x, h, z, s], i) => {
    const mat = new THREE.MeshStandardMaterial({
      color: boxColors[i % boxColors.length],
      roughness: 0.55,
    })
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(s, h * 2, s), mat)
    mesh.position.set(x, h, z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    root.add(mesh)

    const desc = RAPIER.ColliderDesc.cuboid(s / 2, h, s / 2).setTranslation(x, h, z)
    physicsWorld.createCollider(desc)
  })

  // Door frame marker leading to the room
  const doorFrame = new THREE.Group()
  doorFrame.position.set(0, 0, -4.5)
  const postMat = new THREE.MeshStandardMaterial({ color: '#8D6E63', roughness: 0.7 })
  const left = new THREE.Mesh(new THREE.BoxGeometry(0.25, 2.4, 0.25), postMat)
  left.position.set(-1, 1.2, 0)
  const right = left.clone()
  right.position.x = 1
  const top = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.25, 0.25), postMat)
  top.position.set(0, 2.35, 0)
  const doorMat = new THREE.MeshStandardMaterial({
    color: '#26C6DA',
    roughness: 0.4,
    emissive: '#00838F',
    emissiveIntensity: 0.15,
  })
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.1, 0.12), doorMat)
  door.position.set(0, 1.05, 0)
  doorFrame.add(left, right, top, door)

  // Glow sign
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 64
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#FFF8E1'
  ctx.fillRect(0, 0, 256, 64)
  ctx.fillStyle = '#00695C'
  ctx.font = 'bold 28px Baloo 2, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('Living room →', 128, 42)
  const tex = new THREE.CanvasTexture(canvas)
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(1.8, 0.45),
    new THREE.MeshBasicMaterial({ map: tex }),
  )
  sign.position.set(0, 2.7, 0.2)
  doorFrame.add(sign)
  root.add(doorFrame)

  // Trees (simple cones)
  const treePositions = [
    [-8, 6],
    [8, 7],
    [-9, -2],
    [9, -1],
    [-6, 9],
    [6, 10],
  ]
  for (const [tx, tz] of treePositions) {
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.22, 1.2, 8),
      new THREE.MeshStandardMaterial({ color: '#6D4C41' }),
    )
    trunk.position.set(tx, 0.6, tz)
    trunk.castShadow = true
    const leaves = new THREE.Mesh(
      new THREE.ConeGeometry(1.1, 2.2, 10),
      new THREE.MeshStandardMaterial({ color: '#66BB6A', roughness: 0.8 }),
    )
    leaves.position.set(tx, 2.2, tz)
    leaves.castShadow = true
    root.add(trunk, leaves)
  }

  // Ground collider
  physicsWorld.createCollider(RAPIER.ColliderDesc.cuboid(30, 0.1, 30).setTranslation(0, -0.1, 0))

  return root
}
