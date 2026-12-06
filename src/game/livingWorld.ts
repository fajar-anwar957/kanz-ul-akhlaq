import * as THREE from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import { createNpcActor, type NpcActor } from './npcActor'
import { sound } from '../audio/sound'

type PlaceAmbient = 'birds' | 'kitchen' | 'playground' | 'city' | 'mosque' | 'soft'

interface BgNpcDef {
  id: string
  child?: boolean
  modelUrl?: string
  behavior: 'patrol' | 'idle' | 'sit' | 'talk_pair'
  /** Offsets from spawn / spots in metres */
  spots: Array<{ x: number; z: number }>
}

/** Background cast — spots are offsets from the place spawn (metres). */
const PLACE_CAST: Record<string, { ambient: PlaceAmbient; npcs: BgNpcDef[] }> = {
  home: {
    ambient: 'birds',
    npcs: [
      {
        id: 'Ammi',
        modelUrl: '/models/aunty_amina.glb',
        behavior: 'patrol',
        spots: [
          { x: -2.2, z: -1.5 },
          { x: 1.5, z: -2.2 },
          { x: -0.5, z: 0.8 },
        ],
      },
      {
        id: 'Hamza',
        child: true,
        modelUrl: '/models/yusuf.glb',
        behavior: 'patrol',
        spots: [
          { x: 2.5, z: 1.5 },
          { x: 0.5, z: 2.8 },
        ],
      },
    ],
  },
  home_interior: {
    ambient: 'soft',
    npcs: [
      {
        // Dada Jan reading on the armchair (offset from living-room spawn)
        id: 'Dada Jan',
        behavior: 'sit',
        spots: [{ x: -4.45, z: -1.8 }],
      },
      {
        // Ammi tidying near the bookcase
        id: 'Ammi',
        modelUrl: '/models/aunty_amina.glb',
        behavior: 'patrol',
        spots: [
          { x: -3.5, z: -4.15 },
          { x: -2.8, z: -3.4 },
          { x: -3.9, z: -3.6 },
        ],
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
    npcs: [
      {
        id: 'Ammi',
        modelUrl: '/models/aunty_amina.glb',
        behavior: 'patrol',
        spots: [
          { x: 0.4, z: -1.2 },
          { x: 2.5, z: 0.5 },
          { x: -0.5, z: 1.2 },
        ],
      },
    ],
  },
  school: {
    ambient: 'playground',
    npcs: [
      {
        id: 'Shamma',
        child: true,
        modelUrl: '/models/bilal.glb',
        behavior: 'patrol',
        spots: [
          { x: -3, z: -2 },
          { x: -1, z: 0 },
          { x: -4, z: 1 },
        ],
      },
      {
        id: 'classmate',
        child: true,
        modelUrl: '/models/yusuf.glb',
        behavior: 'patrol',
        spots: [
          { x: 3, z: -3 },
          { x: 2, z: -0.5 },
        ],
      },
      {
        id: 'friend_a',
        child: true,
        modelUrl: '/models/yusuf.glb',
        behavior: 'talk_pair',
        spots: [{ x: -2.2, z: -4 }],
      },
      {
        id: 'friend_b',
        child: true,
        modelUrl: '/models/bilal.glb',
        behavior: 'talk_pair',
        spots: [{ x: -1.4, z: -4 }],
      },
    ],
  },
  city: {
    ambient: 'city',
    npcs: [
      {
        id: 'neighbour',
        modelUrl: '/models/aunty_amina.glb',
        behavior: 'patrol',
        spots: [
          { x: -4, z: -2 },
          { x: -2, z: 2 },
          { x: 1, z: -1 },
        ],
      },
      {
        id: 'shopkeeper',
        behavior: 'idle',
        spots: [{ x: 3.5, z: -3 }],
      },
      {
        id: 'passerby',
        child: true,
        modelUrl: '/models/yusuf.glb',
        behavior: 'patrol',
        spots: [
          { x: 2, z: 4 },
          { x: -1, z: 1 },
        ],
      },
    ],
  },
  mosque: {
    ambient: 'mosque',
    npcs: [
      {
        id: 'uncle',
        behavior: 'patrol',
        spots: [
          { x: -3, z: -1.5 },
          { x: 2, z: 0.5 },
        ],
      },
      {
        id: 'friend_m',
        child: true,
        modelUrl: '/models/bilal.glb',
        behavior: 'idle',
        spots: [{ x: 1.5, z: -2.5 }],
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
}

export interface LivingWorld {
  setPhysics(world: RAPIER.World | null): void
  setPlace(placeId: string, floorY: number, spawn: { x: number; y: number; z: number }): Promise<void>
  update(dt: number, heroPos: THREE.Vector3, camPos: THREE.Vector3): void
  /** Story NPCs already on screen — reduce background animation budget. */
  setStoryNpcCount(n: number): void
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
    const base = id
    const def = PLACE_CAST[base] ?? PLACE_CAST[id.replace(/_interior$/, '')] ?? null
    const ambient = def?.ambient ?? (id.includes('interior') || id === 'kitchen' ? 'soft' : 'birds')
    sound.startPlaceAmbient(ambient)

    if (!def) return

    // Story scenes own the room — no ambient family cluttering the spots
    if (storyNpcCount > 0) return

    // Cap background cast so total animated stays ≤ 4 with story NPCs
    const room = Math.max(1, MAX_ANIMATED - Math.min(2, storyNpcCount))
    const pick = def.npcs.slice(0, Math.min(2, room))

    for (const n of pick) {
      if (disposed) return
      const origin = n.spots[0]
      // spots[] are offsets from the place spawn
      const pos = {
        x: spawn.x + origin.x,
        y: floorY,
        z: spawn.z + origin.z,
      }

      try {
        const actor = await createNpcActor(n.id, pos, {
          child: n.child,
          modelUrl: n.modelUrl,
          physics: physics ?? undefined,
        })
        if (disposed) {
          actor.dispose()
          return
        }
        if (n.behavior === 'patrol' && n.spots.length >= 2) {
          actor.setBehavior({
            kind: 'patrol',
            points: n.spots.map((s) => ({
              x: spawn.x + s.x,
              y: floorY,
              z: spawn.z + s.z,
            })),
            speed: 0.95,
          })
        } else if (n.behavior === 'sit') {
          actor.setBehavior({ kind: 'sit' })
        } else if (n.behavior === 'talk_pair') {
          actor.setBehavior({ kind: 'talk_pair' })
        } else {
          actor.setBehavior({ kind: 'idle' })
        }
        root.add(actor.root)
        actors.push(actor)
      } catch (err) {
        console.warn('[livingWorld] spawn failed', n.id, err)
      }
    }

    // Pair talkers face each other
    const talkers = actors.filter((_actor, i) => pick[i]?.behavior === 'talk_pair')
    if (talkers.length >= 2) {
      talkers[0].setTalkPartner(talkers[1].root.position)
      talkers[1].setTalkPartner(talkers[0].root.position)
    }
  }

  function update(dt: number, heroPos: THREE.Vector3, camPos: THREE.Vector3): void {
    const budget = {
      used: Math.min(storyNpcCount, 2),
      max: MAX_ANIMATED,
    }
    // Update nearest NPCs first so animation budget goes to visible ones
    const sorted = [...actors].sort(
      (a, b) => a.root.position.distanceToSquared(camPos) - b.root.position.distanceToSquared(camPos),
    )
    for (const a of sorted) {
      a.update(dt, { heroPos, camPos, animateBudget: budget })
    }
  }

  function setStoryNpcCount(n: number): void {
    storyNpcCount = Math.max(0, n)
  }

  function clearActors(): void {
    for (const a of actors) a.dispose()
    actors = []
    root.clear()
  }

  function clear(): void {
    clearActors()
    sound.stopPlaceAmbient()
  }

  function dispose(): void {
    disposed = true
    clear()
    root.parent?.remove(root)
  }

  return { setPhysics, setPlace, update, setStoryNpcCount, clear, dispose }
}
