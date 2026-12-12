import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { movementSettings } from '../game/movementSettings'

/** Never blocking: rugs, posters, leaves, glass panes, etc. */
const SKIP_NAME =
  /rug|carpet|mat\b|prayer.?mat|poster|painting|picture|decal|leaf|leaves|foliage|grass_card|grass_blade|plant_card|particle|vfx|sprite|billboard|flare|corona|glass|pane\b|window|curtain|cloth|paper|marking|sky|cloud|skirting|baseboard|tile\b|kerb|curb|trim\b|moulding|molding|threshold|door.?frame|doorframe|door.?sill|zebra.?paint|crosswalk.?paint/i

/** Portal openings — walkable; zone triggers load the next place. */
const DOOR_OPEN =
  /doorway|door_frame|archway|portal|entrance_opening|exit_frame|door_spot|lr_door/i

/** Explicit walkable surfaces (roads are NOT walkable — see ROAD_NAME). */
const FLOOR_NAME =
  /floor|ground|terrain|path|pavement|sidewalk|plaza|park_ground|yard|slab|carpet_floor|zebra|crosswalk|crossing/i

/** City carriageway — blocked except at zebra / crosswalk meshes. */
const ROAD_NAME = /\broad_|\broad\b|street_lane|asphalt|carriageway/i

/** Crossings that stay walkable even when named like road pieces. */
const ZEBRA_NAME = /zebra|crosswalk|crossing/i

/** Explicit blockers (walls, furniture, cars, buildings, trees, planters, benches). */
const BLOCK_NAME =
  /wall|fence|hedge|pillar|column|furniture|sofa|couch|chair|cadeira|mesa|banco|bench|bus_stop|table|bed|desk|cabinet|shelf|bookcase|fridge|stove|car_|futuristic_car|\bcar\b|vehicle|building|house|tower|tree|trunk|trunk_only|oak|pine|palm|planter|flower.?pot|\bpot\b|bush|fountain|trash|traffic_light|fence_post|gate_post|railing|counter|island|cupboard|wardrobe|tv\b|bathtub|toilet|sink_unit|board|quadro|cerca|eco_building|regular_building/i

/** Outdoor building shells get a solid footprint (not floor-only). */
const OUTDOOR_BUILDING =
  /eco_building|regular_building|twistedtower|building|house|tower|mosque_exterior/i

/** Autostep height — anything shorter never blocks walking. */
const NON_BLOCK_HEIGHT = movementSettings.maxStepHeight

/** Very heavy meshes get triangle thinning for the collider only. */
const MAX_TRIANGLES = 4000

export type ColliderKind = 'floor' | 'block'

export interface WorldColliderSet {
  colliders: RAPIER.Collider[]
  body: RAPIER.RigidBody
  debugRoot: THREE.Group
  /** Estimated playable floor Y under the world origin. */
  floorY: number
  /** Axis-aligned play bounds (XZ). */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  /** Rapier collider handle → source mesh name. */
  colliderNames: Map<number, string>
  /** Rapier collider handle → floor vs block. */
  colliderKinds: Map<number, ColliderKind>
  /** Lookup blocking mesh name near a world point (debug). */
  findBlockingNameNear(x: number, y: number, z: number, radius?: number): string | null
  dispose: () => void
}

/**
 * Static world colliders from real GLB meshes (one fixed body).
 * Floors are walkable slabs; solids block; low / decorative meshes are skipped.
 */
