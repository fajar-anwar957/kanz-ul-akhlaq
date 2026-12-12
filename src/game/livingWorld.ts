import * as THREE from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import { createNpcActor, type AmbientActivity, type NpcActor } from './npcActor'
import { characterHasModel } from './characterModels'
import { sound } from '../audio/sound'

type PlaceAmbient = 'birds' | 'kitchen' | 'playground' | 'city' | 'mosque' | 'soft'

interface BgNpcDef {
  id: string
  child?: boolean
  modelUrl?: string
  height?: number
  behavior: 'patrol' | 'idle' | 'sit' | 'talk_pair' | 'activity'
  activity?: AmbientActivity
  /** Absolute world spots when absolute=true; otherwise offsets from spawn */
  spots: Array<{ x: number; z: number }>
  absolute?: boolean
  /** Pair index for bench talk (shares look-at with another spawn) */
  talkWith?: string
}

/**
 * Background cast — ONLY animated real-model characters who belong in that place.
 * No capsule dummies. No T-pose models. Story recipes spawn their own cast.
 */
const PLACE_CAST: Record<string, { ambient: PlaceAmbient; npcs: BgNpcDef[] }> = {
  home: {
    ambient: 'birds',
    npcs: [
      {
        id: 'Dada Jan',
        behavior: 'activity',
        activity: 'read',
        spots: [{ x: -1.4, z: 0.6 }],
      },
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
        behavior: 'activity',
        activity: 'read',
        spots: [{ x: -1.2, z: 0.2 }],
      },
    ],
  },
  home_rooms: {
    ambient: 'soft',
    npcs: [
      {
        id: 'Dada Jan',
        behavior: 'activity',
        activity: 'read',
        spots: [{ x: 0.5, z: -0.8 }],
      },
    ],
  },
  kitchen: {
    ambient: 'kitchen',
    npcs: [
      {
        id: 'Dadi Jan',
        behavior: 'activity',
        activity: 'kitchen',
        spots: [{ x: 0.6, z: -0.4 }],
      },
    ],
  },
  city: {
    ambient: 'city',
    npcs: [
      {
        id: 'Uncle Saeed',
        modelUrl: '/models/uncle_saeed.glb',
        height: 1.75,
        behavior: 'activity',
        activity: 'shop',
        spots: [
          { x: 5.5, z: 1.2 },
          { x: 6.2, z: 0.6 },
        ],
        absolute: true,
      },
      {
        id: 'Shamma',
        child: true,
        modelUrl: '/models/shamma.glb',
        height: 1.3,
        behavior: 'activity',
        activity: 'play_ball',
        spots: [
          { x: -6.5, z: 2.5 },
          { x: -5.0, z: 1.0 },
          { x: -4.2, z: 2.8 },
        ],
        absolute: true,
      },
      {
        id: 'Bilal',
        child: true,
        modelUrl: '/models/bilal.glb',
        behavior: 'activity',
        activity: 'play_ball',
        spots: [
          { x: -5.5, z: 3.2 },
          { x: -4.0, z: 1.5 },
          { x: -6.0, z: 1.2 },
        ],
        absolute: true,
      },
      {
        id: 'Ali',
        child: true,
        behavior: 'activity',
        activity: 'bench_talk',
        spots: [{ x: -2.0, z: 3.5 }],
        absolute: true,
        talkWith: 'Zara',
      },
      {
        id: 'Zara',
        child: true,
        behavior: 'activity',
        activity: 'bench_talk',
        spots: [{ x: -1.2, z: 3.5 }],
        absolute: true,
        talkWith: 'Ali',
      },
    ],
  },
  mosque: {
    ambient: 'mosque',
    npcs: [
      {
        id: 'Abbu',
        behavior: 'activity',
        activity: 'sweep',
        spots: [
          { x: -2.0, z: 2.0 },
          { x: 0.5, z: 2.4 },
          { x: -1.0, z: 0.5 },
        ],
      },
    ],
  },
  mosque_interior: {
    ambient: 'mosque',
    npcs: [],
  },
  outdoor: {
    ambient: 'birds',
    npcs: [
      {
        id: 'cow',
        modelUrl: '/models/cow.glb',
        height: 1.1,
        behavior: 'idle',
        absolute: true,
        spots: [{ x: 4.0, z: 2.4 }],
      },
      {
        id: 'hen',
        modelUrl: '/models/chicken.glb',
        height: 0.35,
        behavior: 'patrol',
        absolute: true,
        spots: [
          { x: 5.0, z: 3.6 },
          { x: 5.6, z: 4.1 },
          { x: 4.5, z: 4.0 },
        ],
      },
      {
        id: 'hen2',
        modelUrl: '/models/chicken.glb',
        height: 0.35,
        behavior: 'patrol',
        absolute: true,
        spots: [
          { x: 5.8, z: 3.2 },
          { x: 4.8, z: 3.0 },
        ],
      },
      {
        id: 'Doggi',
        modelUrl: '/models/doggi.glb',
        height: 0.6,
        behavior: 'patrol',
        absolute: true,
        spots: [
          { x: 1.5, z: 1.0 },
          { x: -1.0, z: 2.0 },
          { x: 2.0, z: 3.5 },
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
    ],
  },
  school: {
    ambient: 'playground',
    npcs: [
      {
        id: 'Teacher Amina',
        child: false,
        modelUrl: '/models/aunty_amina.glb',
        behavior: 'activity',
        activity: 'bench_talk',
        spots: [
          { x: 14, z: 24.5 },
          { x: 14.5, z: 19 },
        ],
        absolute: true,
      },
      {
        id: 'Shamma',
        child: true,
        modelUrl: '/models/shamma.glb',
        height: 1.3,
        behavior: 'activity',
        activity: 'play_ball',
        spots: [
          { x: 8, z: 18 },
          { x: 12, z: 16 },
          { x: 10, z: 20 },
        ],
        absolute: true,
      },
      {
        id: 'Bilal',
        child: true,
        modelUrl: '/models/bilal.glb',
        behavior: 'activity',
        activity: 'play_ball',
        spots: [
          { x: 9, z: 17 },
          { x: 11, z: 19 },
          { x: 7.5, z: 19.5 },
        ],
        absolute: true,
      },
    ],
  },
  school_interior: {
    ambient: 'soft',
    npcs: [
      {
        id: 'Teacher Amina',
        child: false,
        modelUrl: '/models/aunty_amina.glb',
        behavior: 'activity',
        activity: 'bench_talk',
        // Floor beside teacher's desk (not on it)
        spots: [{ x: -2.8, z: 1.0 }],
        absolute: true,
      },
      {
        id: 'Shamma',
        child: true,
        modelUrl: '/models/shamma.glb',
        height: 1.3,
        behavior: 'idle',
        // Floor beside student desk
        spots: [{ x: 0.1, z: -2.2 }],
        absolute: true,
      },
      {
        id: 'Bilal',
        child: true,
        modelUrl: '/models/bilal.glb',
        behavior: 'idle',
        // Floor beside student desk
        spots: [{ x: 2.2, z: 0.0 }],
        absolute: true,
      },
    ],
  },
}

export interface LivingWorld {
  setPhysics(world: RAPIER.World | null): void
  setPlace(placeId: string, floorY: number, spawn: { x: number; y: number; z: number }): Promise<void>
  update(dt: number, heroPos: THREE.Vector3, camPos: THREE.Vector3): void
  /** Hide ambient copies of story cast (by id). Restores them when n is 0. */
  setStoryNpcCount(n: number, castIds?: string[]): void
  getActors(): NpcActor[]
  clear(): void
  dispose(): void
}

const MAX_ANIMATED = 4

const ANIMAL_NPC = /billu|doggi|dogi|hen|calf|cow|chicken|kitten|cat|\bdog\b/i

/** Stand on the floor beside a furniture marker — never on the seat/desk. */
function floorBeside(spot: { x: number; z: number }, salt: number): { x: number; z: number } {
  const side = salt % 2 === 0 ? 1 : -1
  return {
    x: spot.x + side * 0.7,
    z: spot.z + 0.6,
  }
}

function usesFurnitureSpot(n: BgNpcDef): boolean {
  if (ANIMAL_NPC.test(n.id)) return false
  return (
    n.behavior === 'sit' ||
    n.behavior === 'talk_pair' ||
    n.activity === 'bench_talk' ||
    n.activity === 'read' ||
    n.activity === 'kitchen'
  )
}

export function createLivingWorld(scene: THREE.Scene): LivingWorld {
  const root = new THREE.Group()
  root.name = 'living-world'
  scene.add(root)

  let actors: NpcActor[] = []
  let storyNpcCount = 0
  let storyCastKeys = new Set<string>()
  let disposed = false
  let physics: RAPIER.World | null = null
  let lastPlace: { id: string; floorY: number; spawn: { x: number; y: number; z: number } } | null =
    null

  function setPhysics(world: RAPIER.World | null): void {
    physics = world
  }

  function applyStoryHide(): void {
    const hideAllPeople = storyNpcCount > 0 && storyCastKeys.size === 0
    for (const a of actors) {
      if (ANIMAL_NPC.test(a.id)) {
        a.setHidden(false)
        continue
      }
      const key = a.id.trim().toLowerCase()
      const hide =
        storyNpcCount > 0 && (hideAllPeople || storyCastKeys.has(key))
      a.setHidden(hide)
    }
  }

  async function setPlace(
    id: string,
    floorY: number,
    spawn: { x: number; y: number; z: number },
  ): Promise<void> {
    if (disposed) return
    lastPlace = { id, floorY, spawn }
    clearActors()
    const def = PLACE_CAST[id] ?? PLACE_CAST[id.replace(/_interior$/, '')] ?? null
    const ambient = def?.ambient ?? (id.includes('interior') || id === 'kitchen' ? 'soft' : 'birds')
    sound.startPlaceAmbient(ambient)

    if (!def) return
    const yardAnimals = id === 'outdoor' || id === 'home'
    if (storyNpcCount > 0 && !yardAnimals) return

    const room = Math.max(
      yardAnimals ? 4 : 1,
      MAX_ANIMATED - Math.min(2, storyNpcCount),
    )
    const seen = new Set<string>()
    const pick: BgNpcDef[] = []
    for (const n of def.npcs) {
      const key = n.id.trim().toLowerCase()
      if (seen.has(key)) continue
      if (!characterHasModel(n.id, n.modelUrl)) {
        console.warn(`[livingWorld] skip ambient "${n.id}" — needs a model`)
        continue
      }
      seen.add(key)
      pick.push(n)
      const cap = yardAnimals ? 4 : Math.min(4, room + 1)
      if (pick.length >= cap) break
    }

    const MIN_SEP = 0.8
    const occupied: Array<{ x: number; z: number }> = [{ x: spawn.x, z: spawn.z }]
    const byId = new Map<string, NpcActor>()

    for (const n of pick) {
      if (disposed) return
      const offFurniture = usesFurnitureSpot(n)
      const origin0 = offFurniture ? floorBeside(n.spots[0], 0) : n.spots[0]
      let pos = n.absolute
        ? { x: origin0.x, y: floorY, z: origin0.z }
        : {
            x: spawn.x + origin0.x,
            y: floorY,
            z: spawn.z + origin0.z,
          }
      for (let attempt = 0; attempt < 12; attempt++) {
        const clash = occupied.find(
          (o) => Math.hypot(pos.x - o.x, pos.z - o.z) < MIN_SEP,
        )
        if (!clash) break
        const ang = (attempt / 12) * Math.PI * 2
        pos = {
          x: clash.x + Math.cos(ang) * MIN_SEP,
          y: floorY,
          z: clash.z + Math.sin(ang) * MIN_SEP,
        }
      }
      occupied.push({ x: pos.x, z: pos.z })

      try {
        const actor = await createNpcActor(n.id, pos, {
          child: n.child,
          modelUrl: n.modelUrl,
          height: n.height,
          physics: physics ?? undefined,
        })
        if (!actor) continue
        root.add(actor.root)
        const points = n.spots.map((s, i) => {
          const p = offFurniture ? floorBeside(s, i) : s
          return n.absolute
            ? { x: p.x, y: floorY, z: p.z }
            : { x: spawn.x + p.x, y: floorY, z: spawn.z + p.z }
        })
        if (n.behavior === 'activity' && n.activity) {
          actor.setBehavior({
            kind: 'activity',
            activity: n.activity,
            points,
            speed: /play_ball/i.test(n.activity) ? 1.45 : 1.05,
          })
        } else if (n.behavior === 'patrol') {
          actor.setBehavior({
            kind: 'patrol',
            points,
            speed: /doggi|billu|hen|chicken/i.test(n.id) ? 1.4 : 1.1,
          })
        } else if (n.behavior === 'sit') {
          // People stand on the floor beside furniture; animals may keep sit.
          actor.setBehavior({
            kind: ANIMAL_NPC.test(n.id) ? 'sit' : 'idle',
          })
        } else if (n.behavior === 'talk_pair') {
          actor.setBehavior({ kind: 'talk_pair' })
        } else {
          actor.setBehavior({ kind: 'idle' })
        }
        actors.push(actor)
        byId.set(n.id.trim().toLowerCase(), actor)
      } catch (err) {
        console.warn('[livingWorld] npc failed', n.id, err)
      }
    }

    // Wire bench-talk partners to face each other
    for (const n of pick) {
      if (!n.talkWith) continue
      const a = byId.get(n.id.trim().toLowerCase())
      const b = byId.get(n.talkWith.trim().toLowerCase())
      if (a && b) {
        a.setTalkPartner(b.root.position.clone())
        b.setTalkPartner(a.root.position.clone())
        if (n.activity === 'bench_talk' || n.behavior === 'talk_pair') {
          a.setBehavior({
            kind: 'activity',
            activity: 'bench_talk',
            points: [
              {
                x: a.root.position.x,
                y: floorY,
                z: a.root.position.z,
              },
            ],
          })
        }
      }
    }

    applyStoryHide()
  }

  function update(dt: number, heroPos: THREE.Vector3, camPos: THREE.Vector3): void {
    const budget = { used: 0, max: MAX_ANIMATED }
    for (const a of actors) {
      a.update(dt, { heroPos, camPos, animateBudget: budget })
    }
  }

  function setStoryNpcCount(n: number, castIds?: string[]): void {
    const prev = storyNpcCount
    storyNpcCount = n
    if (n > 0) {
      if (castIds && castIds.length > 0) {
        storyCastKeys = new Set(castIds.map((id) => id.trim().toLowerCase()).filter(Boolean))
      } else {
        // No cast list: hide every ambient person so duplicates cannot appear.
        storyCastKeys = new Set()
      }
      applyStoryHide()
    } else if (prev > 0) {
      storyCastKeys = new Set()
      applyStoryHide()
      // Place was loaded mid-story with ambient skipped — bring them back now.
      if (actors.length === 0 && lastPlace) {
        void setPlace(lastPlace.id, lastPlace.floorY, lastPlace.spawn)
      }
    }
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
