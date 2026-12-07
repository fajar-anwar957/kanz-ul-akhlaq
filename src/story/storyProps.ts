/**
 * Spawn episode props from public/props via heroProps + register them in heroActions.
 */
import * as THREE from 'three'
import {
  getPropCatalogEntry,
  loadPropModel,
  loadPropsCatalog,
  placePropOnGround,
  type PropCatalogEntry,
} from '../game/heroProps'
import type { HeroActions, WorldIndexObject } from '../game/heroActions'
import type { EpisodePropSpawn } from './types'

export interface SpawnedStoryProp {
  id: string
  prop: string
  at: string
  mesh: THREE.Object3D
  /** Hidden inside a parent prop until inspect/find reveals it. */
  hiddenIn: string | null
  revealed: boolean
  catalog?: PropCatalogEntry
}

export interface StoryPropRuntime {
  props: Map<string, SpawnedStoryProp>
  spawn(
    list: EpisodePropSpawn[] | undefined,
    placeId: string,
    resolveAt: (at: string) => { x: number; y: number; z: number } | null,
  ): Promise<void>
  get(id: string): SpawnedStoryProp | undefined
  reveal(id: string): THREE.Object3D | null
  attachToHand(id: string, hand: THREE.Object3D): boolean
  attachToNpc(id: string, npcRoot: THREE.Object3D): boolean
  placeOnTarget(id: string, pos: { x: number; y: number; z: number }, topY?: number): boolean
  clear(): void
}

export function createStoryPropRuntime(
  scene: THREE.Scene,
  heroActions: HeroActions,
): StoryPropRuntime {
  const props = new Map<string, SpawnedStoryProp>()
  const root = new THREE.Group()
  root.name = 'story-props'
  scene.add(root)

  function registerWorld(sp: SpawnedStoryProp, placeId: string, pos: { x: number; y: number; z: number }) {
    const entry = sp.catalog
    const actions = [...(entry?.actions || ['pick_up', 'carry', 'give', 'place', 'look', 'inspect'])]
    if (!actions.includes('inspect')) actions.push('inspect')
    if (!actions.includes('pick_up') && actions.includes('carry')) actions.push('pick_up')
    const obj: WorldIndexObject = {
      id: sp.id,
      place: placeId,
      spot: sp.at,
      type: sp.prop,
      kind: 'story_prop',
      position: { x: pos.x, y: pos.y, z: pos.z },
      actions,
      label: entry?.name || sp.prop,
      item: sp.id,
    }
    heroActions.registerObject(obj)
  }

  return {
    props,

    async spawn(list, placeId, resolveAt) {
      this.clear()
      if (!list?.length) return
      await loadPropsCatalog()

      // Parents first (props whose `at` is a world spot), then nested props.
      const ordered = [...list].sort((a, b) => {
        const aNest = list.some((p) => p.id === a.at) ? 1 : 0
        const bNest = list.some((p) => p.id === b.at) ? 1 : 0
        return aNest - bNest
      })

      for (const spec of ordered) {
        const mesh = await loadPropModel(spec.prop)
        if (!mesh) continue
        const catalog = getPropCatalogEntry(spec.prop)
        const parentProp = props.get(spec.at)
        const nested = Boolean(parentProp)
        let pos = resolveAt(spec.at)
        if (!pos && parentProp) {
          pos = {
            x: parentProp.mesh.position.x,
            y: parentProp.mesh.position.y,
            z: parentProp.mesh.position.z,
          }
        }
        if (!pos) {
          console.warn(`[storyProps] no position for ${spec.id} at=${spec.at}`)
          continue
        }
        let at = pos

        // Keep ≥0.8 m from other visible floor props
        if (!nested) {
          const others = [...props.values()].filter((p) => p.revealed)
          for (let attempt = 0; attempt < 8; attempt++) {
            const clash = others.find(
              (o) => Math.hypot(at.x - o.mesh.position.x, at.z - o.mesh.position.z) < 0.8,
            )
            if (!clash) break
            const ang = (attempt / 8) * Math.PI * 2
            at = {
              x: clash.mesh.position.x + Math.cos(ang) * 0.8,
              y: at.y,
              z: clash.mesh.position.z + Math.sin(ang) * 0.8,
            }
          }
        }

        placePropOnGround(mesh, at.x, at.z, at.y)
        mesh.visible = !nested
        mesh.userData.storyPropId = spec.id
        mesh.userData.propKind = spec.prop
        root.add(mesh)

        const sp: SpawnedStoryProp = {
          id: spec.id,
          prop: spec.prop,
          at: spec.at,
          mesh,
          hiddenIn: nested ? spec.at : null,
          revealed: !nested,
          catalog,
        }
        props.set(spec.id, sp)
        if (!nested) {
          registerWorld(sp, placeId, pos)
        }
        console.info(
          `[storyProps] spawned ${spec.id} (${spec.prop}) at ${spec.at}` +
            (nested ? ' [hidden]' : ''),
        )
      }
    },

    get(id) {
      return props.get(id) || [...props.values()].find((p) => p.prop === id || p.id === id)
    },

    reveal(id) {
      const sp = this.get(id)
      if (!sp) return null
      sp.revealed = true
      sp.hiddenIn = null
      sp.mesh.visible = true
      // Slight pop above parent
      sp.mesh.position.y += 0.15
      return sp.mesh
    },

    attachToHand(id, hand) {
      const sp = this.get(id)
      if (!sp) return false
      sp.mesh.visible = true
      hand.attach(sp.mesh)
      sp.mesh.position.set(0.12, 0.02, 0.08)
      sp.mesh.scale.setScalar(1)
      heroActions.unregisterObject(sp.id)
      return true
    },

    attachToNpc(id, npcRoot) {
      const sp = this.get(id)
      if (!sp) return false
      sp.mesh.visible = true
      npcRoot.attach(sp.mesh)
      sp.mesh.position.set(0.22, 0.95, 0.18)
      heroActions.unregisterObject(sp.id)
      return true
    },

    placeOnTarget(id, pos, topY = 0.02) {
      const sp = this.get(id)
      if (!sp) return false
      root.attach(sp.mesh)
      placePropOnGround(sp.mesh, pos.x, pos.z, pos.y + topY)
      sp.mesh.visible = true
      return true
    },

    clear() {
      for (const sp of props.values()) {
        heroActions.unregisterObject(sp.id)
        sp.mesh.parent?.remove(sp.mesh)
      }
      props.clear()
      while (root.children.length) root.remove(root.children[0])
    },
  }
}
