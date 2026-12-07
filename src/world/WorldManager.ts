import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import type {
  AreaDef,
  RecipeDef,
  SpotDef,
  WorldDef,
  ZoneDef,
  CameraView,
} from '../types/data'
import { ZoneSystem } from './zones'
import { placeRecipeObjects, clearRecipeObjects } from './objects'
import type { CameraRig } from '../engine/camera'
import type { PlayerController } from './../engine/player'
import {
  WorldLoader,
  findSpawnOnFloor,
  scaleVec,
  type PlaceEntry,
  type LoadedWorld,
} from './WorldLoader'
import { createPlaceholderOutdoor } from './placeholderOutdoor'
import { createProceduralModernRoom } from './proceduralRoom'
import { applyLightingPreset } from './lighting'
import { disposeObjectDeep } from './sceneOptimize'
import type { GameScene } from '../engine/scene'
import { createHorizonGround, sampleGroundColor } from './sky'
import {
  capsuleCenterOffset,
  capsuleHalfHeight,
  movementSettings,
} from '../game/movementSettings'
import { createLinkDoors, type InteractiveDoorSet } from './interactiveDoors'
import { createVisibleBoundary } from './colliders'
import { createChickenFlock, type ChickenFlock } from '../game/chickenFlock'
import { loadGltf } from './gltfLoader'

export interface WorldDataBundle {
  world: WorldDef
  areas: AreaDef[]
  zones: ZoneDef[]
  cameraViews: CameraView[]
  spots: SpotDef[]
  recipe: RecipeDef
}

export class WorldManager {
  scene: THREE.Scene
  physics: RAPIER.World
  data: WorldDataBundle
  zones = new ZoneSystem()
  current: LoadedWorld | null = null
  objectRoot: THREE.Group | null = null
  loader = new WorldLoader()
  private collidersToWipe = true
  private gameScene: GameScene | null = null
  private debugColliders = false
  private debugRoot: THREE.Group | null = null
  private horizonGround: THREE.Mesh | null = null
  private linkDoors: InteractiveDoorSet | null = null
  private boundary: THREE.Group | null = null
  private chickens: ChickenFlock | null = null
  private yardCow: THREE.Object3D | null = null
  /** Last known floor Y for the active place (safety net). */
  floorY = 0

  constructor(scene: THREE.Scene, physics: RAPIER.World, data: WorldDataBundle) {
    this.scene = scene
    this.physics = physics
    this.data = data
    this.zones.setData(data.zones, data.cameraViews, false)
  }

  attachGameScene(gameScene: GameScene): void {
    this.gameScene = gameScene
  }

  async initPlaces(): Promise<void> {
    await this.loader.init()
    const places = this.loader.getPlaces()
    if (places.length) {
      this.data.areas = placesToAreas(places)
      this.data.spots = mergeSpots(this.data.spots, places)
      this.data.zones = scaleExistingZones(this.data.zones, places)
      this.data.zones = mergeDoorZones(this.data.zones, places)
      this.zones.setData(this.data.zones, this.data.cameraViews, false)
    }
  }

  getArea(id: string): AreaDef | undefined {
    return this.data.areas.find((a) => a.id === id)
  }

  spotsForArea(areaId: string): SpotDef[] {
    const base = areaId.endsWith('_interior')
      ? areaId.slice(0, -'_interior'.length)
      : areaId
    return this.data.spots.filter((s) => s.areaId === areaId || s.areaId === base)
  }

  /** Nearest free floor point if a spot is inside / behind furniture. */
  findClearStand(stand: { x: number; y: number; z: number }): {
    x: number
    y: number
    z: number
  } {
    const cleared = clearSpawn(
      this.physics,
      { x: stand.x, y: this.floorY, z: stand.z },
      this.current?.worldColliders?.bounds,
    )
    return { x: cleared.x, y: this.floorY, z: cleared.z }
  }

  findSpot(id: string, areaId?: string): SpotDef | undefined {
    const direct = this.data.spots.find((s) => s.id === id)
    if (direct) return direct
    if (areaId) {
      const prefixed = this.data.spots.find((s) => s.id === `${areaId}_${id}`)
      if (prefixed) return prefixed
      const byLabel = this.spotsForArea(areaId).find((s) => s.label === id || s.id.endsWith(`_${id}`))
      if (byLabel) return byLabel
    }
    return this.data.spots.find((s) => s.label === id)
  }

