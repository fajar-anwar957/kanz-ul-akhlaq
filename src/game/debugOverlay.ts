import * as THREE from 'three'
import { movementSettings } from './movementSettings'

/**
 * Hidden FPS + draw-call overlay (toggle with F)
 * and a 1.4 m height marker beside the player (toggle with H).
 */
export interface DebugOverlay {
  root: HTMLElement
  heightMarker: THREE.Group
  visible: boolean
  heightVisible: boolean
  toggleFps(): boolean
  toggleHeightMarker(): boolean
  update(renderer: THREE.WebGLRenderer, dt: number): void
  attachMarker(parent: THREE.Object3D): void
  dispose(): void
}

export function createDebugOverlay(scene: THREE.Scene): DebugOverlay {
  const root = document.createElement('div')
  root.id = 'debug-perf'
  root.style.cssText = [
    'position:fixed',
    'top:8px',
    'left:8px',
    'z-index:9999',
    'font:12px/1.4 ui-monospace,Consolas,monospace',
    'color:#d4ffd4',
    'background:rgba(0,0,0,0.65)',
    'padding:6px 10px',
    'border-radius:6px',
    'pointer-events:none',
    'display:none',
    'white-space:pre',
  ].join(';')
  document.body.appendChild(root)

  const heightMarker = buildHeightMarker(movementSettings.capsuleHeight)
  heightMarker.visible = false
  scene.add(heightMarker)

  let visible = false
  let heightVisible = false
  let frames = 0
  let elapsed = 0
  let fps = 0
  let drawCalls = 0
  let triangles = 0

  function toggleFps(): boolean {
    visible = !visible
    root.style.display = visible ? 'block' : 'none'
    return visible
  }

  function toggleHeightMarker(): boolean {
    heightVisible = !heightVisible
    heightMarker.visible = heightVisible
    return heightVisible
  }

  function update(renderer: THREE.WebGLRenderer, dt: number): void {
    frames += 1
    elapsed += dt
    if (elapsed >= 0.5) {
      fps = frames / elapsed
      frames = 0
      elapsed = 0
      const info = renderer.info.render
      drawCalls = info.calls
      triangles = info.triangles
    }
    if (visible) {
      root.textContent =
        `FPS ${fps.toFixed(0)}\n` +
        `Draws ${drawCalls}\n` +
        `Tris ${triangles}`
    }
  }

  function attachMarker(parent: THREE.Object3D): void {
    if (heightMarker.parent !== parent) {
      heightMarker.parent?.remove(heightMarker)
      parent.add(heightMarker)
      heightMarker.position.set(0.55, 0, 0)
    }
  }

  function dispose(): void {
    root.remove()
    heightMarker.parent?.remove(heightMarker)
    disposeObject(heightMarker)
  }

  return {
    root,
    heightMarker,
    get visible() {
      return visible
    },
    get heightVisible() {
      return heightVisible
    },
    toggleFps,
    toggleHeightMarker,
    update,
    attachMarker,
    dispose,
  }
}

function buildHeightMarker(height: number): THREE.Group {
  const g = new THREE.Group()
  g.name = 'height-marker'

  const mat = new THREE.MeshBasicMaterial({
    color: 0xff4444,
    transparent: true,
    opacity: 0.85,
    depthTest: true,
  })
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, height, 8), mat)
  pole.position.y = height / 2
  g.add(pole)

  const top = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), mat)
  top.position.y = height
  g.add(top)

  const labelGeo = new THREE.PlaneGeometry(0.5, 0.18)
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 48
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'rgba(0,0,0,0.55)'
  ctx.fillRect(0, 0, 128, 48)
  ctx.fillStyle = '#fff'
  ctx.font = 'bold 28px sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(`${height.toFixed(1)} m`, 64, 34)
  const tex = new THREE.CanvasTexture(canvas)
  const label = new THREE.Mesh(
    labelGeo,
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false }),
  )
  label.position.set(0.35, height * 0.55, 0)
  g.add(label)

  return g
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose()
      const m = obj.material
      if (Array.isArray(m)) m.forEach((x) => x.dispose())
      else {
        const map = (m as THREE.MeshBasicMaterial).map
        map?.dispose()
        m.dispose()
      }
    }
  })
}