export function createWorldColliders(
  physics: RAPIER.World,
  root: THREE.Object3D,
  opts?: { preferFloorY?: number; preferSpawn?: { x: number; y: number; z: number } },
): WorldColliderSet {
  root.updateMatrixWorld(true)

  const colliders: RAPIER.Collider[] = []
  const colliderNames = new Map<number, string>()
  const colliderKinds = new Map<number, ColliderKind>()
  const debugRoot = new THREE.Group()
  debugRoot.name = 'collider-debug'
  debugRoot.visible = false

  const floorMat = new THREE.MeshBasicMaterial({
    color: 0x22cc66,
    wireframe: true,
    transparent: true,
    opacity: 0.4,
    depthTest: true,
  })
  const blockMat = new THREE.MeshBasicMaterial({
    color: 0xff3344,
    wireframe: true,
    transparent: true,
    opacity: 0.45,
    depthTest: true,
  })

  const worldBox = new THREE.Box3().setFromObject(root)
  const preferY = opts?.preferFloorY
  void opts?.preferSpawn

  const body = physics.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, 0, 0))

  const floorYSamples: number[] = []
  let meshCount = 0

  function track(
    c: RAPIER.Collider,
    name: string,
    kind: ColliderKind,
  ): void {
    colliders.push(c)
    colliderNames.set(c.handle, name)
    colliderKinds.set(c.handle, kind)
  }

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return
    if (obj instanceof THREE.InstancedMesh) {
      addInstancedMesh(
        obj,
        physics,
        body,
        track,
        debugRoot,
        floorMat,
        blockMat,
        floorYSamples,
        preferY,
      )
      return
    }

    const box = new THREE.Box3().setFromObject(obj)
    if (box.isEmpty()) return
    const size = box.getSize(new THREE.Vector3())
    const name = cleanName(`${obj.name} ${obj.parent?.name ?? ''}`)

    const role = classifyMesh(name, size, box, preferY)
    if (role === 'skip') return

    const volume = size.x * size.y * size.z
    const span = Math.max(size.x, size.z)
    const minSpan = Math.min(size.x, size.z)
    const center = box.getCenter(new THREE.Vector3())

    // City roads: solid barrier so Yusuf stays on pavement / plaza / park.
    // Road tiles that overlap a zebra crossing stay walkable.
    if (role === 'road') {
      const floorY = preferY !== undefined ? Math.min(box.max.y, preferY + 0.05) : box.max.y
      floorYSamples.push(floorY)
      if (roadOverlapsZebra(root, box)) {
        const floor = physics.createCollider(
          RAPIER.ColliderDesc.cuboid(size.x / 2, 0.12, size.z / 2)
            .setTranslation(center.x, floorY - 0.12, center.z)
            .setFriction(0.95)
            .setRestitution(0),
          body,
        )
        track(floor, `${name}:zebra-road`, 'floor')
        addDebugBox(
          debugRoot,
          floorMat,
          center.x,
          floorY - 0.12,
          center.z,
          size.x,
          0.24,
          size.z,
          `${name}:zebra-road`,
        )
        meshCount++
        return
      }
      const barrierH = 1.15
      const hy = barrierH / 2
      const c = physics.createCollider(
        RAPIER.ColliderDesc.cuboid(
          Math.max(0.2, size.x * 0.48),
          hy,
          Math.max(0.2, size.z * 0.48),
        )
          .setTranslation(center.x, floorY + hy, center.z)
          .setFriction(0.85)
          .setRestitution(0),
        body,
      )
      track(c, `${name}:road-barrier`, 'block')
      addDebugBox(
        debugRoot,
        blockMat,
        center.x,
        floorY + hy,
        center.z,
        Math.max(0.4, size.x * 0.96),
        barrierH,
        Math.max(0.4, size.z * 0.96),
        `${name}:road-barrier`,
      )
      meshCount++
      return
    }

    // Outdoor buildings / cars / large props: solid footprint (never walk-through)
    if (
      role === 'block' &&
      OUTDOOR_BUILDING.test(name) &&
      span > 3 &&
      size.y > 1.5
    ) {
      addCuboidProxy(physics, body, track, debugRoot, blockMat, box, size, name || 'building')
      floorYSamples.push(box.min.y)
      meshCount++
      return
    }

    // Huge indoor room shells: floor only (real wall meshes still block below).
    // Outdoor buildings already handled above so city towers stay solid.
    const isShell =
      role === 'block' &&
      ((volume > 40 && span > 6) ||
        (span > 10 && size.y > 2.2 && minSpan > 2.5) ||
        (/room|interior|exterior/i.test(name) && span > 8 && !OUTDOOR_BUILDING.test(name)))
    if (isShell) {
      const floorY = preferY ?? box.min.y
      const cx = (box.min.x + box.max.x) / 2
      const cz = (box.min.z + box.max.z) / 2
      const floor = physics.createCollider(
        RAPIER.ColliderDesc.cuboid(size.x / 2, 0.12, size.z / 2)
          .setTranslation(cx, floorY - 0.12, cz)
          .setFriction(0.95)
          .setRestitution(0),
        body,
      )
      track(floor, `${name}:shell-floor`, 'floor')
      addDebugBox(debugRoot, floorMat, cx, floorY - 0.12, cz, size.x, 0.24, size.z, `${name}:shell-floor`)
      floorYSamples.push(floorY)
      meshCount++
      return
    }

    if (role === 'floor') {
      const y = preferY !== undefined ? Math.min(box.max.y, preferY + 0.05) : box.max.y
      const c = physics.createCollider(
        RAPIER.ColliderDesc.cuboid(size.x / 2, 0.12, size.z / 2)
          .setTranslation(
            box.getCenter(new THREE.Vector3()).x,
            y - 0.12,
            box.getCenter(new THREE.Vector3()).z,
          )
          .setFriction(0.95)
          .setRestitution(0),
        body,
      )
      track(c, name || 'floor', 'floor')
      addDebugBox(
        debugRoot,
        floorMat,
        box.getCenter(new THREE.Vector3()).x,
        y - 0.12,
        box.getCenter(new THREE.Vector3()).z,
        size.x,
        0.24,
        size.z,
        name || 'floor',
      )
      floorYSamples.push(y)
      meshCount++
      return
    }

    // Blocking solids — cuboid for props; for large wall-like meshes prefer thin
    // cuboids on the AABB (hollow room volumes must NEVER become a solid trimesh blob).
    const looksLikeWall =
      /wall|fence|railing|pillar|column/i.test(name) ||
      (size.y > 1.2 && Math.min(size.x, size.z) < 0.7 && Math.max(size.x, size.z) > 1.2)

    if (span > 8 && size.y > 2 && minSpan > 3) {
      // Oversized volume left after shell filter — floor only, skip solid fill
      meshCount++
      return
    }

    if (looksLikeWall || (span <= 6 && size.y <= 4)) {
      addCuboidProxy(physics, body, track, debugRoot, blockMat, box, size, name || 'prop')
      meshCount++
      return
    }

    // Remaining large irregular meshes: trimesh surface (not a filled AABB)
    const built = meshToTrimesh(obj)
    if (!built) {
      addCuboidProxy(physics, body, track, debugRoot, blockMat, box, size, name || 'prop')
      meshCount++
      return
    }

    const desc = RAPIER.ColliderDesc.trimesh(built.vertices, built.indices)
      .setFriction(0.85)
      .setRestitution(0)
    if (!desc) {
      addCuboidProxy(physics, body, track, debugRoot, blockMat, box, size, name || 'prop')
    } else {
      const c = physics.createCollider(desc, body)
      track(c, name || 'trimesh', 'block')
      addDebugMesh(debugRoot, built.vertices, built.indices, blockMat, name || 'trimesh')
    }
    meshCount++
  })

  let floorY =
    floorYSamples.length > 0
      ? median(floorYSamples)
      : preferY !== undefined
        ? preferY
        : worldBox.min.y
  if (preferY !== undefined && Number.isFinite(preferY)) {
    if (Math.abs(floorY - preferY) > 1.5) floorY = preferY
  }

  // Tight play bounds (no huge invisible pad walls in open space)
  const pad = 1.2
  const bounds = {
    minX: worldBox.min.x - pad,
    maxX: worldBox.max.x + pad,
    minZ: worldBox.min.z - pad,
    maxZ: worldBox.max.z + pad,
  }
  const spanX = Math.max(12, bounds.maxX - bounds.minX)
  const spanZ = Math.max(12, bounds.maxZ - bounds.minZ)

  // Soft safety floor only (never tall invisible walls)
  const floorCol = physics.createCollider(
    RAPIER.ColliderDesc.cuboid(spanX / 2, 0.15, spanZ / 2)
      .setTranslation(
        (bounds.minX + bounds.maxX) / 2,
        floorY - 0.15,
        (bounds.minZ + bounds.maxZ) / 2,
      )
      .setFriction(0.95)
      .setRestitution(0),
    body,
  )
  track(floorCol, 'safety-floor', 'floor')
  addDebugBox(
    debugRoot,
    floorMat,
    (bounds.minX + bounds.maxX) / 2,
    floorY - 0.15,
    (bounds.minZ + bounds.maxZ) / 2,
    spanX,
    0.3,
    spanZ,
    'safety-floor',
  )

  if (meshCount === 0) {
    console.warn('[colliders] no mesh colliders built — only safety floor')
  }

  function findBlockingNameNear(
    x: number,
    y: number,
    z: number,
    radius = 0.55,
  ): string | null {
    let best: string | null = null
    let bestD = radius
    for (const c of colliders) {
      if (colliderKinds.get(c.handle) !== 'block') continue
      const t = c.translation()
      const d = Math.hypot(t.x - x, t.z - z)
      const dy = Math.abs(t.y - (y + 0.7))
      if (d < bestD && dy < 1.6) {
        bestD = d
        best = colliderNames.get(c.handle) ?? null
      }
    }
    return best
  }

  return {
    colliders,
    body,
    debugRoot,
    floorY,
    bounds,
    colliderNames,
    colliderKinds,
    findBlockingNameNear,
    dispose: () => {
      for (const c of colliders) {
        physics.removeCollider(c, true)
      }
      physics.removeRigidBody(body)
      debugRoot.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose()
          const m = o.material
          if (Array.isArray(m)) m.forEach((x) => x.dispose())
          else m.dispose()
        }
      })
      debugRoot.clear()
      colliderNames.clear()
      colliderKinds.clear()
    },
  }
}

