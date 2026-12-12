/**
 * Instant feedback for completed hero actions: sparkle, toast, highlight, carry mesh.
 * Stars appear on the object (never on the hero's head).
 */
import * as THREE from 'three'
import { sound } from '../audio/sound'
import { createHighlightRing, disposeObject3D } from './heroProps'

export interface ActionFeedback {
  sparkleAt(worldPos: THREE.Vector3, color?: number): void
  attachCarried(itemId: string, handAnchor: THREE.Object3D): void
  clearCarried(): void
  getCarriedMesh(): THREE.Object3D | null
  celebratePlace(worldPos: THREE.Vector3): void
  highlightAt(worldPos: THREE.Vector3, color?: number, seconds?: number): void
  clearHighlight(): void
  toast(message: string, ms?: number): void
  flashSuccess(message: string, worldPos?: THREE.Vector3): void
  update(dt: number): void
  dispose(): void
}

export function createActionFeedback(scene: THREE.Scene): ActionFeedback {
  const sparks: Array<{ mesh: THREE.Points; life: number }> = []
  let carried: THREE.Object3D | null = null
  let highlight: { mesh: THREE.Mesh; life: number } | null = null
  let toastEl: HTMLDivElement | null = null
  let toastUntil = 0

  function ensureToast(): HTMLDivElement {
    if (toastEl) return toastEl
    toastEl = document.createElement('div')
    toastEl.id = 'action-feedback-toast'
    toastEl.style.cssText =
      'position:fixed;left:50%;bottom:140px;transform:translateX(-50%);' +
      'z-index:55;padding:10px 18px;border-radius:12px;pointer-events:none;' +
      'background:rgba(20,28,24,0.88);color:#fff8e7;font:600 15px/1.3 Georgia,serif;' +
      'box-shadow:0 8px 24px rgba(0,0,0,0.28);opacity:0;transition:opacity .18s;'
    document.body.appendChild(toastEl)
    return toastEl
  }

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

    highlightAt(worldPos, color = 0xfff176, seconds = 1.6) {
      this.clearHighlight()
      const mesh = createHighlightRing(color)
      mesh.position.set(worldPos.x, worldPos.y + 0.05, worldPos.z)
      scene.add(mesh)
      highlight = { mesh, life: seconds }
    },

    clearHighlight() {
      if (!highlight) return
      scene.remove(highlight.mesh)
      disposeObject3D(highlight.mesh)
      highlight = null
    },

    toast(message, ms = 1600) {
      const el = ensureToast()
      el.textContent = message
      el.style.opacity = '1'
      toastUntil = performance.now() + ms
    },

    flashSuccess(message, worldPos) {
      this.toast(message, 1800)
      if (worldPos) this.sparkleAt(worldPos, 0xa5d6a7)
      sound.play('star', 0.4)
    },

    attachCarried(itemId, handAnchor) {
      this.clearCarried()
      const geo = new THREE.BoxGeometry(0.18, 0.18, 0.18)
      const mat = new THREE.MeshStandardMaterial({
        color: itemId.toLowerCase().includes('water')
          ? 0x4fc3f7
          : itemId.toLowerCase().includes('egg')
            ? 0xfff8e1
            : itemId.toLowerCase().includes('tea')
              ? 0x8d6e63
              : 0xffcc80,
        roughness: 0.55,
      })
      carried = new THREE.Mesh(geo, mat)
      carried.name = `carried_${itemId}`
      carried.position.set(0.15, 0.05, 0.1)
      handAnchor.add(carried)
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
      if (highlight) {
        highlight.life -= dt
        const pulse = 0.7 + 0.3 * Math.sin(performance.now() * 0.01)
        ;(highlight.mesh.material as THREE.MeshBasicMaterial).opacity = pulse
        highlight.mesh.rotation.z += dt * 1.2
        if (highlight.life <= 0) this.clearHighlight()
      }
      if (toastEl && toastUntil && performance.now() > toastUntil) {
        toastEl.style.opacity = '0'
        toastUntil = 0
      }
    },

    dispose() {
      this.clearCarried()
      this.clearHighlight()
      for (const s of sparks) {
        scene.remove(s.mesh)
        s.mesh.geometry.dispose()
        ;(s.mesh.material as THREE.PointsMaterial).dispose()
      }
      sparks.length = 0
      toastEl?.remove()
      toastEl = null
    },
  }
}
