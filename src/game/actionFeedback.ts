/**
 * Instant feedback for completed hero actions: sparkle + optional carried-item mesh.
 * Stars appear on the object (never on the hero's head).
 */
import * as THREE from 'three'
import { sound } from '../audio/sound'

export interface ActionFeedback {
  sparkleAt(worldPos: THREE.Vector3, color?: number): void
  attachCarried(itemId: string, handAnchor: THREE.Object3D): void
  clearCarried(): void
  getCarriedMesh(): THREE.Object3D | null
  celebratePlace(worldPos: THREE.Vector3): void
  update(dt: number): void
  dispose(): void
}

export function createActionFeedback(scene: THREE.Scene): ActionFeedback {
  const sparks: Array<{ mesh: THREE.Points; life: number }> = []
  let carried: THREE.Object3D | null = null
  let carriedAnchor: THREE.Object3D | null = null

  function makeSpark(color: number): THREE.Points {
    const n = 18
    const positions = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 0.35
      positions[i * 3 + 1] = Math.random() * 0.45
      positions[i * 3 + 2] = (Math.random() - 0.5) * 0.35
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const mat = new THREE.PointsMaterial({
      color,
      size: 0.12,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    })
    return new THREE.Points(geo, mat)
  }

  return {
    sparkleAt(worldPos, color = 0xffd54f) {
      const mesh = makeSpark(color)
      mesh.position.copy(worldPos)
      mesh.position.y += 0.35
      scene.add(mesh)
      sparks.push({ mesh, life: 0.7 })
      sound.play('chime', 0.35)
    },

    celebratePlace(worldPos) {
      this.sparkleAt(worldPos, 0x81d4fa)
      sound.play('pop', 0.4)
    },

    attachCarried(itemId, handAnchor) {
      this.clearCarried()
      const geo = new THREE.BoxGeometry(0.18, 0.18, 0.18)
      const mat = new THREE.MeshStandardMaterial({
        color: itemId.toLowerCase().includes('water') ? 0x4fc3f7 : 0xffcc80,
        roughness: 0.55,
      })
      carried = new THREE.Mesh(geo, mat)
      carried.name = `carried_${itemId}`
      carried.position.set(0.15, 0.05, 0.1)
      handAnchor.add(carried)
      carriedAnchor = handAnchor
      sound.playPickup(0.5)
    },

    clearCarried() {
      if (carried) {
        carried.parent?.remove(carried)
        ;(carried as THREE.Mesh).geometry?.dispose?.()
        const m = (carried as THREE.Mesh).material
        if (m && !Array.isArray(m)) m.dispose()
        carried = null
      }
      carriedAnchor = null
    },

    getCarriedMesh() {
      return carried
    },

    update(dt) {
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i]
        s.life -= dt
        s.mesh.position.y += dt * 0.55
        const mat = s.mesh.material as THREE.PointsMaterial
        mat.opacity = Math.max(0, s.life / 0.7)
        if (s.life <= 0) {
          scene.remove(s.mesh)
          s.mesh.geometry.dispose()
          mat.dispose()
          sparks.splice(i, 1)
        }
      }
    },

    dispose() {
      this.clearCarried()
      for (const s of sparks) {
        scene.remove(s.mesh)
        s.mesh.geometry.dispose()
        ;(s.mesh.material as THREE.PointsMaterial).dispose()
      }
      sparks.length = 0
    },
  }
}
