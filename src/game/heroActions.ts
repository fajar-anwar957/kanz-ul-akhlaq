import * as THREE from 'three'
import { sound } from '../audio/sound'
import type { PlayerController } from '../engine/player'
import type { NpcActor } from './npcActor'
import { mapSpotName } from '../agent/normalizeRecipe'
import type { DialogueLine } from '../types/data'

export type HeroActionKind =
  | 'sit'
  | 'stand_up'
  | 'open'
  | 'wash_hands'
  | 'pick_up'
  | 'put_down'
  | 'give'
  | 'talk'
  | 'wave'
  | 'jump'

export interface HeroActionEvent {
  type: HeroActionKind
  objectId?: string
  spot?: string
  characterId?: string
  item?: string
}

export interface WorldIndexObject {
  id: string
  place: string
  spot?: string
  kind?: string
  type?: string
  position?: { x: number; y: number; z: number }
  actions: string[]
  facing?: number
}

interface HeroActionsDeps {
  getPlayer: () => PlayerController | null
  resolveSpot: (placeId: string, spotName: string) => { x: number; y: number; z: number } | null
  getNpc: (id: string) => NpcActor | undefined
  getBackgroundNpcs?: () => NpcActor[]
  /** Swing open nearest interactive door + drop its collider. */
  openNearestDoor?: (heroPos: THREE.Vector3) => boolean
  /** Free-play / ambient dialogue UI. */
  showDialogue?: (line: DialogueLine) => void
  hideDialogue?: () => void
  /** Frame hero + NPC for talk. */
  frameTalk?: (hero: THREE.Vector3, npc: THREE.Vector3) => void
  endTalkFrame?: () => void
  setGamePhase?: (phase: 'playing' | 'dialogue') => void
}

export interface ContextPrompt {
  label: string
  action: HeroActionKind | string
  keyHint: string
}

export interface HeroActions {
  loadIndex(): Promise<void>
  update(dt: number, placeId: string | null): void
  getPrompt(): ContextPrompt | null
  tryInteract(): boolean
  consumeActionButton(): boolean
  tryWave(): boolean
  tryJump(): boolean
  isSitting(): boolean
  getCarriedItem(): string | null
  setCarriedItem(item: string | null): void
  setInteractFilter(
    filter: { action?: HeroActionKind | string; characterId?: string; spot?: string } | null,
  ): void
  on(listener: (ev: HeroActionEvent) => void): () => void
  dispose(): void
}

const PROMPT_LABELS: Record<string, string> = {
  sit: 'Sit',
  stand_up: 'Stand up',
  open: 'Open',
  wash_hands: 'Wash hands',
  pick_up: 'Pick up',
  put_down: 'Put down',
  give: 'Give',
  talk: 'Talk',
}

const INTERACT_RADIUS = 1.55
const NPC_TALK_RADIUS = 1.85
const GIVE_RADIUS = 1.9
const SIT_ARRIVE = 0.45

function placeMatches(indexPlace: string, current: string): boolean {
  if (indexPlace === current) return true
  const base = current.replace(/_interior$/, '')
  if (indexPlace === base) return true
  if (indexPlace === `${base}_interior` && current === base) return true
  return false
}

