import * as THREE from 'three'
import type { PlaceEntry } from './WorldLoader'

export interface InteractiveDoorSet {
  root: THREE.Group
  update(heroPos: THREE.Vector3, dt: number): void
  dispose(): void
}

/**
 * Simple framed door panels for place `links`.
 * Opens (hinge yaw) when the hero is within ~2 m.
 */
export function createLinkDoors(place: PlaceEntry, scale = 1): InteractiveDoorSet | null {
  const links = place.links
  if (!links?.length) return null

  const root = new THREE.Group()
  root.name = 'interactive-doors'

  const frameMat = new THREE.MeshStandardMaterial({
    color: '#6D4C41',
    roughness: 0.7,
  })
  const panelMat = new THREE.MeshStandardMaterial({
    color: '#A1887F',
    roughness: 0.55,
  })

  type DoorBit = {
    pivot: THREE.Group
    openYaw: number
    current: number
    center: THREE.Vector3
  }
  const doors: DoorBit[] = []

  for (const link of links) {
    const cx = link.center.x * scale
    const cy = link.center.y * scale
    const cz = link.center.z * scale
    const facing = link.facing ?? 'front'

    const group = new THREE.Group()
    group.position.set(cx, 0, cz)
    group.name = `door-${link.id}`

    // Orient frame to the wall
    if (facing === 'left') group.rotation.y = Math.PI / 2
    else if (facing === 'right') group.rotation.y = -Math.PI / 2
    else if (facing === 'back') group.rotation.y = Math.PI

    const w = 1.05
    const h = 2.15
    const left = new THREE.Mesh(new THREE.BoxGeometry(0.1, h, 0.12), frameMat)
    left.position.set(-w / 2, h / 2, 0)
    const right = new THREE.Mesh(new THREE.BoxGeometry(0.1, h, 0.12), frameMat)
    right.position.set(w / 2, h / 2, 0)
    const top = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.1, 0.12), frameMat)
    top.position.set(0, h, 0)
    group.add(left, right, top)

    const pivot = new THREE.Group()
    pivot.position.set(-w / 2 + 0.04, 0, 0)
    const panel = new THREE.Mesh(new THREE.BoxGeometry(w - 0.12, h - 0.08, 0.06), panelMat)
    panel.position.set((w - 0.12) / 2, h / 2, 0)
    pivot.add(panel)
    group.add(pivot)
    root.add(group)

    doors.push({
      pivot,
      openYaw: -Math.PI * 0.72,
      current: 0,
      center: new THREE.Vector3(cx, cy, cz),
    })
  }

  function update(heroPos: THREE.Vector3, dt: number): void {
    for (const d of doors) {
      const near = heroPos.distanceTo(d.center) < 2.1
      const target = near ? d.openYaw : 0
      d.current = THREE.MathUtils.damp(d.current, target, 8, dt)
      d.pivot.rotation.y = d.current
    }
  }

  function dispose(): void {
    root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose()
        const m = o.material
        if (Array.isArray(m)) m.forEach((x) => x.dispose())
        else m.dispose()
      }
    })
    root.parent?.remove(root)
  }

  return { root, update, dispose }
}