  async enterArea(
    areaId: string,
    player: PlayerController,
    camera: CameraRig,
    entrySpotId?: string,
  ): Promise<AreaDef> {
    const area =
      this.getArea(areaId) ??
      // Virtual interior areas are synthesised from the parent place
      this.getArea(areaId.endsWith('_interior') ? areaId.slice(0, -'_interior'.length) : areaId)
    if (!area && !this.loader.resolveView(areaId)) {
      throw new Error(`Unknown area: ${areaId}`)
    }

    const leavingInterior = this.current?.view === 'interior'
    const leavingPlaceId = this.current?.placeId

    if (this.debugRoot) {
      this.scene.remove(this.debugRoot)
      this.debugRoot = null
    }
    if (this.horizonGround) {
      this.scene.remove(this.horizonGround)
      this.horizonGround.geometry.dispose()
      ;(this.horizonGround.material as THREE.Material).dispose()
      this.horizonGround = null
    }
    this.linkDoors?.dispose()
    this.linkDoors = null
    if (this.boundary) {
      this.scene.remove(this.boundary)
      this.boundary.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose()
          const m = o.material
          if (Array.isArray(m)) m.forEach((x) => x.dispose())
          else m.dispose()
        }
      })
      this.boundary = null
    }
    this.chickens?.dispose()
    this.chickens = null
    if (this.yardCow) {
      this.yardCow.parent?.remove(this.yardCow)
      this.yardCow = null
    }
    if (this.current) {
      this.scene.remove(this.current.root)
      this.current.dispose()
      this.current = null
    }
    clearRecipeObjects(this.objectRoot)
    this.objectRoot = null
    this.zones.clearInside()
    this.rebuildPhysics()

    if (leavingInterior && leavingPlaceId) {
      this.loader.releaseInterior(leavingPlaceId)
    }

    let root: THREE.Group
    let dispose: () => void
    let spawn = area?.spawn ?? { x: 0, y: 0, z: 0 }
    let cam = area?.camera ?? {
      mode: 'follow' as const,
      distance: 8,
      height: 5,
      lookAtHeight: 1.2,
    }
    let spawnFacing = { x: 0, z: -1 }
    let floorTargets: THREE.Object3D[] = []
    let lighting = 'day'

    try {
      const loaded = await this.loader.loadByPlace(areaId, this.physics)
      root = loaded.root
      dispose = loaded.dispose
      spawn = loaded.spawn
      spawnFacing = loaded.spawnFacing
      cam = loaded.camera
      lighting = loaded.lighting
      floorTargets = loaded.floorTargets
      this.current = loaded
    } catch (err) {
      console.warn(`Place load failed for ${areaId}, using fallback.`, err)
      console.warn(err instanceof Error ? err.stack : err)
      if (!area || area.kind === 'placeholder' || !area.model) {
        root = createPlaceholderOutdoor(this.data.world.groundColor, this.physics)
      } else {
        try {
          root = createProceduralModernRoom(this.physics)
        } catch {
          root = createPlaceholderOutdoor(this.data.world.groundColor, this.physics)
        }
      }
      dispose = () => disposeObject(root)
      floorTargets = []
      this.current = {
        id: areaId,
        placeId: areaId,
        view: 'exterior',
        root,
        spawn,
        spawnFacing,
        camera: cam,
        lighting,
        floorTargets,
        worldColliders: null,
        dispose,
      }
    }

    this.scene.add(root)

    if (this.current?.worldColliders) {
      this.debugRoot = this.current.worldColliders.debugRoot
      this.debugRoot.visible = this.debugColliders
      this.scene.add(this.debugRoot)
    }

    const indoor = this.current?.view === 'interior' || lighting.includes('indoor')

    if (this.gameScene) {
      applyLightingPreset(this.gameScene, lighting)
      this.gameScene.renderer.shadowMap.enabled = false
    }

    // Outside: extend ground to the horizon so edges never show bare blue
    if (!indoor) {
      const gColor = sampleGroundColor(root, this.data.world.groundColor)
      const floorHint = this.current?.worldColliders?.floorY ?? 0
      // Sit clearly below the walkable mesh so it never z-fights or "buries" the player
      this.horizonGround = createHorizonGround(gColor, floorHint - 0.45)
      this.scene.add(this.horizonGround)
      // Soft visible hedge / fence — never an invisible wall in open space
      const b = this.current?.worldColliders?.bounds
      if (b) {
        this.boundary = createVisibleBoundary(b, floorHint)
        this.scene.add(this.boundary)
      }
    }

    this.floorY = this.current?.worldColliders?.floorY ?? 0

    camera.setConfig(cam)
    camera.setView(null)
    camera.setIndoor(indoor)
    // Only large meshes for camera collision — tiny props cause the camera
    // to slam into the player or clip inside furniture.
    const CAM_SKIP =
      /tree|palm|pine|oak|bush|shrub|plant|hedge|foliage|leaf|leaves|ivy|fern|grass|flower|npc-|ceil|ceiling|rug|carpet|mat\b/i
    camera.setCollisionTargets(
      floorTargets.filter((o) => {
        if (!(o instanceof THREE.Mesh) || !o.geometry) return false
        const name = `${o.name} ${o.parent?.name ?? ''}`
        if (CAM_SKIP.test(name)) return false
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere()
        const r = o.geometry.boundingSphere?.radius ?? 0
        // Include place root scale so scaled interiors still collide the camera
        const local = Math.max(o.scale.x, o.scale.y, o.scale.z)
        const rootScale = root.scale.x || 1
        return r * local * rootScale >= 0.45
      }),
    )

    // Background-preload the connected interior/exterior behind the door
    this.preloadNeighbour(areaId)

    const spot = entrySpotId ? this.findSpot(entrySpotId, areaId) : null
    const viewScale =
      this.current && this.loader.getPlace(this.current.placeId)
        ? this.loader.placeScale(
            this.loader.getPlace(this.current.placeId)!,
            this.current.view,
          )
        : 1
    // Interior door entries must use interiorSpawn — places.json "entrance"
    // spots are often exterior courtyard coords and embed the hero in walls.
    const entryIsEntrance =
      !!entrySpotId && /(^|_)entrance$/i.test(entrySpotId.replace(/^.*\//, ''))
    let stand =
      this.current?.view === 'interior' && entryIsEntrance
        ? { ...spawn }
        : spot
          ? scaleVec(spot.position, viewScale)
          : { ...spawn }

    // Never hardcode floor height — raycast straight down from the spawn
    if (floorTargets.length) {
      const towardInside =
        this.current?.view === 'exterior'
          ? {
              x: spawn.x + spawnFacing.x * 4,
              z: spawn.z + spawnFacing.z * 4,
            }
          : {
              x: spawn.x + spawnFacing.x * 3,
              z: spawn.z + spawnFacing.z * 3,
            }
      stand = findSpawnOnFloor(floorTargets, stand, towardInside)
    }

    // Prefer collider-derived floor when mesh raycast still looks like a ledge
    const colliderFloor = this.current?.worldColliders?.floorY
    if (typeof colliderFloor === 'number' && Number.isFinite(colliderFloor)) {
      if (stand.y > colliderFloor + 0.6) {
        stand = { ...stand, y: colliderFloor }
      }
      this.floorY = Math.min(stand.y, colliderFloor)
    } else {
      this.floorY = stand.y
    }

    // Sit above the probed floor so the capsule is not buried in slabs
    stand = { ...stand, y: stand.y + 0.08 }
    stand = clearSpawn(this.physics, stand, this.current?.worldColliders?.bounds)
    player.setGroundY(stand.y)
    player.setPosition(stand.x, stand.y, stand.z)
    player.markSafe()

    // Face INTO the place (spawnFacing); camera snaps behind the hero's back
    const facing = spot ? spot.rotationY : facingYaw(spawnFacing.x, spawnFacing.z)
    if (typeof player.setFacing === 'function') player.setFacing(facing)
    else player.character.root.rotation.y = facing
    camera.snapTo(player.character.root)
    // Re-assert behind-the-back orbit after snap (never face the lens)
    camera.yaw = facing + Math.PI
    camera.snapTo(player.character.root)

    // Interactive door panels for place links (living room side doors, returns)
    const placeEntry = this.loader.getPlace(this.current?.placeId ?? areaId)
    if (placeEntry?.links?.length) {
      const interiorOnly = !!(placeEntry.interior && !placeEntry.exterior)
      const onInterior = this.current?.view === 'interior' || interiorOnly
      if (onInterior) {
        const doorScale = interiorOnly
          ? (placeEntry.scale ?? 1)
          : (placeEntry.interiorScale ?? placeEntry.scale ?? 1)
        this.linkDoors = createLinkDoors(placeEntry, doorScale, this.physics)
        if (this.linkDoors) this.scene.add(this.linkDoors.root)
      }
    }

    // Chickens (+ cow) in the home yard / outdoor yard
    const isHomeYard =
      this.current?.placeId === 'home' && this.current.view === 'exterior'
    const isOutdoorYard = this.current?.placeId === 'outdoor'
    if (isHomeYard || isOutdoorYard) {
      const yard = isOutdoorYard
        ? { x: 5.0, y: this.floorY, z: 3.6 }
        : { x: -3.2, y: this.floorY, z: 7.5 }
      const cowAt = isOutdoorYard
        ? { x: 4.0, y: this.floorY, z: 2.4 }
        : { x: yard.x - 2.2, y: this.floorY, z: yard.z + 0.6 }
      const [flock, cow] = await Promise.all([
        createChickenFlock(this.scene, yard, 3, this.physics),
        spawnYardCow(this.scene, cowAt),
      ])
      if (
        (isHomeYard &&
          this.current?.placeId === 'home' &&
          this.current.view === 'exterior') ||
        (isOutdoorYard && this.current?.placeId === 'outdoor')
      ) {
        this.chickens = flock
        this.yardCow = cow
      } else {
        flock.dispose()
        cow?.parent?.remove(cow)
      }
    }

    const recipeArea = this.data.recipe.areaId
    const baseId = areaId.endsWith('_interior')
      ? areaId.slice(0, -'_interior'.length)
      : areaId
    const isRecipePlace =
      recipeArea === areaId ||
      recipeArea === baseId ||
      (recipeArea === 'modern_room' && (areaId === 'home' || areaId === 'modern_room'))
    if (isRecipePlace) {
      const spotArea =
        this.spotsForArea(areaId).length > 0
          ? areaId
          : this.spotsForArea('modern_room').length > 0
            ? 'modern_room'
            : areaId
      this.objectRoot = placeRecipeObjects(
        this.data.recipe.objects,
        this.spotsForArea(spotArea),
        root,
      )
    }

    return (
      area ?? {
        id: areaId,
        name: this.current?.id ?? areaId,
        kind: 'glb' as const,
        model: null,
        spawn: stand,
        camera: cam,
        map: {
          label: areaId,
          color: '#80CBC4',
          unlocked: true,
          isPlaceholder: false,
        },
      }
    )
  }

  async cycleWorld(
    player: PlayerController,
    camera: CameraRig,
  ): Promise<string> {
    const id = this.loader.nextWorldId()
    const place =
      this.loader.getPlaces().find(
        (p) =>
          p.world === id ||
          p.place === id ||
          (id.endsWith('_interior') && p.place === id.slice(0, -'_interior'.length)) ||
          p.exterior?.includes(id) ||
          p.interior?.includes(id),
      )?.place ?? this.data.areas[0]?.id ?? 'outdoor'

    // Prefer the matching view when F2 lands on mosque_interior
    const areaId = id.endsWith('_interior') ? `${place}_interior` : place
    await this.enterArea(areaId, player, camera)
    return id
  }

  /** Toggle wireframe visualization of world colliders (debug key C). */
  toggleColliderDebug(): boolean {
    this.debugColliders = !this.debugColliders
    if (this.debugRoot) this.debugRoot.visible = this.debugColliders
    return this.debugColliders
  }

  setColliderDebug(on: boolean): boolean {
    this.debugColliders = on
    if (this.debugRoot) this.debugRoot.visible = on
    return this.debugColliders
  }

  /** Animate interactive doors + yard chickens each frame. */
  updateLivingProps(dt: number, heroPos: THREE.Vector3, heroSpeed: number): void {
    this.linkDoors?.update(heroPos, dt)
    this.chickens?.update(dt, heroPos, heroSpeed)
  }

  /** Open the nearest link door (swing + remove collider). */
  tryOpenNearestDoor(heroPos: THREE.Vector3): boolean {
    return this.linkDoors?.tryOpenNearest(heroPos) ?? false
  }

  /** Blocking collider mesh name near the hero (debug C). */
  findBlockingNameNear(x: number, y: number, z: number): string | null {
    return this.current?.worldColliders?.findBlockingNameNear(x, y, z) ?? null
  }

  livingPropsDebug(): { doors: number; chickens: number; cow: boolean } {
    return {
      doors: this.linkDoors ? this.linkDoors.root.children.length : 0,
      chickens: this.chickens ? this.chickens.root.children.length : 0,
      cow: !!this.yardCow,
    }
  }

  /** Preload the place on the other side of the current door. */
  preloadNeighbour(areaId: string): void {
    const resolved = this.loader.resolveView(areaId)
    if (!resolved) return
    const { place, view } = resolved
    if (view === 'exterior' && place.interior) {
      this.loader.preloadPlace(`${place.place}_interior`)
    } else if (view === 'interior' && place.exterior) {
      this.loader.preloadPlace(place.place)
    }
  }

  /** Call when the player is near a door zone to ensure the next place is warm. */
  maybePreloadNearDoor(areaId: string, nearDoor: boolean): void {
    if (nearDoor) this.preloadNeighbour(areaId)
  }

  private rebuildPhysics(): void {
    if (!this.collidersToWipe) return
    // Drop any leftover static/fixed colliders from a previous world
    // (built modules create cuboids not tracked by WorldColliderSet).
    // Keep the player kinematic / dynamic capsule.
    const colliders: RAPIER.Collider[] = []
    this.physics.forEachCollider((c) => colliders.push(c))
    for (const c of colliders) {
      const body = c.parent()
      if (body) {
        const type = body.bodyType()
        if (
          type === RAPIER.RigidBodyType.Dynamic ||
          type === RAPIER.RigidBodyType.KinematicPositionBased ||
          type === RAPIER.RigidBodyType.KinematicVelocityBased
        ) {
          continue
        }
      }
      this.physics.removeCollider(c, true)
    }
  }
}

