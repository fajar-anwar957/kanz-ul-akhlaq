import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'

/** Decorations that must never block walking. */
const SKIP_NAME =
  /rug|carpet|mat\b|prayer.?mat|poster|painting|picture|decal|leaf|leaves|foliage|grass_card|grass_blade|particle|vfx|sprite|billboard|flare|corona|glass|pane\b|curtain|cloth|paper|marking|sky|cloud/i

/** Portal openings — walkable; zone triggers load the next place. */
const DOOR_OPEN =
  /doorway|door_frame|archway|portal|entrance_opening|exit_frame|door_spot|lr_door/i

/** Very heavy meshes get triangle thinning for the collider only. */
const MAX_TRIANGLES = 4000

export interface WorldColliderSet {
  colliders: RAPIER.Collider[]
  body: RAPIER.RigidBody
  debugRoot: THREE.Group
  /** Estimated playable floor Y under the world origin. */
  floorY: number
  /** Axis-aligned play bounds (XZ). */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  dispose: () => void
}

/**
 * Static world colliders from real GLB meshes (one fixed body + trimesh per solid mesh).
 * Visible meshes are never modified — only collider geometry may be thinned.
 */
export function createWorldColliders(
  physics: RAPIER.World,
  root: THREE.Object3D,
  opts?: { preferFloorY?: number; preferSpawn?: { x: number; y: number; z: number } },
): WorldColliderSet {
  root.updateMatrixWorld(true)

  const colliders: RAPIER.Collider[] = []
  const debugRoot = new THREE.Group()
  debugRoot.name = 'collider-debug'
  debugRoot.visible = false

  const wireMat = new THREE.MeshBasicMaterial({
    color: 0x00ff88,
    wireframe: true,
    transparent: true,
    opacity: 0.45,
    depthTest: true,
  })

  const worldBox = new THREE.Box3().setFromObject(root)
  const preferY = opts?.preferFloorY
  void opts?.preferSpawn

  const body = physics.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, 0, 0))

  let floorYSamples: number[] = []
  let meshCount = 0

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return
    if (obj instanceof THREE.InstancedMesh) {
      addInstancedMesh(obj, physics, body, colliders, debugRoot, wireMat, floorYSamples, preferY)
      return
    }

    const box = new THREE.Box3().setFromObject(obj)
    if (box.isEmpty()) return
    const size = box.getSize(new THREE.Vector3())
    const name = `${obj.name} ${obj.parent?.name ?? ''}`

    if (!shouldCollide(name, size, box, preferY)) return

    const volume = size.x * size.y * size.z
    const span = Math.max(size.x, size.z)
    const minSpan = Math.min(size.x, size.z)
    // Huge building / room shells: floor + perimeter wall slabs (never a solid blob)
    const isShell =
      (volume > 40 && span > 6) ||
      (span > 10 && size.y > 2.2 && minSpan > 2.5) ||
      (/building|house|room|interior|exterior/i.test(name) && span > 8)
    if (isShell) {
      addShellColliders(physics, body, colliders, debugRoot, wireMat, box, size, preferY)
      floorYSamples.push(preferY ?? box.min.y)
      meshCount++
      return
    }

    // Flat floors / roads → thin walkable slab (not a full solid box)
    if (
      (size.y < 0.55 && span >= 2) ||
      /floor|ground|terrain|road|path|pavement|yard|slab/i.test(name)
    ) {
      const y = preferY !== undefined ? Math.min(box.max.y, preferY + 0.05) : box.max.y
      const c = physics.createCollider(
        RAPIER.ColliderDesc.cuboid(size.x / 2, 0.12, size.z / 2)
          .setTranslation(box.getCenter(new THREE.Vector3()).x, y - 0.12, box.getCenter(new THREE.Vector3()).z)
          .setFriction(0.95)
          .setRestitution(0),
        body,
      )
      colliders.push(c)
      floorYSamples.push(y)
      meshCount++
      return
    }

    const built = meshToTrimesh(obj)
    if (!built) {
      addCuboidProxy(physics, body, colliders, debugRoot, wireMat, box, size)
      meshCount++
      return
    }

    const desc = RAPIER.ColliderDesc.trimesh(built.vertices, built.indices)
      .setFriction(0.85)
      .setRestitution(0)
    if (!desc) {
      addCuboidProxy(physics, body, colliders, debugRoot, wireMat, box, size)
    } else {
      const c = physics.createCollider(desc, body)
      colliders.push(c)
      addDebugMesh(debugRoot, built.vertices, built.indices, wireMat)
      // Mid-size props (furniture / cars): add a tight AABB too so thin
      // trimesh gaps cannot be walked through
      if (span <= 6 && size.y <= 3.5 && minSpan >= 0.2) {
        addCuboidProxy(physics, body, colliders, debugRoot, wireMat, box, size)
      }
    }
    meshCount++
  })

  // Invisible play-area floor so the hero never falls forever
  let floorY =
    floorYSamples.length > 0
      ? median(floorYSamples)
      : preferY !== undefined
        ? preferY
        : worldBox.min.y
  if (preferY !== undefined && Number.isFinite(preferY)) {
    // Prefer authored spawn height when samples drift
    if (Math.abs(floorY - preferY) > 1.5) floorY = preferY
  }

  const pad = 8
  const bounds = {
    minX: worldBox.min.x - pad,
    maxX: worldBox.max.x + pad,
    minZ: worldBox.min.z - pad,
    maxZ: worldBox.max.z + pad,
  }
  const spanX = Math.max(20, bounds.maxX - bounds.minX)
  const spanZ = Math.max(20, bounds.maxZ - bounds.minZ)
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
  colliders.push(floorCol)

  // Debug floor plane outline
  const floorGeo = new THREE.BoxGeometry(spanX, 0.3, spanZ)
  const floorDbg = new THREE.Mesh(floorGeo, wireMat.clone())
  floorDbg.position.set(
    (bounds.minX + bounds.maxX) / 2,
    floorY - 0.15,
    (bounds.minZ + bounds.maxZ) / 2,
  )
  debugRoot.add(floorDbg)

  if (meshCount === 0) {
    console.warn('[colliders] no trimesh colliders built — only safety floor')
  }

  return {
    colliders,
    body,
    debugRoot,
    floorY,
    bounds,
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
    },
  }
}

