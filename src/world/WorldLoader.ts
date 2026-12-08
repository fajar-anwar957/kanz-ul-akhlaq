import * as THREE from 'three'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import RAPIER from '@dimforge/rapier3d-compat'
import { buildPlaceModule } from '../places'
import type { CameraConfig, Vec3 } from '../types/data'
import { createWorldColliders, type WorldColliderSet } from './colliders'
import { decorateCityExterior } from './cityDecor'
import { loadGltf } from './gltfLoader'
import { disposeObjectDeep, optimizeWorldRoot } from './sceneOptimize'
import { movementSettings } from '../game/movementSettings'
import { decorateMosqueInterior } from '../places/mosqueInteriorProps'

export interface WorldEntry {
  id: string
  name: string
  file?: string
  built?: boolean
  module?: string
  scale: number
  position: Vec3
  rotationY: number
  spawn: Vec3
  camera: CameraConfig
  lighting: string
  tags: string[]
}

export interface PlaceDoorDef {
  center: Vec3
  size: Vec3
}

export interface PlaceEntry {
  place: string
  name: string
  /** Legacy worlds.json id (built modules / single-file worlds). */
  world?: string
  built?: boolean
  /** Folder-based outside model, e.g. "mosque/exterior.glb" */
  exterior?: string
  /** Folder-based inside model, e.g. "mosque/interior.glb" */
  interior?: string
  /** Uniform scale for exterior (and default for interior). 1 unit = 1 metre. */
  scale?: number
  /** Optional override when interior was authored at a different scale. */
  interiorScale?: number
  lighting?: string
  interiorLighting?: string
  spawn: Vec3
  /** Facing direction on XZ (will be normalised). Default faces -Z. */
  spawnFacing?: { x: number; z: number }
  camera: CameraConfig
  interiorSpawn?: Vec3
  interiorSpawnFacing?: { x: number; z: number }
  interiorCamera?: CameraConfig
  /** Exterior door zone → loads interior */
  door?: PlaceDoorDef
  /** Interior exit zone → loads exterior */
  exit?: PlaceDoorDef
  /** Extra door links to other places (living-room side doors, returns). */
  links?: Array<{
    id: string
    to: string
    entrySpot?: string
    label?: string
    center: Vec3
    size?: Vec3
    facing?: 'left' | 'right' | 'front' | 'back'
  }>
  spots: Record<string, Vec3>
  map: { label: string; color: string; unlocked: boolean }
}

export interface WorldsCatalog {
  worlds: WorldEntry[]
}

export interface PlacesCatalog {
  places: PlaceEntry[]
}

export type PlaceView = 'exterior' | 'interior'

export interface LoadedWorld {
  id: string
  placeId: string
  view: PlaceView
  root: THREE.Group
  spawn: Vec3
  spawnFacing: { x: number; z: number }
  camera: CameraConfig
  lighting: string
  /** Raycast meshes for floor probes */
  floorTargets: THREE.Object3D[]
  /** Static world colliders (boxes + safety floor) */
  worldColliders: WorldColliderSet | null
  dispose: () => void
}

const CHILD_HEIGHT = 1.4
const TARGET_WORLD_SPAN = 18

export class WorldLoader {
  private catalog: WorldsCatalog | null = null
  private places: PlacesCatalog | null = null
  /**
   * In-flight / ready templates keyed by cache key.
   * Only the current place (+ optional preloaded neighbour) should stay resident.
   */
  private templates = new Map<string, THREE.Group>()
  private inflight = new Map<string, Promise<THREE.Group>>()
  private order: string[] = []
  private index = 0
  /** Keys currently allowed to stay in memory */
  private retain = new Set<string>()

  async init(): Promise<void> {
    const [worlds, places] = await Promise.all([
      fetch('/worlds/worlds.json').then((r) => r.json()) as Promise<WorldsCatalog>,
      fetch('/worlds/places.json').then((r) => r.json()) as Promise<PlacesCatalog>,
    ])
    this.catalog = worlds
    this.places = places
    this.order = worlds.worlds.map((w) => w.id)
  }

  getPlaces(): PlaceEntry[] {
    return this.places?.places ?? []
  }

