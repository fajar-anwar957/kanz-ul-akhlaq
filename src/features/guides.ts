import * as THREE from 'three'

/** Floating arrow + soft sparkles for the current activity target. */

export interface GuideMarker {
  id: string
  pos: { x: number; y: number; z: number }
  actions: string[]
  /** Still in the world (not picked up / cleared). */
  live: boolean
}

export interface GuideApi {
  syncMarkers: (markers: GuideMarker[]) => void
  setCarrying: (carrying: boolean) => void
  update: (dt: number, scene: THREE.Scene | null) => void
  clear: () => void
}

function makeArrow(): THREE.Group {
  const g = new THREE.Group()
  g.name = 'feat-guide-arrow'
  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(0.14, 0.34, 8),
    new THREE.MeshStandardMaterial({
      color: 0xffe082,
      emissive: 0xffc107,
      emissiveIntensity: 0.45,
      roughness: 0.4,
    }),
  )
  cone.rotation.x = Math.PI
  g.add(cone)
  return g
}

function makeSparkle(): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 10, 8),
    new THREE.MeshStandardMaterial({
      color: 0xfff59d,
      emissive: 0xffecb3,
      emissiveIntensity: 0.7,
      transparent: true,
      opacity: 0.75,
      roughness: 0.35,
    }),
  )
  m.name = 'feat-guide-sparkle'
  return m
}

const PICK_ACTIONS = new Set(['pick_up', 'take_item', 'search', 'inspect', 'play_ball', 'kick'])
const DROP_ACTIONS = new Set(['place', 'put_down', 'put_in', 'give'])

export function createGuides(): GuideApi {
  let arrow: THREE.Group | null = null
  const sparkles: THREE.Mesh[] = []
  let markers: GuideMarker[] = []
  let carrying = false
  let bob = 0

  function ensureInScene(scene: THREE.Scene, obj: THREE.Object3D) {
    if (!obj.parent) scene.add(obj)
  }

  function clearSparkles() {
    for (const s of sparkles) s.parent?.remove(s)
    sparkles.length = 0
  }

  return {
    syncMarkers(next) {
      markers = next
    },
    setCarrying(v) {
      carrying = v
    },
    update(dt, scene) {
      if (!scene) return
      bob += dt

      const live = markers.filter((m) => m.live)
      const pickups = live.filter((m) => m.actions.some((a) => PICK_ACTIONS.has(a)))
      const drops = live.filter(
        (m) => m.actions.some((a) => DROP_ACTIONS.has(a)) && !m.actions.some((a) => PICK_ACTIONS.has(a)),
      )

      let target: GuideMarker | null = null
      if (carrying) target = drops[0] ?? null
      else target = pickups[0] ?? drops[0] ?? live[0] ?? null

      if (target) {
        if (!arrow) arrow = makeArrow()
        ensureInScene(scene, arrow)
        const y = target.pos.y + 0.85 + Math.sin(bob * 3.2) * 0.08
        arrow.position.set(target.pos.x, y, target.pos.z)
        arrow.visible = true
      } else if (arrow) {
        arrow.visible = false
      }

      // Soft sparkle only on items still waiting to be picked up
      const sparkTargets = carrying ? [] : pickups
      while (sparkles.length > sparkTargets.length) {
        const s = sparkles.pop()
        s?.parent?.remove(s)
      }
      while (sparkles.length < sparkTargets.length) {
        const s = makeSparkle()
        sparkles.push(s)
        scene.add(s)
      }
      sparkTargets.forEach((m, i) => {
        const s = sparkles[i]
        ensureInScene(scene, s)
        const pulse = 0.65 + Math.sin(bob * 4 + i) * 0.2
        s.position.set(m.pos.x, m.pos.y + 0.28 + Math.sin(bob * 3 + i) * 0.04, m.pos.z)
        s.scale.setScalar(pulse)
        ;(s.material as THREE.MeshStandardMaterial).opacity = 0.55 + Math.sin(bob * 5 + i) * 0.2
        s.visible = true
      })
    },
    clear() {
      if (arrow) {
        arrow.parent?.remove(arrow)
        arrow = null
      }
      clearSparkles()
      markers = []
      carrying = false
    },
  }
}
