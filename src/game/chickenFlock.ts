import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { loadGltf } from '../world/gltfLoader'
import { sound } from '../audio/sound'

export interface ChickenFlock {
  root: THREE.Group
  update(dt: number, heroPos: THREE.Vector3, heroSpeed: number): void
  dispose(): void
}

type Hen = {
  root: THREE.Group
  phase: number
  mode: 'idle' | 'peck' | 'walk' | 'hop' | 'scatter'
  timer: number
  yaw: number
  walkDir: THREE.Vector2
  home: THREE.Vector3
  cluckAt: number
  body: RAPIER.RigidBody | null
}

/**
 * Code-driven chickens (no skeleton): peck, hop, short walks, scatter from a running hero.
 */
export async function createChickenFlock(
  scene: THREE.Scene,
  origin: { x: number; y: number; z: number },
  count = 3,
  physics?: RAPIER.World | null,
): Promise<ChickenFlock> {
  const root = new THREE.Group()
  root.name = 'chicken-flock'
  scene.add(root)

  let template: THREE.Object3D | null = null
  try {
    const gltf = await loadGltf('/models/chicken.glb')
    template = gltf.scene
  } catch (err) {
    console.warn('[chickenFlock] could not load chicken.glb', err)
  }

  const hens: Hen[] = []
  const targetHeight = 0.4
  const phys = physics ?? null

  for (let i = 0; i < count; i++) {
    const henRoot = new THREE.Group()
    let mesh: THREE.Object3D
    if (template) {
      mesh = template.clone(true)
      mesh.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(mesh)
      const size = box.getSize(new THREE.Vector3())
      const h = Math.max(size.y, 0.01)
      mesh.scale.multiplyScalar(targetHeight / h)
      mesh.updateMatrixWorld(true)
      const fitted = new THREE.Box3().setFromObject(mesh)
      if (Number.isFinite(fitted.min.y)) mesh.position.y -= fitted.min.y
    } else {
      mesh = buildFallbackHen()
    }
    mesh.name = 'chicken-mesh'
    henRoot.add(mesh)

    const ox = origin.x + (i - 1) * 1.1 + (Math.random() - 0.5) * 0.4
    const oz = origin.z + (Math.random() - 0.5) * 1.2
    henRoot.position.set(ox, origin.y, oz)
    root.add(henRoot)

    let rb: RAPIER.RigidBody | null = null
    if (phys) {
      rb = phys.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased()
          .setTranslation(ox, origin.y + 0.2, oz)
          .lockRotations(),
      )
      phys.createCollider(
        RAPIER.ColliderDesc.capsule(0.12, 0.1).setFriction(0).setRestitution(0),
        rb,
      )
    }

    hens.push({
      root: henRoot,
      phase: Math.random() * Math.PI * 2,
      mode: 'idle',
      timer: 0.5 + Math.random() * 1.5,
      yaw: Math.random() * Math.PI * 2,
      walkDir: new THREE.Vector2(1, 0),
      home: new THREE.Vector3(ox, origin.y, oz),
      cluckAt: 2 + Math.random() * 6,
      body: rb,
    })
  }

  function pickMode(hen: Hen): void {
    const r = Math.random()
    if (r < 0.35) {
      hen.mode = 'peck'
      hen.timer = 0.45 + Math.random() * 0.5
    } else if (r < 0.55) {
      hen.mode = 'hop'
      hen.timer = 0.35
    } else if (r < 0.85) {
      hen.mode = 'walk'
      hen.timer = 0.8 + Math.random() * 1.2
      const a = Math.random() * Math.PI * 2
      hen.walkDir.set(Math.cos(a), Math.sin(a))
      hen.yaw = Math.atan2(hen.walkDir.x, hen.walkDir.y)
    } else {
      hen.mode = 'idle'
      hen.timer = 0.8 + Math.random()
    }
  }

  function update(dt: number, heroPos: THREE.Vector3, heroSpeed: number): void {
    for (const hen of hens) {
      hen.phase += dt
      hen.cluckAt -= dt
      if (hen.cluckAt <= 0) {
        sound.playCluck(0.22 + Math.random() * 0.15)
        hen.cluckAt = 3.5 + Math.random() * 7
      }

      const toHero = hen.root.position.distanceTo(heroPos)
      if (heroSpeed > 2.2 && toHero < 2.4) {
        hen.mode = 'scatter'
        hen.timer = 0.7
        const dx = hen.root.position.x - heroPos.x
        const dz = hen.root.position.z - heroPos.z
        const len = Math.hypot(dx, dz) || 1
        hen.walkDir.set(dx / len, dz / len)
        hen.yaw = Math.atan2(hen.walkDir.x, hen.walkDir.y)
      }

      hen.timer -= dt
      const mesh = hen.root.children[0]
      if (!mesh) continue

      if (hen.mode === 'peck') {
        const t = 1 - Math.max(0, hen.timer) / 0.7
        const dip = Math.sin(t * Math.PI) * 0.55
        mesh.rotation.x = dip
        mesh.position.y = 0
      } else if (hen.mode === 'hop') {
        const t = 1 - Math.max(0, hen.timer) / 0.35
        mesh.position.y = Math.sin(t * Math.PI) * 0.12
        mesh.rotation.x = 0
        hen.root.position.x += hen.walkDir.x * 0.6 * dt
        hen.root.position.z += hen.walkDir.y * 0.6 * dt
      } else if (hen.mode === 'walk' || hen.mode === 'scatter') {
        const sp = hen.mode === 'scatter' ? 2.4 : 0.75
        hen.root.position.x += hen.walkDir.x * sp * dt
        hen.root.position.z += hen.walkDir.y * sp * dt
        mesh.rotation.z = Math.sin(hen.phase * 14) * 0.12
        mesh.rotation.x = Math.sin(hen.phase * 10) * 0.08
        mesh.position.y = Math.abs(Math.sin(hen.phase * 12)) * 0.03
        const dx = hen.root.position.x - hen.home.x
        const dz = hen.root.position.z - hen.home.z
        if (Math.hypot(dx, dz) > 4.5 && hen.mode === 'walk') {
          hen.walkDir.set(-dx, -dz).normalize()
          hen.yaw = Math.atan2(hen.walkDir.x, hen.walkDir.y)
        }
      } else {
        mesh.rotation.x = THREE.MathUtils.lerp(mesh.rotation.x, 0, 0.15)
        mesh.rotation.z = THREE.MathUtils.lerp(mesh.rotation.z, 0, 0.15)
        mesh.position.y = THREE.MathUtils.lerp(mesh.position.y, 0, 0.15)
      }

      hen.root.rotation.y = THREE.MathUtils.damp(hen.root.rotation.y, hen.yaw, 6, dt)
      hen.root.position.y = hen.home.y

      if (hen.body) {
        hen.body.setNextKinematicTranslation({
          x: hen.root.position.x,
          y: hen.root.position.y + 0.2,
          z: hen.root.position.z,
        })
      }

      if (hen.timer <= 0) pickMode(hen)
    }
  }

  function dispose(): void {
    for (const hen of hens) {
      if (hen.body && phys) phys.removeRigidBody(hen.body)
      hen.body = null
    }
    root.parent?.remove(root)
    root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose()
        const m = o.material
        if (Array.isArray(m)) m.forEach((x) => x.dispose())
        else m.dispose()
      }
    })
  }

  return { root, update, dispose }
}

function buildFallbackHen(): THREE.Group {
  const g = new THREE.Group()
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.12, 10, 8),
    new THREE.MeshStandardMaterial({ color: '#F5F5F5', roughness: 0.8 }),
  )
  body.position.y = 0.14
  body.scale.set(1, 0.85, 1.2)
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.06, 8, 8),
    new THREE.MeshStandardMaterial({ color: '#EEEEEE', roughness: 0.7 }),
  )
  head.position.set(0, 0.24, 0.1)
  const beak = new THREE.Mesh(
    new THREE.ConeGeometry(0.025, 0.06, 6),
    new THREE.MeshStandardMaterial({ color: '#FFB74D' }),
  )
  beak.rotation.x = Math.PI / 2
  beak.position.set(0, 0.22, 0.16)
  g.add(body, head, beak)
  return g
}
