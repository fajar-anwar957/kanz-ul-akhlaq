import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'

/** Skip tiny decorations — no collider. */
const MIN_COLLIDER_EXTENT = 0.4
/** Ignore enormous junk AABBs (sky/dome catch-alls). */
const MAX_COLLIDER_EXTENT = 120

/** Decorations that must never block walking. */
const SKIP_NAME =
  /glass|pane|window|decal|leaf|leaves|foliage|particle|vfx|sprite|billboard|light|flare|corona|flower|rug|carpet|mat\b|prayer.?mat|curtain|cloth|paper|marking|kerb|curb|plant|bush|shrub|sign|poster|painting|frame\b/i

const FLOOR_NAME =
  /floor|ground|terrain|road|path|pavement|sidewalk|yard|grass|soil|earth|plaza|courtyard|plane|slab|mesh-0/i

const STRUCTURAL =
  /wall|ceil|roof|door|stair|step|building|house|fence|gate|pillar|column|rock|car|vehicle|bench|table|desk|sofa|chair|counter|cabinet|shelf|bed|furniture/i

export interface WorldColliderSet {
  colliders: RAPIER.Collider[]
  debugRoot: THREE.Group
  /** Estimated playable floor Y under the world origin. */
  floorY: number
  /** Axis-aligned play bounds (XZ). */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  dispose: () => void
}

/**
 * Static colliders: thin floor slabs + tight cuboids for walls / big props.
 * Always adds an invisible play-area floor so the player cannot fall forever.
 */
export function createWorldColliders(
  physics: RAPIER.World,
  root: THREE.Object3D,
  opts?: { preferFloorY?: number },
): WorldColliderSet {
  root.updateMatrixWorld(true)

  const colliders: RAPIER.Collider[] = []
  const debugRoot = new THREE.Group()
  debugRoot.name = 'collider-debug'
  debugRoot.visible = false

  const wireMat = new THREE.LineBasicMaterial({
    color: 0x00ff88,
    transparent: true,
    opacity: 0.55,
    depthTest: true,
  })
  const floorWireMat = new THREE.LineBasicMaterial({
    color: 0x44aaff,
    transparent: true,
    opacity: 0.4,
    depthTest: true,
  })

  const worldBox = new THREE.Box3().setFromObject(root)
  const worldSize = worldBox.getSize(new THREE.Vector3())
  const worldCenter = worldBox.getCenter(new THREE.Vector3())
  const preferY = opts?.preferFloorY

  let floorYSamples: number[] = []
  let floorAdded = false

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return

    const box = new THREE.Box3().setFromObject(obj)
    if (box.isEmpty()) return
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    const name = `${obj.name} ${obj.parent?.name ?? ''}`

    // Floor / ground meshes → thin walkable slabs (even if named grass)
    if (isFloorMesh(name, size, box, worldBox, preferY)) {
      const y = box.max.y
      // Ignore deep underground slabs far below the intended play height
      if (preferY !== undefined && y < preferY - 2.5) return
      floorYSamples.push(y)
      const hx = Math.max(size.x / 2, 0.5)
      const hz = Math.max(size.z / 2, 0.5)
      const c = physics.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, 0.12, hz)
          .setTranslation(center.x, y - 0.12, center.z)
          .setFriction(0.95)
          .setRestitution(0),
      )
      colliders.push(c)
      debugRoot.add(makeWireBox(center.x, y - 0.12, center.z, hx * 2, 0.24, hz * 2, floorWireMat))
      floorAdded = true
      return
    }

    if (!shouldColliderize(obj, name, size)) return

    // Hollow room shells → floor slab only (never a solid blocking box)
    const volume = size.x * size.y * size.z
    const span = Math.max(size.x, size.z)
    if (span > 6 && size.y > 2 && volume > 80) {
      const y = box.min.y
      floorYSamples.push(y)
      const c = physics.createCollider(
        RAPIER.ColliderDesc.cuboid(size.x / 2, 0.15, size.z / 2)
          .setTranslation(center.x, y + 0.15, center.z)
          .setFriction(0.9)
          .setRestitution(0),
      )
      colliders.push(c)
      debugRoot.add(
        makeWireBox(center.x, y + 0.15, center.z, size.x, 0.3, size.z, floorWireMat),
      )
      floorAdded = true
      return
    }

    // Tall thin walls / furniture: tight AABB
    const c = physics.createCollider(
      RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2)
        .setTranslation(center.x, center.y, center.z)
        .setFriction(0.85)
        .setRestitution(0),
    )
    colliders.push(c)
    debugRoot.add(makeWireBox(center.x, center.y, center.z, size.x, size.y, size.z, wireMat))
  })

  // Floor level from samples, else authored spawn height, else world bottom
  let floorY =
    floorYSamples.length > 0
      ? median(floorYSamples)
      : preferY !== undefined
        ? preferY
        : Number.isFinite(worldBox.min.y)
          ? worldBox.min.y
          : 0
  // Never sink the play floor far below the authored spawn
  if (preferY !== undefined && floorY < preferY - 1.5) {
    floorY = preferY
  }

  // Invisible play-area floor covering the whole walkable region
  const playW = Math.max(worldSize.x, 16) + 8
  const playD = Math.max(worldSize.z, 16) + 8
  const cover = physics.createCollider(
    RAPIER.ColliderDesc.cuboid(playW / 2, 0.25, playD / 2)
      .setTranslation(worldCenter.x, floorY - 0.25, worldCenter.z)
      .setFriction(1)
      .setRestitution(0),
  )
  colliders.push(cover)
  debugRoot.add(
    makeWireBox(worldCenter.x, floorY - 0.25, worldCenter.z, playW, 0.5, playD, floorWireMat),
  )

  if (!floorAdded && Number.isFinite(worldBox.min.y)) {
    // Extra safety under everything
    const safety = physics.createCollider(
      RAPIER.ColliderDesc.cuboid(playW / 2 + 4, 0.2, playD / 2 + 4)
        .setTranslation(worldCenter.x, worldBox.min.y - 0.3, worldCenter.z)
        .setFriction(0.9),
    )
    colliders.push(safety)
  }

  // Invisible boundary walls so the player cannot leave the useful area
  const margin = 1.5
  const minX = worldCenter.x - playW / 2 + margin
  const maxX = worldCenter.x + playW / 2 - margin
  const minZ = worldCenter.z - playD / 2 + margin
  const maxZ = worldCenter.z + playD / 2 - margin
  const wallH = 4
  const wallT = 0.4
  const midY = floorY + wallH / 2
  const walls: Array<[number, number, number, number, number, number]> = [
    [worldCenter.x, midY, minZ - wallT / 2, playW / 2, wallH / 2, wallT / 2],
    [worldCenter.x, midY, maxZ + wallT / 2, playW / 2, wallH / 2, wallT / 2],
    [minX - wallT / 2, midY, worldCenter.z, wallT / 2, wallH / 2, playD / 2],
    [maxX + wallT / 2, midY, worldCenter.z, wallT / 2, wallH / 2, playD / 2],
  ]
  for (const [x, y, z, hx, hy, hz] of walls) {
    colliders.push(
      physics.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(0.2),
      ),
    )
  }

  return {
    colliders,
    debugRoot,
    floorY,
    bounds: { minX, maxX, minZ, maxZ },
    dispose: () => {
      for (const c of colliders) {
        if (c.isValid()) physics.removeCollider(c, true)
      }
      colliders.length = 0
      debugRoot.traverse((o) => {
        if (o instanceof THREE.LineSegments) {
          o.geometry.dispose()
          ;(o.material as THREE.Material).dispose()
        }
      })
      debugRoot.clear()
    },
  }
}