type MeshRole = 'floor' | 'block' | 'skip' | 'road'

function classifyMesh(
  name: string,
  size: THREE.Vector3,
  box: THREE.Box3,
  preferY?: number,
): MeshRole {
  if (DOOR_OPEN.test(name)) return 'skip'
  if (SKIP_NAME.test(name) && !ZEBRA_NAME.test(name)) return 'skip'

  const extent = Math.max(size.x, size.y, size.z)
  if (extent < 0.08) return 'skip'
  if (extent > 200) return 'skip'

  // Zebra / crosswalk strips stay walkable
  if (ZEBRA_NAME.test(name)) return 'floor'

  // Carriageway: not walkable (barrier volume), except zebra above
  if (ROAD_NAME.test(name)) return 'road'

  // Thin flat items on floor or wall — never block
  const minDim = Math.min(size.x, size.y, size.z)
  if (minDim < 0.04) {
    const flatOnFloor =
      size.y <= 0.04 && (preferY === undefined || box.max.y <= preferY + 0.25)
    const flatOnWall = Math.min(size.x, size.z) <= 0.04 && size.y > 0.2
    if (flatOnFloor || flatOnWall) return 'skip'
  }

  // Named floors / ground / pavement / plaza
  if (FLOOR_NAME.test(name)) return 'floor'

  // Large flat slabs → walkable floor (skip upper storeys so heroes stay on ground)
  const span = Math.max(size.x, size.z)
  if (size.y < 0.55 && span >= 2) {
    if (preferY !== undefined && box.min.y > preferY + 1.35) return 'skip'
    return 'floor'
  }
  // Upper-floor platforms / balconies — never walkable
  if (preferY !== undefined && box.min.y > preferY + 1.6 && size.y < 1.2) return 'skip'

  // Explicit blocker names (cars, buildings, trees, planters, benches, …)
  if (BLOCK_NAME.test(name)) return 'block'

  // Anything shorter than autostep is never a blocker (curbs, mats, small decor)
  if (size.y < NON_BLOCK_HEIGHT) {
    // Exception: thin tall-ish posts already handled; short wide platforms as floor
    if (span >= 1.5 && size.y < 0.2) return 'floor'
    return 'skip'
  }

  // Default: solid enough to block
  if (size.y >= NON_BLOCK_HEIGHT) return 'block'
  return 'skip'
}

