import * as THREE from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import { createNpcActor, type NpcActor } from './npcActor'
import { sound } from '../audio/sound'

type PlaceAmbient = 'birds' | 'kitchen' | 'playground' | 'city' | 'mosque' | 'soft'

interface BgNpcDef {
  id: string
  child?: boolean
  modelUrl?: string
  height?: number
  behavior: 'patrol' | 'idle' | 'sit' | 'talk_pair'
  /** Absolute world spots when absolute=true; otherwise offsets from spawn */
  spots: Array<{ x: number; z: number }>
  absolute?: boolean
}

/**
 * Background cast — ONLY people who belong in that place.
 * Story recipes spawn their own cast; when storyNpcCount > 0 we skip ambient.
 */
const PLACE_CAST: Record<string, { ambient: PlaceAmbient; npcs: BgNpcDef[] }> = {
  home: {
    ambient: 'birds',
    npcs: [
      {
        id: 'Bilal',
        child: true,
        modelUrl: '/models/bilal.glb',
        behavior: 'patrol',
        spots: [
          { x: 2.2, z: 2.0 },
          { x: 0.4, z: 3.2 },
        ],
      },
    ],
  },
  home_interior: {
    ambient: 'soft',
    npcs: [
      {
        id: 'Billu',
        modelUrl: '/models/billu.glb',
        height: 0.25,
        behavior: 'sit',
        spots: [{ x: -2.2, z: -1.6 }],
      },
      {
        id: 'Dada Jan',
        behavior: 'sit',
        spots: [{ x: -2.4, z: -0.8 }],
      },
      {
        id: 'Aunty Amina',
        child: false,
        modelUrl: '/models/aunty_amina.glb',
        behavior: 'sit',
        spots: [{ x: -1.2, z: 0.2 }],
      },
    ],
  },
  home_rooms: {
    ambient: 'soft',
    npcs: [
      {
        id: 'Dadi Jan',
        behavior: 'idle',
        spots: [{ x: -0.8, z: -1.5 }],
      },
    ],
  },
  kitchen: {
    ambient: 'kitchen',
    npcs: [],
  },
  city: {
    ambient: 'city',
    npcs: [
      {
        id: 'Uncle Saeed',
        modelUrl: '/models/uncle_saeed.glb',
        height: 1.75,
        behavior: 'idle',
        spots: [{ x: 5.5, z: 1.2 }],
        absolute: true,
      },
      {
        id: 'Shamma',
        child: true,
        modelUrl: '/models/shamma.glb',
        height: 1.3,
        behavior: 'patrol',
        spots: [
          { x: -6.5, z: 2.5 },
          { x: -5.0, z: 1.0 },
        ],
        absolute: true,
      },
    ],
  },
  mosque: {
    ambient: 'mosque',
    npcs: [
      {
        id: 'Professor Aslam',
        modelUrl: '/models/professor_aslam.glb',
        height: 1.75,
        behavior: 'idle',
        spots: [{ x: -2.0, z: 2.0 }],
      },
      {
        id: 'Aunty Amina',
        child: false,
        modelUrl: '/models/aunty_amina.glb',
        behavior: 'idle',
        spots: [{ x: -2.5, z: 1.0 }],
      },
    ],
  },
  mosque_interior: {
    ambient: 'mosque',
    npcs: [
      {
        id: 'worshipper',
        behavior: 'sit',
        spots: [{ x: -1.5, z: -2 }],
      },
      {
        id: 'elder',
        behavior: 'idle',
        spots: [{ x: 1.2, z: -3 }],
      },
    ],
  },
  outdoor: {
    ambient: 'birds',
    npcs: [
      {
        id: 'Doggi',
        modelUrl: '/models/doggi.glb',
        height: 0.6,
        behavior: 'patrol',
        spots: [
          { x: 2, z: 1 },
          { x: -1.5, z: 2 },
          { x: 3, z: 3 },
        ],
      },
      {
        id: 'Bilal',
        child: true,
        modelUrl: '/models/bilal.glb',
        behavior: 'patrol',
        spots: [
          { x: -2, z: 1 },
          { x: 1, z: -1 },
        ],
      },
    ],
  },
  bedroom: {
    ambient: 'soft',
    npcs: [
      {
        id: 'Billu',
        modelUrl: '/models/billu.glb',
        height: 0.25,
        behavior: 'sit',
        spots: [{ x: 1.5, z: -1.2 }],
      },
      {
        id: 'Bilal',
        child: true,
        modelUrl: '/models/bilal.glb',
        behavior: 'idle',
        spots: [{ x: -1.2, z: 0.8 }],
      },
    ],
  },
  school: {
    ambient: 'playground',
    npcs: [
      {
        id: 'Professor Aslam',
        modelUrl: '/models/professor_aslam.glb',
        height: 1.75,
        behavior: 'idle',
        spots: [{ x: 14, z: 24.5 }],
        absolute: true,
      },
      {
        id: 'Aunty Amina',
        child: false,
        modelUrl: '/models/aunty_amina.glb',
        behavior: 'patrol',
        spots: [
          { x: 14.5, z: 19 },
          { x: 10, z: 20 },
        ],
        absolute: true,
      },
      {
        id: 'Shamma',
        child: true,
        modelUrl: '/models/shamma.glb',
        height: 1.3,
        behavior: 'patrol',
        spots: [
          { x: 8, z: 18 },
          { x: 12, z: 16 },
        ],
        absolute: true,
      },
    ],
  },
  school_interior: {
    ambient: 'soft',
    npcs: [
      {
        id: 'Professor Aslam',
        modelUrl: '/models/professor_aslam.glb',
        height: 1.75,
        behavior: 'idle',
        spots: [{ x: -3.5, z: 0.4 }],
        absolute: true,
      },
      {
        id: 'Aunty Amina',
        child: false,
        modelUrl: '/models/aunty_amina.glb',
        behavior: 'idle',
        spots: [{ x: 0.8, z: -3.4 }],
        absolute: true,
      },
      {
        id: 'Shamma',
        child: true,
        modelUrl: '/models/shamma.glb',
        height: 1.3,
        behavior: 'sit',
        spots: [{ x: 0.1, z: -1.6 }],
        absolute: true,
      },
      {
        id: 'Bilal',
        child: true,
        modelUrl: '/models/bilal.glb',
        behavior: 'sit',
        spots: [{ x: 1.6, z: 0.0 }],
        absolute: true,
      },
    ],
  },
}