function isFloorMesh(
  name: string,
  size: THREE.Vector3,
  box: THREE.Box3,
  worldBox: THREE.Box3,
  preferY?: number,
): boolean {
  const flat = size.y < 0.55 || size.y < Math.max(size.x, size.z) * 0.08
  const wide = Math.max(size.x, size.z) >= 1.2
  if (!flat || !wide) return false

  // Never treat ceilings / roofs as floors
  if (/ceil|roof|sky/i.test(name)) return false

  // Prefer floors near authored spawn height when provided
  if (preferY !== undefined) {
    if (box.max.y < preferY - 2.5 || box.max.y > preferY + 2.5) return false
  } else {
    // Must sit near the bottom of the place (not a ceiling slab)
    const worldHeight = Math.max(0.5, worldBox.max.y - worldBox.min.y)
    const nearBottom = box.max.y <= worldBox.min.y + Math.min(1.8, worldHeight * 0.35)
    if (!nearBottom) return false
  }

  // Named floors / grounds / roads always count when near bottom
  if (FLOOR_NAME.test(name)) return true

  // Large flat pieces near the bottom of the world are floors
  if (Math.max(size.x, size.z) >= 2.5) return true

  // Very thin large planes
  if (size.y <= 0.25 && Math.max(size.x, size.z) >= 3) return true

  return false
}

function shouldColliderize(mesh: THREE.Mesh, name: string, size: THREE.Vector3): boolean {
  if (SKIP_NAME.test(name) && !STRUCTURAL.test(name) && !FLOOR_NAME.test(name)) {
    return false
  }

  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
  for (const m of mats) {
    if (!m) continue
    if ('opacity' in m && typeof m.opacity === 'number' && m.opacity < 0.35) return false
    if ('transparent' in m && m.transparent && 'opacity' in m && (m.opacity as number) < 0.6) {
      if (/glass|window|pane/i.test(name) || /glass/i.test(m.name || '')) return false
    }
  }

  const extent = Math.max(size.x, size.y, size.z)
  if (extent < MIN_COLLIDER_EXTENT) return false
  if (extent > MAX_COLLIDER_EXTENT) return false

  const isLarge = extent >= 0.7
  const isFurniture =
    Math.max(size.x, size.z) >= 0.55 && size.y >= 0.35 && size.y <= 2.8
  const isStructural =
    STRUCTURAL.test(name) || size.y >= 1.4 || Math.max(size.x, size.z) >= 2.5

  if (!isLarge && !isFurniture && !isStructural) return false

  const pos = mesh.geometry.getAttribute('position')
  if (!pos || pos.count < 3) return false

  return true
}

function makeWireBox(
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  mat: THREE.LineBasicMaterial,
): THREE.LineSegments {
  const geo = new THREE.BoxGeometry(w, h, d)
  const wire = new THREE.LineSegments(new THREE.WireframeGeometry(geo), mat)
  wire.position.set(x, y, z)
  wire.frustumCulled = false
  geo.dispose()
  return wire
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}