export function createHeroActions(deps: HeroActionsDeps): HeroActions {
  let objects: WorldIndexObject[] = []
  let nearest: { obj: WorldIndexObject; pos: THREE.Vector3; action: string } | null = null
  let currentPlaceId: string | null = null
  let sitting: {
    objectId: string
    standPos: THREE.Vector3
    yaw: number
  } | null = null
  let pendingSit: {
    obj: WorldIndexObject
    pos: THREE.Vector3
  } | null = null
  let carriedItem: string | null = null
  let carriedMesh: THREE.Object3D | null = null
  let actionBtnClick = false
  let filter: {
    action?: HeroActionKind | string
    characterId?: string
    spot?: string
  } | null = null
  const listeners = new Set<(ev: HeroActionEvent) => void>()
  let talkingUntil = 0

  function emit(ev: HeroActionEvent): void {
    for (const fn of listeners) fn(ev)
  }

  function ensureActionButton(): HTMLButtonElement {
    let btn = document.querySelector('#btn-action-prompt') as HTMLButtonElement | null
    if (btn) return btn
    btn = document.createElement('button')
    btn.id = 'btn-action-prompt'
    btn.className = 'btn action-prompt hidden'
    btn.type = 'button'
    btn.addEventListener('click', () => {
      actionBtnClick = true
      sound.play('click')
    })
    document.querySelector('#ui-root')?.appendChild(btn)
    return btn
  }

  function updatePromptUi(prompt: ContextPrompt | null): void {
    const btn = ensureActionButton()
    if (!prompt) {
      btn.classList.add('hidden')
      return
    }
    btn.textContent = `${prompt.label} (E)`
    btn.classList.remove('hidden')
  }

  function resolveObjectPos(obj: WorldIndexObject, placeId: string): THREE.Vector3 | null {
    if (obj.position && Number.isFinite(obj.position.x) && Number.isFinite(obj.position.z)) {
      return new THREE.Vector3(obj.position.x, obj.position.y ?? 0, obj.position.z)
    }
    const spotName = obj.spot || obj.kind || obj.type
    if (!spotName) return null
    const spot = deps.resolveSpot(placeId, mapSpotName(spotName))
    if (!spot) return null
    return new THREE.Vector3(spot.x, spot.y, spot.z)
  }

  function pickContextAction(obj: WorldIndexObject): string | null {
    if (sitting && sitting.objectId === obj.id) return 'stand_up'
    if (sitting) return null
    const acts = obj.actions
    if (acts.includes('sit')) return 'sit'
    if (acts.includes('wash_hands')) return 'wash_hands'
    if (acts.includes('open')) return 'open'
    if (acts.includes('pick_up') && !carriedItem) return 'pick_up'
    if (
      carriedItem &&
      (acts.includes('put_down') ||
        acts.includes('put_item') ||
        acts.includes('place') ||
        acts.includes('give') ||
        filter?.action === 'put_down')
    ) {
      return filter?.action === 'put_down' || acts.includes('put_down') || acts.includes('put_item')
        ? 'put_down'
        : 'give'
    }
    if (acts.includes('give') && carriedItem) return 'give'
    return acts[0] ?? null
  }

  function findNearestObject(placeId: string, hero: THREE.Vector3): typeof nearest {
    let best: typeof nearest = null
    let bestD = INTERACT_RADIUS
    for (const obj of objects) {
      if (!placeMatches(obj.place, placeId)) continue
      const pos = resolveObjectPos(obj, placeId)
      if (!pos) continue
      const action = pickContextAction(obj)
      if (!action) continue
      const d = hero.distanceTo(pos)
      if (d < bestD) {
        bestD = d
        best = { obj, pos, action }
      }
    }
    return best
  }

  function findNpcForTalk(hero: THREE.Vector3): { id: string; actor: NpcActor } | null {
    if (filter?.characterId) {
      const a = deps.getNpc(filter.characterId)
      if (a && hero.distanceTo(a.root.position) < NPC_TALK_RADIUS) {
        return { id: filter.characterId, actor: a }
      }
      // Also search background by id
      for (const bg of deps.getBackgroundNpcs?.() ?? []) {
        if (bg.id.toLowerCase() === filter.characterId.toLowerCase() &&
            hero.distanceTo(bg.root.position) < NPC_TALK_RADIUS) {
          return { id: bg.id, actor: bg }
        }
      }
      return null
    }
    let best: { id: string; actor: NpcActor; d: number } | null = null
    const all: NpcActor[] = [...(deps.getBackgroundNpcs?.() ?? [])]
    // Recipe NPCs via getNpc aren't listed in background — try common ids later via proximity on background only
    for (const a of all) {
      const d = hero.distanceTo(a.root.position)
      if (d < NPC_TALK_RADIUS && (!best || d < best.d)) best = { id: a.id, actor: a, d }
    }
    return best ? { id: best.id, actor: best.actor } : null
  }

  function promptFromContext(placeId: string | null): ContextPrompt | null {
    const player = deps.getPlayer()
    if (!player || !placeId) return null

    if (sitting) {
      if (filter?.action && filter.action !== 'stand_up') return null
      return { label: 'Stand up', action: 'stand_up', keyHint: 'E' }
    }

    const hero = player.getPosition()

    if (filter?.characterId) {
      const npc = deps.getNpc(filter.characterId) ??
        deps.getBackgroundNpcs?.().find(
          (a) => a.id.toLowerCase() === filter!.characterId!.toLowerCase(),
        )
      if (npc && hero.distanceTo(npc.root.position) < NPC_TALK_RADIUS) {
        if (filter.action === 'give' && carriedItem) {
          return { label: 'Give', action: 'give', keyHint: 'E' }
        }
        if (filter.action === 'talk' || filter.action === 'give' || !filter.action) {
          if (filter.action === 'give' && !carriedItem) return null
          return {
            label: filter.action === 'give' ? 'Give' : 'Talk',
            action: filter.action === 'give' ? 'give' : 'talk',
            keyHint: 'E',
          }
        }
      }
    }

    const npcHit = findNpcForTalk(hero)
    if (npcHit && !filter?.spot && filter?.action !== 'sit' && filter?.action !== 'wave') {
      if (carriedItem && hero.distanceTo(npcHit.actor.root.position) < GIVE_RADIUS) {
        return { label: 'Give', action: 'give', keyHint: 'E' }
      }
      if (!filter?.action || filter.action === 'talk') {
        return { label: 'Talk', action: 'talk', keyHint: 'E' }
      }
    }

    // Carrying + put_down filter: allow placing on the filtered spot even if
    // the object only lists sit/look actions.
    if (carriedItem && filter?.action === 'put_down' && filter.spot) {
      const spot = deps.resolveSpot(placeId, mapSpotName(filter.spot))
      if (spot) {
        const pos = new THREE.Vector3(spot.x, spot.y, spot.z)
        if (hero.distanceTo(pos) < INTERACT_RADIUS + 0.4) {
          return { label: 'Put down', action: 'put_down', keyHint: 'E' }
        }
      }
    }

    nearest = findNearestObject(placeId, hero)
    if (!nearest) return null

    const { obj, action } = nearest
    if (filter?.action && filter.action !== action) {
      if (filter.action === 'put_down' && carriedItem && action === 'put_down') {
        /* ok */
      } else if (!filter.spot) return null
    }
    if (
      filter?.spot &&
      mapSpotName(filter.spot) !== mapSpotName(obj.spot || obj.kind || obj.type || '')
    ) {
      return null
    }

    return {
      label: PROMPT_LABELS[action] ?? action,
      action,
      keyHint: 'E',
    }
  }

  function attachCarryVisual(item: string): void {
    detachCarryVisual()
    const player = deps.getPlayer()
    if (!player) return
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.18, 0.18),
      new THREE.MeshStandardMaterial({ color: item === 'gift' ? '#F4A261' : '#90CAF9', roughness: 0.5 }),
    )
    mesh.name = 'carried-item'
    mesh.position.set(0.28, 0.95, 0.22)
    player.character.root.add(mesh)
    carriedMesh = mesh
  }

  function detachCarryVisual(): void {
    if (!carriedMesh) return
    carriedMesh.parent?.remove(carriedMesh)
    if (carriedMesh instanceof THREE.Mesh) {
      carriedMesh.geometry.dispose()
      const m = carriedMesh.material
      if (Array.isArray(m)) m.forEach((x) => x.dispose())
      else m.dispose()
    }
    carriedMesh = null
  }

  function finishSit(obj: WorldIndexObject, pos: THREE.Vector3): void {
    const player = deps.getPlayer()
    if (!player) return
    const yaw = obj.facing ?? player.character.root.rotation.y
    player.clearNavigateTarget()
    player.setPosition(pos.x, pos.y, pos.z)
    player.character.root.rotation.y = yaw
    player.setMovementLocked(true)
    player.character.playAction('sit')
    sitting = {
      objectId: obj.id,
      standPos: new THREE.Vector3(
        pos.x + 0.4 * Math.sin(yaw),
        pos.y,
        pos.z + 0.4 * Math.cos(yaw),
      ),
      yaw,
    }
    pendingSit = null
    sound.playSit(0.4)
    emit({ type: 'sit', objectId: obj.id, spot: obj.spot })
  }

  function beginSit(obj: WorldIndexObject, pos: THREE.Vector3): void {
    const player = deps.getPlayer()
    if (!player) return
    const hero = player.getPosition()
    if (hero.distanceTo(pos) <= SIT_ARRIVE) {
      finishSit(obj, pos)
      return
    }
    pendingSit = { obj, pos }
    player.setNavigateTarget(pos.x, pos.y, pos.z)
  }

  function standUp(): void {
    const player = deps.getPlayer()
    if (!player || !sitting) return
    const spot = sitting.standPos
    const id = sitting.objectId
    player.setMovementLocked(false)
    player.character.playAction('idle')
    player.setPosition(spot.x, spot.y, spot.z)
    player.character.root.rotation.y = sitting.yaw
    sitting = null
    sound.play('chime', 0.3)
    emit({ type: 'stand_up', objectId: id })
  }

  function doTalk(id: string, actor: NpcActor): void {
    const player = deps.getPlayer()
    if (!player) return
    const hero = player.getPosition()
    const npcPos = actor.root.position

    // Face each other
    const dx = npcPos.x - hero.x
    const dz = npcPos.z - hero.z
    if (Math.hypot(dx, dz) > 0.05) {
      player.character.root.rotation.y = Math.atan2(dx, dz)
    }
    actor.setBehavior({ kind: 'idle' })
    actor.play('talk')
    player.character.playAction('talk')

    deps.frameTalk?.(hero, npcPos.clone())
    const line: DialogueLine = {
      speaker: id,
      portrait: id,
      text: `Assalamu alaikum! Nice to see you, friend.`,
      narrator: false,
    }
    deps.setGamePhase?.('dialogue')
    deps.showDialogue?.(line)
    talkingUntil = performance.now() + 2800
    window.setTimeout(() => {
      deps.hideDialogue?.()
      deps.endTalkFrame?.()
      deps.setGamePhase?.('playing')
      player.character.playAction('idle')
      talkingUntil = 0
    }, 2800)

    sound.play('chime', 0.35)
    emit({ type: 'talk', characterId: id })
  }

  function doGive(id: string, actor: NpcActor): boolean {
    if (!carriedItem) return false
    const item = carriedItem
    carriedItem = null
    detachCarryVisual()
    actor.play('talk')
    sound.play('pop', 0.45)
    emit({ type: 'give', characterId: id, item })
    return true
  }

  return {
    async loadIndex(): Promise<void> {
      try {
        const res = await fetch('/worlds/world_index.json')
        if (!res.ok) throw new Error(String(res.status))
        const data = (await res.json()) as { objects?: WorldIndexObject[] }
        objects = data.objects ?? []
      } catch (err) {
        console.warn('[heroActions] world_index load failed', err)
        objects = []
      }
    },

    update(_dt: number, placeId: string | null): void {
      currentPlaceId = placeId
      const player = deps.getPlayer()

      // Finish walk-to-sit when arrived
      if (pendingSit && player && !sitting) {
        const hero = player.getPosition()
        if (hero.distanceTo(pendingSit.pos) <= SIT_ARRIVE) {
          finishSit(pendingSit.obj, pendingSit.pos)
        }
      }

      // Auto-dismiss talk frame if still open
      if (talkingUntil && performance.now() > talkingUntil) {
        talkingUntil = 0
      }

      const prompt = promptFromContext(placeId)
      updatePromptUi(prompt)
    },

    getPrompt(): ContextPrompt | null {
      return promptFromContext(currentPlaceId)
    },

    consumeActionButton(): boolean {
      if (actionBtnClick) {
        actionBtnClick = false
        return true
      }
      return false
    },

    tryInteract(): boolean {
      const player = deps.getPlayer()
      if (!player || !currentPlaceId) return false

      if (sitting) {
        standUp()
        return true
      }

      const hero = player.getPosition()

      // Filtered talk / give first
      if (filter?.characterId) {
        const npc =
          deps.getNpc(filter.characterId) ??
          deps.getBackgroundNpcs?.().find(
            (a) => a.id.toLowerCase() === filter!.characterId!.toLowerCase(),
          )
        if (npc && hero.distanceTo(npc.root.position) < NPC_TALK_RADIUS) {
          if (filter.action === 'give') return doGive(filter.characterId, npc)
          if (filter.action === 'talk' || !filter.action) {
            doTalk(filter.characterId, npc)
            return true
          }
        }
      }

      // Ambient talk / give when no closer object action
      if (!filter?.characterId) {
        const bg = findNpcForTalk(hero)
        const objNear = findNearestObject(currentPlaceId, hero)
        if (bg && (!objNear || hero.distanceTo(bg.actor.root.position) <= hero.distanceTo(objNear.pos))) {
          if (carriedItem && hero.distanceTo(bg.actor.root.position) < GIVE_RADIUS && !filter?.action) {
            return doGive(bg.id, bg.actor)
          }
          if (!filter?.action || filter.action === 'talk') {
            if (!objNear || filter?.action === 'talk') {
              doTalk(bg.id, bg.actor)
              return true
            }
          }
        }
      }

      // Put down at filtered spot while carrying
      if (filter?.action === 'put_down' && filter.spot && carriedItem) {
        const spot =
          deps.resolveSpot(currentPlaceId, mapSpotName(filter.spot)) ||
          deps.resolveSpot(currentPlaceId.replace(/_interior$/, ''), mapSpotName(filter.spot))
        if (spot) {
          const pos = new THREE.Vector3(spot.x, spot.y, spot.z)
          if (hero.distanceTo(pos) < INTERACT_RADIUS + 0.5) {
            const item = carriedItem
            carriedItem = null
            detachCarryVisual()
            sound.play('pop', 0.45)
            emit({ type: 'put_down', spot: filter.spot, item })
            return true
          }
        }
      }

      // Filtered sit at a named spot even if world_index entry is missing
      if (filter?.action === 'sit' && filter.spot) {
        const placeForSit = currentPlaceId
        const spot =
          deps.resolveSpot(placeForSit, mapSpotName(filter.spot)) ||
          deps.resolveSpot(placeForSit.replace(/_interior$/, ''), mapSpotName(filter.spot)) ||
          deps.resolveSpot(`${placeForSit.replace(/_interior$/, '')}_interior`, mapSpotName(filter.spot))
        if (spot) {
          beginSit(
            {
              id: `sit:${filter.spot}`,
              place: placeForSit,
              spot: filter.spot,
              actions: ['sit'],
            },
            new THREE.Vector3(spot.x, spot.y, spot.z),
          )
          return true
        }
      }

      nearest = findNearestObject(currentPlaceId, hero)
      if (!nearest) {
        // Open can still work via interactive doors without world_index entry
        if (!filter?.action || filter.action === 'open') {
          if (deps.openNearestDoor?.(hero)) {
            sound.playDoor(0.45)
            emit({ type: 'open' })
            return true
          }
        }
        return false
      }

      const { obj, pos, action } = nearest
      if (filter?.action && filter.action !== action && filter.spot) return false
      if (
        filter?.spot &&
        mapSpotName(filter.spot) !== mapSpotName(obj.spot || obj.kind || obj.type || '')
      ) {
        return false
      }

      switch (action) {
        case 'sit':
          beginSit(obj, pos)
          return true
        case 'stand_up':
          standUp()
          return true
        case 'open': {
          const opened = deps.openNearestDoor?.(hero) ?? false
          sound.playDoor(0.45)
          emit({ type: 'open', objectId: obj.id, spot: obj.spot })
          // Even without a link door mesh, emit so recipes complete
          void opened
          return true
        }
        case 'wash_hands':
          player.character.playAction('talk')
          sound.play('chime', 0.4)
          window.setTimeout(() => player.character.playAction('idle'), 1600)
          emit({ type: 'wash_hands', objectId: obj.id, spot: obj.spot })
          return true
        case 'pick_up': {
          const item =
            obj.kind === 'shelf' || obj.type === 'gift'
              ? 'gift'
              : obj.type === 'water' || String(obj.id).includes('water')
                ? 'water_bucket'
                : 'item'
          carriedItem = item
          attachCarryVisual(item)
          sound.playPickup(0.5)
          emit({ type: 'pick_up', objectId: obj.id, spot: obj.spot, item })
          return true
        }
        case 'put_down':
          if (carriedItem) {
            const item = carriedItem
            carriedItem = null
            detachCarryVisual()
            sound.play('pop', 0.45)
            emit({ type: 'put_down', objectId: obj.id, spot: obj.spot, item })
            return true
          }
          return false
        case 'give':
          if (carriedItem) {
            const item = carriedItem
            carriedItem = null
            detachCarryVisual()
            emit({ type: 'give', objectId: obj.id, spot: obj.spot, item })
            return true
          }
          return false
        default:
          return false
      }
    },

    tryWave(): boolean {
      const player = deps.getPlayer()
      if (!player || sitting) return false
      player.character.playAction('wave', { once: true })
      sound.play('chime', 0.35)
      emit({ type: 'wave' })
      return true
    },

    tryJump(): boolean {
      const player = deps.getPlayer()
      if (!player || sitting) return false
      const ok = player.tryJump()
      if (ok) emit({ type: 'jump' })
      return ok
    },

    isSitting(): boolean {
      return sitting !== null
    },

    getCarriedItem(): string | null {
      return carriedItem
    },

    setCarriedItem(item: string | null): void {
      carriedItem = item
      if (item) attachCarryVisual(item)
      else detachCarryVisual()
    },

    setInteractFilter(f): void {
      filter = f
    },

    on(listener): () => void {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    dispose(): void {
      detachCarryVisual()
      document.querySelector('#btn-action-prompt')?.remove()
      listeners.clear()
    },
  }
}