function cleanName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim()
}

/** True when a road AABB overlaps a decorated zebra / crosswalk mesh. */
function roadOverlapsZebra(root: THREE.Object3D, roadBox: THREE.Box3): boolean {
  let hit = false
  root.traverse((obj) => {
    if (hit || !(obj instanceof THREE.Mesh)) return
    const n = cleanName(`${obj.name} ${obj.parent?.name ?? ''}`)
    if (!ZEBRA_NAME.test(n)) return
    const b = new THREE.Box3().setFromObject(obj)
    if (b.isEmpty()) return
    // Expand zebra slightly so adjacent road tiles open for crossing
    b.min.x -= 0.35
    b.max.x += 0.35
    b.min.z -= 0.35
    b.max.z += 0.35
    if (roadBox.intersectsBox(b)) hit = true
  })
  return hit
}

/** World-space trimesh from a mesh, with optional triangle thinning. */
function meshToTrimesh(
  mesh: THREE.Mesh,
): { vertices: Float32Array; indices: Uint32Array } | null {
  const geom = mesh.geometry
  const pos = geom.getAttribute('position')
  if (!pos || pos.count < 3) return null

  mesh.updateWorldMatrix(true, false)
  const matrix = mesh.matrixWorld

  const index = geom.index
  const triCount = index ? index.count / 3 : Math.floor(pos.count / 3)
  if (!Number.isFinite(triCount) || triCount < 1) return null

  const step = triCount > MAX_TRIANGLES ? Math.ceil(triCount / MAX_TRIANGLES) : 1
  const outTris = Math.ceil(triCount / step)
  const vertices = new Float32Array(outTris * 9)
  const indices = new Uint32Array(outTris * 3)
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()

  let w = 0
  let ii = 0
  for (let t = 0; t < triCount; t += step) {
    const i0 = index ? index.getX(t * 3) : t * 3
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2
    a.fromBufferAttribute(pos, i0).applyMatrix4(matrix)
    b.fromBufferAttribute(pos, i1).applyMatrix4(matrix)
    c.fromBufferAttribute(pos, i2).applyMatrix4(matrix)
    ab.subVectors(b, a)
    ac.subVectors(c, a)
    if (ab.cross(ac).lengthSq() < 1e-10) continue
    vertices[w++] = a.x
    vertices[w++] = a.y
    vertices[w++] = a.z
    vertices[w++] = b.x
    vertices[w++] = b.y
    vertices[w++] = b.z
    vertices[w++] = c.x
    vertices[w++] = c.y
    vertices[w++] = c.z
    indices[ii] = ii
    ii++
    indices[ii] = ii
    ii++
    indices[ii] = ii
    ii++
  }

  if (w < 9) return null
  return {
    vertices: vertices.subarray(0, w),
    indices: indices.subarray(0, ii),
  }
}