function facingYaw(dx: number, dz: number): number {
  if (Math.abs(dx) + Math.abs(dz) < 0.001) return Math.PI
  return Math.atan2(dx, dz)
}

function placesToAreas(places: PlaceEntry[]): AreaDef[] {
  const seen = new Set<string>()
  const areas: AreaDef[] = []
  for (const p of places) {
    if (seen.has(p.place)) continue
    seen.add(p.place)
    const hasFolder = !!(p.exterior || p.interior)
    // Interior-only places (e.g. home_rooms) still appear as their place id
    areas.push({
      id: p.place,
      name: p.name,
      kind: p.built && !hasFolder ? 'placeholder' : 'glb',
      model: hasFolder
        ? p.exterior
          ? `/worlds/${p.exterior}`
          : p.interior
            ? `/worlds/${p.interior}`
            : null
        : p.built
          ? null
          : `/worlds/${p.world}.glb`,
      spawn: p.interior && !p.exterior ? (p.interiorSpawn ?? p.spawn) : p.spawn,
      camera: p.interior && !p.exterior ? (p.interiorCamera ?? p.camera) : p.camera,
      map: {
        label: p.map.label,
        color: p.map.color,
        unlocked: p.map.unlocked,
        isPlaceholder: !!p.built && !hasFolder,
      },
    })

    // Virtual interior area for recipes / door transitions (hidden from map)
    if (p.interior && p.exterior) {
      const interiorId = `${p.place}_interior`
      if (!seen.has(interiorId)) {
        seen.add(interiorId)
        areas.push({
          id: interiorId,
          name: `${p.name} Living Room`,
          kind: 'glb',
          model: `/worlds/${p.interior}`,
          spawn: p.interiorSpawn ?? p.spawn,
          camera: p.interiorCamera ?? p.camera,
          map: {
            label: `${p.map.label} Inside`,
            color: p.map.color,
            unlocked: false,
            isPlaceholder: false,
          },
        })
      }
    }
  }
  return areas
}