  getWorld(id: string): WorldEntry | undefined {
    return this.catalog?.worlds.find((w) => w.id === id)
  }

  getPlace(placeId: string): PlaceEntry | undefined {
    const bare = placeId.endsWith('_interior') ? placeId.slice(0, -'_interior'.length) : placeId
    return this.places?.places.find((p) => p.place === bare || p.place === placeId)
  }

  placeScale(place: PlaceEntry, view: PlaceView): number {
    if (view === 'interior') return place.interiorScale ?? place.scale ?? 1
    return place.scale ?? 1
  }

  /** Resolve whether an area id means exterior or interior of a folder place. */
  resolveView(areaId: string): { place: PlaceEntry; view: PlaceView } | null {
    const places = this.getPlaces()
    const direct = places.find((p) => p.place === areaId)
    if (direct) {
      const view: PlaceView =
        direct.interior && !direct.exterior ? 'interior' : 'exterior'
      return { place: direct, view }
    }
    if (areaId.endsWith('_interior')) {
      const base = areaId.slice(0, -'_interior'.length)
      const place = places.find((p) => p.place === base)
      if (place?.interior) return { place, view: 'interior' }
    }
    return null
  }

  firstWorldId(): string {
    return this.order[0] ?? 'outdoor_yard'
  }

  nextWorldId(): string {
    if (this.order.length === 0) return this.firstWorldId()
    this.index = (this.index + 1) % this.order.length
    return this.order[this.index]
  }

  async loadByPlace(areaId: string, physics: RAPIER.World): Promise<LoadedWorld> {
    const resolved = this.resolveView(areaId)
    if (resolved && (resolved.place.exterior || resolved.place.interior)) {
      return this.loadFolderPlace(resolved.place, resolved.view, physics)
    }

    const place = this.getPlace(areaId)
    const worldId = place?.world ?? this.firstWorldId()
    const world = this.getWorld(worldId) ?? this.getWorld(this.firstWorldId())
    if (!world) throw new Error('No worlds available')

    const loaded = await this.loadWorld(world, physics)
    return {
      ...loaded,
      placeId: place?.place ?? world.id,
      view: 'exterior',
      spawn: place?.spawn ?? world.spawn,
      spawnFacing: place?.spawnFacing ?? { x: 0, z: -1 },
      camera: applyDefaultCamera(place?.camera ?? world.camera, false),
      lighting: place?.lighting ?? world.lighting,
      floorTargets: collectMeshes(loaded.root),
    }
  }