type TrackFn = (c: RAPIER.Collider, name: string, kind: ColliderKind) => void

function addCuboidProxy(
  physics: RAPIER.World,
  body: RAPIER.RigidBody,
  track: TrackFn,
  debugRoot: THREE.Group,
  wireMat: THREE.MeshBasicMaterial,
  box: THREE.Box3,
  size: THREE.Vector3,
  name: string,
): void {
  const center = box.getCenter(new THREE.Vector3())
  // Slight shrink so doorways / walk gaps stay open
  const hx = Math.max(0.06, size.x * 0.48)
  const hy = Math.max(0.06, size.y * 0.48)
  const hz = Math.max(0.06, size.z * 0.48)
  const c = physics.createCollider(
    RAPIER.ColliderDesc.cuboid(hx, hy, hz)
      .setTranslation(center.x, center.y, center.z)
      .setFriction(0.85)
      .setRestitution(0),
    body,
  )
  track(c, name, 'block')
  addDebugBox(debugRoot, wireMat, center.x, center.y, center.z, hx * 2, hy * 2, hz * 2, name)
}

function addInstancedMesh(
  mesh: THREE.InstancedMesh,
  physics: RAPIER.World,
  body: RAPIER.RigidBody,
  track: TrackFn,
  debugRoot: THREE.Group,
  floorMat: THREE.MeshBasicMaterial,
  blockMat: THREE.MeshBasicMaterial,
  floorYSamples: number[],
  preferY?: number,
): void {
  const name = cleanName(`${mesh.name} ${mesh.parent?.name ?? ''}`)
  if (SKIP_NAME.test(name) || DOOR_OPEN.test(name)) return
  const geom = mesh.geometry
  if (!geom.getAttribute('position')) return
  if (!geom.boundingBox) geom.computeBoundingBox()
  const localBox = geom.boundingBox
  if (!localBox) return

  const worldMat = new THREE.Matrix4()
  const instMat = new THREE.Matrix4()
  const box = new THREE.Box3()
  const size = new THREE.Vector3()

  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, instMat)
    worldMat.multiplyMatrices(mesh.matrixWorld, instMat)
    box.copy(localBox).applyMatrix4(worldMat)
    size.copy(box.getSize(new THREE.Vector3()))
    const role = classifyMesh(name, size, box, preferY)
    if (role === 'skip') continue
    if (role === 'floor') {
      floorYSamples.push(box.max.y)
      continue
    }

    // Trunk-like proxy — keep narrow so foliage cards don't become fat walls
    const hx = Math.max(0.1, Math.min(size.x, size.z) * 0.28)
    const hy = Math.max(0.25, size.y * 0.42)
    const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hx)
      .setTranslation(
        box.getCenter(new THREE.Vector3()).x,
        box.min.y + hy,
        box.getCenter(new THREE.Vector3()).z,
      )
      .setFriction(0.85)
      .setRestitution(0)
    const c = physics.createCollider(desc, body)
    track(c, `${name}#${i}`, 'block')
    floorYSamples.push(box.min.y)
    addDebugBox(
      debugRoot,
      blockMat,
      box.getCenter(new THREE.Vector3()).x,
      box.min.y + hy,
      box.getCenter(new THREE.Vector3()).z,
      hx * 2,
      hy * 2,
      hx * 2,
      `${name}#${i}`,
    )
  }
  void floorMat
}