function mergeSpots(existing: SpotDef[], places: PlaceEntry[]): SpotDef[] {
  const out = [...existing]
  for (const p of places) {
    // Keep spots in model space; scale is applied in enterArea for the active view
    const areaIds =
      p.exterior && p.interior ? [p.place, `${p.place}_interior`] : [p.place]
    for (const areaId of areaIds) {
      for (const [name, pos] of Object.entries(p.spots)) {
        const id = `${areaId}_${name}`
        if (out.some((s) => s.id === id)) continue
        // Courtyard / outdoor-only spots stay on the exterior area
        if (areaId.endsWith('_interior') && /courtyard/i.test(name)) continue
        out.push({
          id,
          areaId,
          label: name,
          position: { ...pos },
          rotationY: 0,
        })
      }
    }
  }
  return out
}

/** Scale authored zones.json boxes into place model-space metres. */
function scaleExistingZones(existing: ZoneDef[], places: PlaceEntry[]): ZoneDef[] {
  const byPlace = new Map(places.map((p) => [p.place, p]))
  return existing.map((z) => {
    const base = z.areaId.endsWith('_interior')
      ? z.areaId.slice(0, -'_interior'.length)
      : z.areaId
    const place = byPlace.get(base) ?? byPlace.get(z.areaId)
    if (!place) return z
    const scale = z.areaId.endsWith('_interior')
      ? (place.interiorScale ?? place.scale ?? 1)
      : (place.scale ?? 1)
    if (scale === 1) return z
    return {
      ...z,
      center: scaleVec(z.center, scale),
      size: scaleVec(z.size, scale),
    }
  })
}