  async loadFolderPlace(
    place: PlaceEntry,
    view: PlaceView,
    physics: RAPIER.World,
  ): Promise<LoadedWorld> {
    const file =
      view === 'interior'
        ? place.interior
        : place.exterior ?? place.interior
    if (!file) throw new Error(`Place ${place.place} has no ${view} model`)

    const cacheKey = `${place.place}:${view}:${file}`
    this.retain.add(cacheKey)

    // Take the template out of the cache (preload or fresh load). No clone —
    // geometries/materials are not shared, so dispose frees them fully.
    const root = await this.takeTemplate(cacheKey, async () => {
      const url = file.startsWith('/') ? file : `/worlds/${file}`
      const raw = await loadWorldModel(url)
      prepareMeshes(raw)
      try {
        optimizeWorldRoot(raw)
      } catch (err) {
        console.warn('[optimizeWorldRoot]', cacheKey, err)
      }
      return raw
    })

    const scale = this.placeScale(place, view)
    if (scale !== 1) root.scale.setScalar(scale)
    root.updateMatrixWorld(true)

    // Place-specific props before colliders (zebra crossings, mosque hall)
    if (place.place === 'city' && view === 'exterior') {
      decorateCityExterior(root)
    }
    if (place.place === 'mosque' && view === 'interior') {
      decorateMosqueInterior(root)
    }

    // Drop other places from memory (keep any explicit preloads only)
    this.retain.delete(cacheKey)
    this.evictExcept(this.retain)

    let rawSpawn =
      view === 'interior'
        ? (place.interiorSpawn ?? place.spawn)
        : place.spawn
    let spawnFacing =
      view === 'interior'
        ? (place.interiorSpawnFacing ?? place.spawnFacing ?? { x: 0, z: -1 })
        : (place.spawnFacing ?? { x: 0, z: -1 })

    // Mosque outside: stand ~6 m from the arched door, facing the entrance
    // (authored courtyard spawn often faces a pale wall with the door off-camera).
    if (place.place === 'mosque' && view === 'exterior' && place.door) {
      const face = place.spawnFacing ?? { x: 0, z: -1 }
      const fl = Math.hypot(face.x, face.z) || 1
      const fx = face.x / fl
      const fz = face.z / fl
      rawSpawn = {
        x: place.door.center.x - fx * 6,
        y: place.spawn?.y ?? 0,
        z: place.door.center.z - fz * 6,
      }
      spawnFacing = { x: fx, z: fz }
    }

    const camera = applyDefaultCamera(
      view === 'interior'
        ? (place.interiorCamera ?? place.camera)
        : place.camera,
      view === 'interior',
    )
    const lighting =
      view === 'interior'
        ? (place.interiorLighting ?? place.lighting ?? 'indoor_soft')
        : (place.lighting ?? 'warm_day')

    // places.json coordinates are authored in model space — scale them
    const spawn = scaleVec(rawSpawn, scale)
    const worldColliders = createWorldColliders(physics, root, {
      preferFloorY: spawn.y,
      preferSpawn: spawn,
    })
    const id = view === 'interior' ? `${place.place}_interior` : place.place

    return {
      id,
      placeId: place.place,
      view,
      root,
      spawn,
      spawnFacing,
      camera,
      lighting,
      floorTargets: collectMeshes(root),
      worldColliders,
      dispose: () => {
        worldColliders.dispose()
        disposeObjectDeep(root)
      },
    }
  }

  /**
   * Preload a neighbouring place in the background (e.g. interior behind a door).
   * Does not add anything to the scene.
   */
  preloadPlace(areaId: string): void {
    const resolved = this.resolveView(areaId)
    if (!resolved) return
    const { place, view } = resolved
    const file =
      view === 'interior'
        ? place.interior
        : place.exterior ?? place.interior
    if (!file) return
    const cacheKey = `${place.place}:${view}:${file}`
    this.retain.add(cacheKey)
    void this.getOrLoadTemplate(cacheKey, async () => {
      const url = file.startsWith('/') ? file : `/worlds/${file}`
      const raw = await loadWorldModel(url)
      prepareMeshes(raw)
      optimizeWorldRoot(raw)
      return raw
    }).catch((err) => {
      console.warn('[preload]', areaId, err)
      this.retain.delete(cacheKey)
    })
  }

  /** Drop any cached interior templates (call when leaving an interior). */
  releaseInterior(placeId: string): void {
    for (const key of [...this.templates.keys()]) {
      if (key.startsWith(`${placeId}:interior:`)) {
        this.retain.delete(key)
        const src = this.templates.get(key)
        if (src) disposeObjectDeep(src)
        this.templates.delete(key)
      }
    }
  }

  /** Unload everything not in the retain set. */
  private evictExcept(keep: Set<string>): void {
    for (const key of [...this.templates.keys()]) {
      if (keep.has(key)) continue
      const src = this.templates.get(key)
      if (src) disposeObjectDeep(src)
      this.templates.delete(key)
    }
  }

  private async getOrLoadTemplate(
    key: string,
    factory: () => Promise<THREE.Group>,
  ): Promise<THREE.Group> {
    const hit = this.templates.get(key)
    if (hit) return hit
    const pending = this.inflight.get(key)
    if (pending) return pending

    const promise = factory()
      .then((group) => {
        this.templates.set(key, group)
        this.inflight.delete(key)
        return group
      })
      .catch((err) => {
        this.inflight.delete(key)
        throw err
      })
    this.inflight.set(key, promise)
    return promise
  }

  /** Load (or finish preload) and remove from the cache so the caller owns it. */
  private async takeTemplate(
    key: string,
    factory: () => Promise<THREE.Group>,
  ): Promise<THREE.Group> {
    const group = await this.getOrLoadTemplate(key, factory)
    this.templates.delete(key)
    return group
  }