function addDebugBox(
  debugRoot: THREE.Group,
  wireMat: THREE.MeshBasicMaterial,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  name: string,
): void {
  const dbg = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), wireMat)
  dbg.position.set(x, y, z)
  dbg.name = `dbg:${name}`
  dbg.userData.colliderName = name
  dbg.frustumCulled = false
  debugRoot.add(dbg)
}

function addDebugMesh(
  debugRoot: THREE.Group,
  vertices: Float32Array,
  indices: Uint32Array,
  wireMat: THREE.MeshBasicMaterial,
  name: string,
): void {
  if (indices.length > 12000) return
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(vertices.slice(), 3))
  geo.setIndex(new THREE.BufferAttribute(indices.slice(), 1))
  const mesh = new THREE.Mesh(geo, wireMat)
  mesh.name = `dbg:${name}`
  mesh.userData.colliderName = name
  mesh.frustumCulled = false
  debugRoot.add(mesh)
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/**
 * Soft visible boundary (hedge / low fence) for outdoor places —
 * never an invisible wall in open space.
 */
export function createVisibleBoundary(
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  floorY: number,
): THREE.Group {
  const g = new THREE.Group()
  g.name = 'world-boundary'
  const mat = new THREE.MeshStandardMaterial({
    color: '#5D8A4A',
    roughness: 0.9,
    metalness: 0.02,
  })
  const postMat = new THREE.MeshStandardMaterial({
    color: '#6D4C41',
    roughness: 0.85,
  })
  const h = 0.55
  const thick = 0.18
  const cx = (bounds.minX + bounds.maxX) / 2
  const cz = (bounds.minZ + bounds.maxZ) / 2
  const sx = bounds.maxX - bounds.minX
  const sz = bounds.maxZ - bounds.minZ

  const sides: Array<[number, number, number, number, number]> = [
    [cx, floorY + h / 2, bounds.minZ, sx, thick],
    [cx, floorY + h / 2, bounds.maxZ, sx, thick],
    [bounds.minX, floorY + h / 2, cz, thick, sz],
    [bounds.maxX, floorY + h / 2, cz, thick, sz],
  ]
  for (const [x, y, z, w, d] of sides) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
    mesh.position.set(x, y, z)
    mesh.castShadow = false
    g.add(mesh)
  }
  // Corner posts
  for (const [x, z] of [
    [bounds.minX, bounds.minZ],
    [bounds.maxX, bounds.minZ],
    [bounds.minX, bounds.maxZ],
    [bounds.maxX, bounds.maxZ],
  ] as const) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.9, 8), postMat)
    post.position.set(x, floorY + 0.45, z)
    g.add(post)
  }
  return g
}