function shouldCollide(
  name: string,
  size: THREE.Vector3,
  box: THREE.Box3,
  preferY?: number,
): boolean {
  if (DOOR_OPEN.test(name)) return false
  if (SKIP_NAME.test(name)) return false

  const extent = Math.max(size.x, size.y, size.z)
  if (extent < 0.08) return false
  if (extent > 200) return false

  // Very thin flat items (< 3 cm) on floor or wall — walkable / non-blocking
  const minDim = Math.min(size.x, size.y, size.z)
  if (minDim < 0.03) {
    const flatOnFloor =
      size.y <= 0.03 &&
      (preferY === undefined || box.max.y <= preferY + 0.2)
    const flatOnWall = Math.min(size.x, size.z) <= 0.03 && size.y > 0.2
    if (flatOnFloor || flatOnWall) return false
  }

  return true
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
    // Skip degenerate triangles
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

function addCuboidProxy(
  physics: RAPIER.World,
  body: RAPIER.RigidBody,
  colliders: RAPIER.Collider[],
  debugRoot: THREE.Group,
  wireMat: THREE.MeshBasicMaterial,
  box: THREE.Box3,
  size: THREE.Vector3,
): void {
  const center = box.getCenter(new THREE.Vector3())
  // Shrink slightly so doorways / walk gaps stay open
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
  colliders.push(c)
  const dbg = new THREE.Mesh(new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2), wireMat)
  dbg.position.copy(center)
  dbg.frustumCulled = false
  debugRoot.add(dbg)
}