/** Door / exit / link zones derived from places.json so new folders need no code changes. */
function mergeDoorZones(existing: ZoneDef[], places: PlaceEntry[]): ZoneDef[] {
  const out = [...existing]
  for (const p of places) {
    const extScale = p.scale ?? 1
    const intScale = p.interiorScale ?? p.scale ?? 1
    if (p.door && p.interior) {
      const id = `${p.place}_door_enter`
      if (!out.some((z) => z.id === id)) {
        out.push({
          id,
          areaId: p.place,
          label: `Enter ${p.name}`,
          shape: 'box',
          center: scaleVec(p.door.center, extScale),
          size: scaleVec(p.door.size, extScale),
          action: {
            type: 'load_area',
            areaId: `${p.place}_interior`,
            entrySpot: 'entrance',
          },
        })
      }
    }
    if (p.exit && p.exterior) {
      const id = `${p.place}_door_exit`
      if (!out.some((z) => z.id === id)) {
        out.push({
          id,
          areaId: `${p.place}_interior`,
          label: `Exit ${p.name}`,
          shape: 'box',
          center: scaleVec(p.exit.center, intScale),
          size: scaleVec(p.exit.size, intScale),
          action: {
            type: 'load_area',
            areaId: p.place,
            entrySpot: `${p.place}_courtyard`,
          },
        })
      }
    }

    // Side doors / return doors (living room → bedroom/kitchen/rooms, etc.)
    for (const link of p.links ?? []) {
      if (out.some((z) => z.id === link.id)) continue
      const areaId =
        p.exterior && p.interior
          ? `${p.place}_interior`
          : p.interior && !p.exterior
            ? p.place
            : p.place
      const linkScale =
        p.exterior && p.interior ? intScale : p.scale ?? 1
      const size = link.size ?? { x: 1.2, y: 2.2, z: 1.2 }
      out.push({
        id: link.id,
        areaId,
        label: link.label ?? `To ${link.to}`,
        shape: 'box',
        center: scaleVec(link.center, linkScale),
        size: scaleVec(size, linkScale),
        action: {
          type: 'load_area',
          areaId: link.to,
          entrySpot: link.entrySpot,
        },
      })
    }
  }
  return out
}