export interface LivingWorld {
  setPhysics(world: RAPIER.World | null): void
  setPlace(placeId: string, floorY: number, spawn: { x: number; y: number; z: number }): Promise<void>
  update(dt: number, heroPos: THREE.Vector3, camPos: THREE.Vector3): void
  setStoryNpcCount(n: number): void
  getActors(): NpcActor[]
  clear(): void
  dispose(): void
}

const MAX_ANIMATED = 4

export function createLivingWorld(scene: THREE.Scene): LivingWorld {
  const root = new THREE.Group()
  root.name = 'living-world'
  scene.add(root)

  let actors: NpcActor[] = []
  let storyNpcCount = 0
  let disposed = false
  let physics: RAPIER.World | null = null

  function setPhysics(world: RAPIER.World | null): void {
    physics = world
  }

  async function setPlace(
    id: string,
    floorY: number,
    spawn: { x: number; y: number; z: number },
  ): Promise<void> {
    if (disposed) return
    clearActors()
    const def = PLACE_CAST[id] ?? PLACE_CAST[id.replace(/_interior$/, '')] ?? null
    const ambient = def?.ambient ?? (id.includes('interior') || id === 'kitchen' ? 'soft' : 'birds')
    sound.startPlaceAmbient(ambient)

    if (!def) return
    if (storyNpcCount > 0) return

    const room = Math.max(1, MAX_ANIMATED - Math.min(2, storyNpcCount))
    const pick = def.npcs.slice(0, Math.min(3, room))

    for (const n of pick) {
      if (disposed) return
      const origin = n.spots[0]
      const pos = n.absolute
        ? { x: origin.x, y: floorY, z: origin.z }
        : {
            x: spawn.x + origin.x,
            y: floorY,
            z: spawn.z + origin.z,
          }

      try {
        const actor = await createNpcActor(n.id, pos, {
          child: n.child,
          modelUrl: n.modelUrl,
          height: n.height,
          physics: physics ?? undefined,
        })
        root.add(actor.root)
        if (n.behavior === 'patrol') {
          const points = n.spots.map((s) =>
            n.absolute
              ? { x: s.x, y: floorY, z: s.z }
              : { x: spawn.x + s.x, y: floorY, z: spawn.z + s.z },
          )
          actor.setBehavior({ kind: 'patrol', points, speed: /doggi|billu/i.test(n.id) ? 1.4 : 1.1 })
        } else if (n.behavior === 'sit') {
          actor.setBehavior({ kind: 'sit' })
        } else {
          actor.setBehavior({ kind: 'idle' })
        }
        actors.push(actor)
      } catch (err) {
        console.warn('[livingWorld] npc failed', n.id, err)
      }
    }
  }

  function update(dt: number, heroPos: THREE.Vector3, camPos: THREE.Vector3): void {
    const budget = { used: 0, max: MAX_ANIMATED }
    for (const a of actors) {
      a.update(dt, { heroPos, camPos, animateBudget: budget })
    }
  }

  function setStoryNpcCount(n: number): void {
    storyNpcCount = n
  }

  function getActors(): NpcActor[] {
    return actors
  }

  function clearActors(): void {
    for (const a of actors) a.dispose()
    actors = []
  }

  function clear(): void {
    clearActors()
  }

  function dispose(): void {
    disposed = true
    clearActors()
    scene.remove(root)
  }

  return {
    setPhysics,
    setPlace,
    update,
    setStoryNpcCount,
    getActors,
    clear,
    dispose,
  }
}