/** Floor + four thin perimeter walls for large building shells. */
function addShellColliders(
  physics: RAPIER.World,
  body: RAPIER.RigidBody,
  colliders: RAPIER.Collider[],
  debugRoot: THREE.Group,
  wireMat: THREE.MeshBasicMaterial,
  box: THREE.Box3,
  size: THREE.Vector3,
  preferY?: number,
): void {
  const floorY = preferY ?? box.min.y
  const wallH = Math.min(size.y, 3.2)
  const thick = 0.18
  const cx = (box.min.x + box.max.x) / 2
  const cz = (box.min.z + box.max.z) / 2
  const midY = floorY + wallH / 2

  const floor = physics.createCollider(
    RAPIER.ColliderDesc.cuboid(size.x / 2, 0.12, size.z / 2)
      .setTranslation(cx, floorY - 0.12, cz)
      .setFriction(0.95)
      .setRestitution(0),
    body,
  )
  colliders.push(floor)

  const walls: Array<[number, number, number, number, number]> = [
    // x, y, z, hx, hz
    [box.min.x + thick / 2, midY, cz, thick / 2, size.z / 2],
    [box.max.x - thick / 2, midY, cz, thick / 2, size.z / 2],
    [cx, midY, box.min.z + thick / 2, size.x / 2, thick / 2],
    [cx, midY, box.max.z - thick / 2, size.x / 2, thick / 2],
  ]
  for (const [x, y, z, hx, hz] of walls) {
    const c = physics.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, wallH / 2, hz)
        .setTranslation(x, y, z)
        .setFriction(0.85)
        .setRestitution(0),
      body,
    )
    colliders.push(c)
    const dbg = new THREE.Mesh(
      new THREE.BoxGeometry(hx * 2, wallH, hz * 2),
      wireMat,
    )
    dbg.position.set(x, y, z)
    dbg.frustumCulled = false
    debugRoot.add(dbg)
  }
}

function addInstancedMesh(
  mesh: THREE.InstancedMesh,
  physics: RAPIER.World,
  body: RAPIER.RigidBody,
  colliders: RAPIER.Collider[],
  debugRoot: THREE.Group,
  wireMat: THREE.MeshBasicMaterial,
  floorYSamples: number[],
  preferY?: number,
): void {
  const name = `${mesh.name} ${mesh.parent?.name ?? ''}`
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
    if (!shouldCollide(name, size, box, preferY)) continue

    // Capsule/cuboid proxy for dense instances (trees etc.) — cheaper than full trimesh×N
    const hx = Math.max(0.12, Math.min(size.x, size.z) * 0.35)
    const hy = Math.max(0.2, size.y * 0.45)
    const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hx)
      .setTranslation(box.getCenter(new THREE.Vector3()).x, box.min.y + hy, box.getCenter(new THREE.Vector3()).z)
      .setFriction(0.85)
      .setRestitution(0)
    colliders.push(physics.createCollider(desc, body))
    floorYSamples.push(box.min.y)

    const dbg = new THREE.Mesh(
      new THREE.BoxGeometry(hx * 2, hy * 2, hx * 2),
      wireMat,
    )
    dbg.position.set(
      box.getCenter(new THREE.Vector3()).x,
      box.min.y + hy,
      box.getCenter(new THREE.Vector3()).z,
    )
    dbg.frustumCulled = false
    debugRoot.add(dbg)
  }
}

function addDebugMesh(
  debugRoot: THREE.Group,
  vertices: Float32Array,
  indices: Uint32Array,
  wireMat: THREE.MeshBasicMaterial,
): void {
  // Cap debug complexity
  if (indices.length > 12000) return
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(vertices.slice(), 3))
  geo.setIndex(new THREE.BufferAttribute(indices.slice(), 1))
  const mesh = new THREE.Mesh(geo, wireMat)
  mesh.frustumCulled = false
  debugRoot.add(mesh)
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}