function disposeObject(root: THREE.Object3D): void {
  disposeObjectDeep(root)
}

/**
 * Lift / spiral-search until the hero capsule is not intersecting solids.
 * Fixes "walk anim in place" when spawn sits inside a bad AABB collider.
 */
function clearSpawn(
  physics: RAPIER.World,
  stand: { x: number; y: number; z: number },
  bounds?: { minX: number; maxX: number; minZ: number; maxZ: number } | null,
): { x: number; y: number; z: number } {
  const halfH = capsuleHalfHeight()
  const radius = movementSettings.capsuleRadius
  const shape = new RAPIER.Capsule(halfH, radius)
  const centerOff = capsuleCenterOffset()

  const blocked = (x: number, y: number, z: number): boolean => {
    let hit = false
    physics.intersectionsWithShape(
      { x, y: y + centerOff, z },
      { x: 0, y: 0, z: 0, w: 1 },
      shape,
      (collider) => {
        // Ignore the hero's own kinematic capsule
        const body = collider.parent()
        if (
          body &&
          (body.bodyType() === RAPIER.RigidBodyType.KinematicPositionBased ||
            body.bodyType() === RAPIER.RigidBodyType.KinematicVelocityBased ||
            body.bodyType() === RAPIER.RigidBodyType.Dynamic)
        ) {
          return true
        }
        // Thin floor / ceiling slabs under feet or above head are not "stuck"
        const t = collider.translation()
        const sh = collider.shape as { halfExtents?: { x: number; y: number; z: number } } | null
        const he = sh?.halfExtents
        if (he && he.y <= 0.35) {
          const top = t.y + he.y
          const bottom = t.y - he.y
          if (top <= y + 0.15) return true
          if (bottom >= y + 1.45) return true
        }
        hit = true
        return false
      },
    )
    return hit
  }

  if (!blocked(stand.x, stand.y, stand.z)) return stand

  // Lift straight up first
  for (let lift = 0.1; lift <= 2.5; lift += 0.1) {
    const y = stand.y + lift
    if (!blocked(stand.x, y, stand.z)) return { x: stand.x, y, z: stand.z }
  }

  // Spiral in XZ while slightly elevated
  for (let r = 0.4; r <= 6; r += 0.4) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) {
      const x = stand.x + Math.cos(a) * r
      const z = stand.z + Math.sin(a) * r
      if (bounds) {
        if (x < bounds.minX + 0.5 || x > bounds.maxX - 0.5) continue
        if (z < bounds.minZ + 0.5 || z > bounds.maxZ - 0.5) continue
      }
      for (const lift of [0.15, 0.4, 0.8, 1.2]) {
        const y = stand.y + lift
        if (!blocked(x, y, z)) return { x, y, z }
      }
    }
  }

  return { x: stand.x, y: stand.y + 1.2, z: stand.z }
}