  async loadWorld(world: WorldEntry, physics: RAPIER.World): Promise<LoadedWorld> {
    let root: THREE.Group
    let worldColliders: WorldColliderSet | null = null

    if (world.built && world.module) {
      const built = buildPlaceModule(world.module, physics)
      if (!built) throw new Error(`Unknown built module: ${world.module}`)
      root = built
      prepareMeshes(root)
    } else if (world.file) {
      const cacheKey = `world:${world.id}`
      root = await this.takeTemplate(cacheKey, async () => {
        const url = world.file!.startsWith('/') ? world.file! : `/worlds/${world.file}`
        const raw = await loadWorldModel(url)
        const fitted = fitWorld(raw)
        optimizeWorldRoot(fitted)
        return fitted
      })
      this.retain.delete(cacheKey)
      this.evictExcept(this.retain)
    } else {
      throw new Error(`World ${world.id} has no file or module`)
    }

    root.position.set(world.position.x, world.position.y, world.position.z)
    root.rotation.y = world.rotationY
    if (world.scale !== 1) root.scale.multiplyScalar(world.scale)
    root.updateMatrixWorld(true)

    if (!world.built) {
      worldColliders = createWorldColliders(physics, root)
    }

    return {
      id: world.id,
      placeId: world.id,
      view: 'exterior',
      root,
      spawn: world.spawn,
      spawnFacing: { x: 0, z: -1 },
      camera: applyDefaultCamera(world.camera, false),
      lighting: world.lighting,
      floorTargets: collectMeshes(root),
      worldColliders,
      dispose: () => {
        worldColliders?.dispose()
        disposeObjectDeep(root)
      },
    }
  }
}

export function scaleVec(v: Vec3, scale: number): Vec3 {
  if (scale === 1) return { ...v }
  return { x: v.x * scale, y: v.y * scale, z: v.z * scale }
}

/** Prefer settings-file camera distances when places.json still has old values. */
function applyDefaultCamera(cam: CameraConfig, indoor: boolean): CameraConfig {
  const dist = indoor
    ? movementSettings.cameraDistanceIndoor
    : movementSettings.cameraDistance
  const height = indoor
    ? movementSettings.cameraHeightIndoor
    : movementSettings.cameraHeight
  const look = indoor
    ? movementSettings.cameraLookAtHeightIndoor
    : movementSettings.cameraLookAtHeight

  // If the place still uses the old far cameras, pull them in toward settings
  const tooFar = cam.distance > dist * 1.6
  return {
    mode: cam.mode,
    distance: tooFar ? dist : cam.distance,
    height: tooFar ? height : cam.height,
    lookAtHeight: tooFar ? look : (cam.lookAtHeight ?? look),
  }
}

/** Raycast straight down from above a point; returns floor Y or null. */
export function raycastFloor(
  targets: THREE.Object3D[],
  x: number,
  z: number,
  fromY = 80,
): number | null {
  if (!targets.length) return null
  const ray = new THREE.Raycaster(
    new THREE.Vector3(x, fromY, z),
    new THREE.Vector3(0, -1, 0),
    0,
    fromY + 20,
  )
  const hits = ray.intersectObjects(targets, true)
  if (!hits.length) return null

  const normal = new THREE.Vector3()
  // Prefer real floors: upward-facing surfaces near the bottom (not table / wall tops)
  const floors = hits.filter((h) => {
    if (!h.face) return h.point.y < 1.2
    normal.copy(h.face.normal).transformDirection(h.object.matrixWorld)
    // Floor normals point up; skip ceilings and high ledges
    return normal.y > 0.45 && h.point.y < 1.35
  })
  if (floors.length) {
    // Lowest upward face in the floor band = true ground (not a table)
    let best = floors[0]
    for (const h of floors) {
      if (h.point.y < best.point.y) best = h
    }
    return best.point.y
  }

  // Fallback: lowest hit overall (often the true ground if normals are wrong)
  let lowest = hits[0]
  for (const h of hits) {
    if (h.point.y < lowest.point.y) lowest = h
  }
  return lowest.point.y
}

/**
 * Find a walkable floor near the intended spawn. If the ideal spot has no
 * ground mesh, step toward `toward` until a floor is found.
 */
