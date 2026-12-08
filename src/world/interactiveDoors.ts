import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import type { PlaceEntry } from './WorldLoader'

export interface InteractiveDoorSet {
  root: THREE.Group
  update(heroPos: THREE.Vector3, dt: number): void
  /** Swing open the nearest closed door; removes its collider. */
  tryOpenNearest(heroPos: THREE.Vector3, radius?: number): boolean
  /** True if any door is currently open. */
  anyOpen(): boolean
  dispose(): void
}

type DoorBit = {
  id: string
  pivot: THREE.Group
  openYaw: number
  current: number
  center: THREE.Vector3
  open: boolean
  collider: RAPIER.Collider | null
  body: RAPIER.RigidBody | null
}

export interface LinkDoorOptions {
  /**
   * When the place already has a real GLB doorway, keep only invisible
   * colliders (no coloured frames / panels).
   */
  visible?: boolean
}

/**
 * Link-door blockers for place `links`.
 * With a real 3D world, meshes stay invisible — colliders + zone triggers only.
 */
export function createLinkDoors(
  place: PlaceEntry,
  scale = 1,
  physics?: RAPIER.World | null,
  opts?: LinkDoorOptions,
): InteractiveDoorSet | null {
  const links = place.links
  if (!links?.length) return null

  const visible = opts?.visible === true
  const root = new THREE.Group()
  root.name = 'interactive-doors'

  const frameMat = new THREE.MeshStandardMaterial({
    color: '#6D4C41',
    roughness: 0.7,
    visible,
  })
  const panelMat = new THREE.MeshStandardMaterial({
    color: '#A1887F',
    roughness: 0.55,
    visible,
  })

  const doors: DoorBit[] = []

  for (const link of links) {
    const cx = link.center.x * scale
    const cy = link.center.y * scale
    const cz = link.center.z * scale
    const facing = link.facing ?? 'front'

    const group = new THREE.Group()
    group.position.set(cx, 0, cz)
    group.name = `door-${link.id}`
    group.userData.doorId = link.id
    group.userData.openable = true
    group.visible = visible

    if (facing === 'left') group.rotation.y = Math.PI / 2
    else if (facing === 'right') group.rotation.y = -Math.PI / 2
    else if (facing === 'back') group.rotation.y = Math.PI

    const w = 1.05
    const h = 2.15
    const left = new THREE.Mesh(new THREE.BoxGeometry(0.1, h, 0.12), frameMat)
    left.position.set(-w / 2, h / 2, 0)
    left.name = 'door_frame'
    const right = new THREE.Mesh(new THREE.BoxGeometry(0.1, h, 0.12), frameMat)
    right.position.set(w / 2, h / 2, 0)
    right.name = 'door_frame'
    const top = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.1, 0.12), frameMat)
    top.position.set(0, h, 0)
    top.name = 'door_frame'
    group.add(left, right, top)

    const pivot = new THREE.Group()
    pivot.position.set(-w / 2 + 0.04, 0, 0)
    const panel = new THREE.Mesh(new THREE.BoxGeometry(w - 0.12, h - 0.08, 0.06), panelMat)
    panel.position.set((w - 0.12) / 2, h / 2, 0)
    panel.name = `door_panel_${link.id}`
    pivot.add(panel)
    group.add(pivot)
    root.add(group)

    let collider: RAPIER.Collider | null = null
    let body: RAPIER.RigidBody | null = null
    if (physics) {
      body = physics.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(cx, h / 2, cz),
      )
      const hx = facing === 'left' || facing === 'right' ? 0.08 : (w - 0.1) / 2
      const hz = facing === 'left' || facing === 'right' ? (w - 0.1) / 2 : 0.08
      collider = physics.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, h / 2, hz).setFriction(0.8).setRestitution(0),
        body,
      )
    }

    doors.push({
      id: link.id,
      pivot,
      openYaw: -Math.PI * 0.72,
      current: 0,
      center: new THREE.Vector3(cx, cy, cz),
      open: false,
      collider,
      body,
    })
  }

  function removeCollider(d: DoorBit): void {
    if (!physics || !d.collider) return
    physics.removeCollider(d.collider, true)
    d.collider = null
    if (d.body) {
      physics.removeRigidBody(d.body)
      d.body = null
    }
  }

  function update(_heroPos: THREE.Vector3, dt: number): void {
    if (!visible) return
    for (const d of doors) {
      const target = d.open ? d.openYaw : 0
      d.current = THREE.MathUtils.damp(d.current, target, 8, dt)
      d.pivot.rotation.y = d.current
    }
  }

  function tryOpenNearest(heroPos: THREE.Vector3, radius = 2.2): boolean {
    let best: DoorBit | null = null
    let bestD = radius
    for (const d of doors) {
      if (d.open) continue
      const dist = heroPos.distanceTo(d.center)
      if (dist < bestD) {
        bestD = dist
        best = d
      }
    }
    if (!best) {
      return doors.some((d) => d.open && heroPos.distanceTo(d.center) < radius)
    }
    best.open = true
    removeCollider(best)
    return true
  }

  function anyOpen(): boolean {
    return doors.some((d) => d.open)
  }

  function dispose(): void {
    for (const d of doors) removeCollider(d)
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

  return { root, update, tryOpenNearest, anyOpen, dispose }
}