async function spawnYardCow(
  scene: THREE.Scene,
  pos: { x: number; y: number; z: number },
): Promise<THREE.Object3D | null> {
  try {
    const gltf = await loadGltf('/models/cow.glb')
    const cow = gltf.scene
    cow.name = 'yard-cow'
    cow.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(cow)
    const size = box.getSize(new THREE.Vector3())
    const h = Math.max(size.y, 0.01)
    cow.scale.multiplyScalar(1.1 / h)
    cow.updateMatrixWorld(true)
    const fitted = new THREE.Box3().setFromObject(cow)
    if (Number.isFinite(fitted.min.y)) cow.position.y -= fitted.min.y
    cow.position.x += pos.x
    cow.position.y += pos.y
    cow.position.z += pos.z
    cow.rotation.y = Math.PI * 0.35
    scene.add(cow)
    return cow
  } catch (err) {
    console.warn('[WorldManager] cow.glb missing', err)
    return null
  }
}

export async function loadAllData(): Promise<WorldDataBundle> {
  const [world, areasFile, zonesFile, spotsFile, recipe] = await Promise.all([
    fetch('/data/sample_world.json').then((r) => r.json()),
    fetch('/data/areas.json').then((r) => r.json()),
    fetch('/data/zones.json').then((r) => r.json()),
    fetch('/data/spots.json').then((r) => r.json()),
    fetch('/data/sample_recipe.json').then((r) => r.json()),
  ])

  return {
    world: world as WorldDef,
    areas: (areasFile as { areas: AreaDef[] }).areas,
    zones: (zonesFile as { zones: ZoneDef[] }).zones,
    cameraViews: (zonesFile as { cameraViews: CameraView[] }).cameraViews,
    spots: (spotsFile as { spots: SpotDef[] }).spots,
    recipe: recipe as RecipeDef,
  }
}