export function findSpawnOnFloor(
  targets: THREE.Object3D[],
  spawn: Vec3,
  toward?: { x: number; z: number },
): Vec3 {
  const direct = raycastFloor(targets, spawn.x, spawn.z)
  if (direct !== null) return { x: spawn.x, y: direct, z: spawn.z }

  const tx = toward?.x ?? spawn.x
  const tz = toward?.z ?? spawn.z - 1
  const dx = tx - spawn.x
  const dz = tz - spawn.z
  const len = Math.hypot(dx, dz) || 1
  const stepX = dx / len
  const stepZ = dz / len

  for (let dist = 0.5; dist <= 24; dist += 0.5) {
    const x = spawn.x + stepX * dist
    const z = spawn.z + stepZ * dist
    const y = raycastFloor(targets, x, z)
    if (y !== null) return { x, y, z }
  }

  // Spiral search for any nearby floor if the toward-line failed
  for (let r = 0.5; r <= 8; r += 0.5) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) {
      const x = spawn.x + Math.cos(a) * r
      const z = spawn.z + Math.sin(a) * r
      const y = raycastFloor(targets, x, z)
      if (y !== null) return { x, y, z }
    }
  }

  return { x: spawn.x, y: spawn.y, z: spawn.z }
}

function fitWorld(model: THREE.Group): THREE.Group {
  const box = new THREE.Box3().setFromObject(model)
  const size = box.getSize(new THREE.Vector3())
  const center = box.getCenter(new THREE.Vector3())
  model.position.x -= center.x
  model.position.z -= center.z
  model.position.y -= box.min.y

  const span = Math.max(size.x, size.z)
  if (span > TARGET_WORLD_SPAN) {
    model.scale.setScalar(TARGET_WORLD_SPAN / span)
  } else if (span < 4) {
    model.scale.setScalar(8 / Math.max(span, 0.5))
  } else if (size.y > 0 && size.y < CHILD_HEIGHT * 0.6) {
    model.scale.setScalar((CHILD_HEIGHT * 2.2) / size.y)
  }

  const fitted = new THREE.Box3().setFromObject(model)
  model.position.y -= fitted.min.y
  prepareMeshes(model)
  return model
}

function prepareMeshes(root: THREE.Object3D): void {
  // Count triangles once — heavy interiors skip casting shadows (still receive)
  let totalTris = 0
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return
    const pos = obj.geometry.getAttribute('position')
    if (!pos) return
    totalTris += obj.geometry.index ? obj.geometry.index.count / 3 : pos.count / 3
  })
  const heavy = totalTris > 150_000

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.frustumCulled = true
      if (!obj.geometry.boundingSphere) obj.geometry.computeBoundingSphere()
      const r =
        (obj.geometry.boundingSphere?.radius ?? 1) *
        Math.max(obj.scale.x, obj.scale.y, obj.scale.z)
      // Small props never cast; heavy scenes: only large structural casters
      obj.castShadow = !heavy && r >= 0.9
      obj.receiveShadow = true
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const m of mats) {
        if (!m) continue
        // Many authored walls have flipped normals — DoubleSide avoids black voids
        m.side = THREE.DoubleSide
        if ('map' in m && m.map) {
          ;(m.map as THREE.Texture).colorSpace = THREE.SRGBColorSpace
          m.needsUpdate = true
        }
      }
    }
  })
}

async function loadWorldModel(url: string): Promise<THREE.Group> {
  const lower = url.toLowerCase()
  if (lower.endsWith('.fbx')) {
    return loadFbx(url)
  }
  const gltf = await loadGltf(url)
  return gltf.scene
}

function loadFbx(url: string): Promise<THREE.Group> {
  const loader = new FBXLoader()
  const slash = url.lastIndexOf('/')
  if (slash >= 0) loader.setResourcePath(url.slice(0, slash + 1))
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (group) => {
        resolve(group)
      },
      undefined,
      reject,
    )
  })
}

function collectMeshes(root: THREE.Object3D): THREE.Object3D[] {
  const meshes: THREE.Object3D[] = []
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) meshes.push(obj)
  })
  return meshes
}
