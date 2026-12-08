import * as THREE from 'three'

/**
 * Soft glow + floating arrow over a doorway until the player goes inside.
 */
export function createEntranceCue(opts: {
  center: { x: number; y: number; z: number }
  /** Direction the arrow should point (into the door). */
  face: { x: number; z: number }
}): {
  root: THREE.Group
  update(dt: number, heroPos: THREE.Vector3): void
  dispose(): void
} {
  const root = new THREE.Group()
  root.name = 'entrance-cue'

  const cx = opts.center.x
  const cy = opts.center.y
  const cz = opts.center.z

  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xffe082,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  const glow = new THREE.Mesh(new THREE.CircleGeometry(1.35, 28), glowMat)
  glow.position.set(cx, 0.06, cz)
  glow.rotation.x = -Math.PI / 2
  root.add(glow)

  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xfff59d,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.05, 1.45, 32),
    ringMat,
  )
  ring.position.set(cx, 0.08, cz)
  ring.rotation.x = -Math.PI / 2
  root.add(ring)

  const light = new THREE.PointLight(0xffe082, 1.1, 7, 2)
  light.position.set(cx, Math.max(1.6, cy), cz)
  root.add(light)

  const len = Math.hypot(opts.face.x, opts.face.z) || 1
  const fx = opts.face.x / len
  const fz = opts.face.z / len
  // Arrow hangs above the door and points down toward the opening
  const arrow = new THREE.ArrowHelper(
    new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(cx - fx * 0.15, cy + 2.35, cz - fz * 0.15),
    0.95,
    0xffc107,
    0.32,
    0.26,
  )
  root.add(arrow)

  let t = 0
  function update(dt: number, _heroPos: THREE.Vector3): void {
    t += dt
    const bob = Math.sin(t * 2.4) * 0.18
    arrow.position.y = cy + 2.35 + bob
    glowMat.opacity = 0.28 + Math.sin(t * 3.1) * 0.1
    ringMat.opacity = 0.42 + Math.sin(t * 2.2 + 0.5) * 0.12
    light.intensity = 0.85 + Math.sin(t * 2.6) * 0.25
  }

  function dispose(): void {
    root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose()
        const m = o.material
        if (Array.isArray(m)) m.forEach((x) => x.dispose())
        else m.dispose()
      }
      if (o instanceof THREE.ArrowHelper) o.dispose()
    })
    root.parent?.remove(root)
  }

  return { root, update, dispose }
}
