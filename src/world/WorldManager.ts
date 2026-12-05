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

  findSpot(id: string): SpotDef | undefined {
    return this.data.spots.find((s) => s.id === id)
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
    }

    this.floorY = this.current?.worldColliders?.floorY ?? 0

    camera.setConfig(cam)
    camera.setView(null)
    camera.setIndoor(indoor)
    // Only large meshes for camera collision — tiny props cause the camera
    // to slam into the player or clip inside furniture.
    camera.setCollisionTargets(
      floorTargets.filter((o) => {
        if (!(o instanceof THREE.Mesh) || !o.geometry) return false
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

    const spot = entrySpotId ? this.findSpot(entrySpotId) : null
    const viewScale =
      this.current && this.loader.getPlace(this.current.placeId)
        ? this.loader.placeScale(
            this.loader.getPlace(this.current.placeId)!,
            this.current.view,
          )
        : 1
    let stand = spot
      ? scaleVec(spot.position, viewScale)
      : { ...spawn }

    // Never hardcode floor height — raycast straight down from the spawn
    if (floorTargets.length) {
      const towardDoor =
        this.current?.view === 'exterior'
          ? { x: 0, z: spawn.z - 8 }
          : { x: spawn.x, z: spawn.z - 4 }
      stand = findSpawnOnFloor(floorTargets, stand, towardDoor)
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

    // Sit a hair above the probed floor so feet are not buried in the mesh
    stand = { ...stand, y: stand.y + 0.04 }
    player.setGroundY(stand.y)
    player.setPosition(stand.x, stand.y, stand.z)

    const facing = spot ? spot.rotationY : facingYaw(spawnFacing.x, spawnFacing.z)
    player.character.root.rotation.y = facing
    camera.snapTo(player.character.root)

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
      spawn: p.spawn,
      camera: p.camera,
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
          name: `${p.name} Interior`,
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
    for (const [name, pos] of Object.entries(p.spots)) {
      const id = `${p.place}_${name}`
      if (out.some((s) => s.id === id)) continue
      out.push({
        id,
        areaId: p.place,
        label: name,
        position: { ...pos },
        rotationY: 0,
      })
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

/** Door / exit zones derived from places.json so new folders need no code changes. */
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
            entrySpot: undefined,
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
  }
  return out
}

function disposeObject(root: THREE.Object3D): void {
  disposeObjectDeep(root)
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
