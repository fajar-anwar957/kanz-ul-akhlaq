import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import RAPIER from '@dimforge/rapier3d-compat'
import type { AreaDef, WorldDef } from '../types/data'
import { createPlaceholderOutdoor } from './placeholderOutdoor'
import { createProceduralModernRoom } from './proceduralRoom'

export interface LoadedArea {
  id: string
  root: THREE.Group
  dispose: () => void
}

/**
 * Loads any area from its definition. No area name is hardcoded in call sites —
 * the kind/model fields on the AreaDef decide how it is built.
 */
export async function loadArea(
  area: AreaDef,
  world: WorldDef,
  physicsWorld: RAPIER.World,
): Promise<LoadedArea> {
  // Clear previous dynamic colliders by recreating is handled by WorldManager
  if (area.kind === 'placeholder' || !area.model) {
    const root = createPlaceholderOutdoor(world.groundColor, physicsWorld)
    return {
      id: area.id,
      root,
      dispose: () => {
        root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose()
            const m = obj.material
            if (Array.isArray(m)) m.forEach((x) => x.dispose())
            else m.dispose()
          }
        })
      },
    }
  }

  // Try GLB first; fall back to procedural room so play works without the asset
  try {
    const root = await loadGlb(area.model)
    addFloorCollider(physicsWorld)
    return {
      id: area.id,
      root,
      dispose: () => disposeObject(root),
    }
  } catch (err) {
    console.warn(`GLB not found for ${area.id} (${area.model}), using procedural room.`, err)
    const root = createProceduralModernRoom(physicsWorld)
    return {
      id: area.id,
      root,
      dispose: () => disposeObject(root),
    }
  }
}

function loadGlb(url: string): Promise<THREE.Group> {
  const loader = new GLTFLoader()
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (gltf) => {
        const root = gltf.scene
        root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true
            obj.receiveShadow = true
          }
        })
        resolve(root)
      },
      undefined,
      reject,
    )
  })
}

function addFloorCollider(physicsWorld: RAPIER.World): void {
  physicsWorld.createCollider(RAPIER.ColliderDesc.cuboid(20, 0.1, 20).setTranslation(0, -0.1, 0))
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose()
      const m = obj.material
      if (Array.isArray(m)) m.forEach((x) => x.dispose())
      else m.dispose()
    }
  })
}
