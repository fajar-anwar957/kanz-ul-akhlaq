import * as THREE from 'three'
import { sound } from '../audio/sound'
import type { PlayerController } from '../engine/player'
import type { NpcActor } from './npcActor'
import { mapSpotName } from '../agent/normalizeRecipe'
import type { DialogueLine } from '../types/data'
import {
  createBallMesh,
  createCrateMesh,
  createHighlightRing,
  disposeObject3D,
  kickBall,
  leanCharacter,
  pushProp,
  stepBall,
  stepPushable,
  type PropBall,
  type PushableProp,
} from './heroProps'

export type HeroActionKind =
  | 'sit'
  | 'stand_up'
  | 'open'
  | 'wash_hands'
  | 'pick_up'
  | 'put_down'
  | 'place'
  | 'put_in'
  | 'give'
  | 'talk'
  | 'wave'
  | 'jump'
  | 'walk'
  | 'run'
  | 'search'
  | 'inspect'
  | 'push'
  | 'play_ball'
  | 'help_up'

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
  label?: string
  item?: string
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
  /** Hide Talk/Search/Pick up while tutorial, map, or any popup is open. */
  promptsBlocked?: () => boolean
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
  registerObject(obj: WorldIndexObject): void
  unregisterObject(id: string): void
  clearDynamicObjects(prefix?: string): void
  /** Spawn ball/crate only when a feature or story step asks for them. */
  ensurePlaceProps(placeId: string, kinds?: Array<'ball' | 'crate'>): void
  setPlaceId(placeId: string | null): void
  getPlaceId(): string | null
  getBallPosition(): THREE.Vector3 | null
  kickBallToward(target: THREE.Vector3): boolean
  spawnHelpTarget(npcId: string): void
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
  place: 'Place',
  put_in: 'Put in',
  give: 'Give',
  talk: 'Talk',
  search: 'Search',
  inspect: 'Inspect',
  push: 'Push',
  play_ball: 'Kick ball',
  help_up: 'Help up',
}

const INTERACT_RADIUS = 1.65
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

function sceneOf(player: PlayerController): THREE.Object3D | null {
  return player.character.root.parent
}

export function createHeroActions(deps: HeroActionsDeps): HeroActions {
  let objects: WorldIndexObject[] = []
  const dynamicObjects: WorldIndexObject[] = []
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
  let leanUntil = 0
  let footstepAcc = 0
  let lastMoveMode: 'idle' | 'walk' | 'run' = 'idle'
  let _propsPlace: string | null = null
  let ball: PropBall | null = null
  let crate: PushableProp | null = null
  let highlightMesh: THREE.Mesh | null = null
  let inspectPopup: HTMLDivElement | null = null
  let helpTargetId: string | null = null
  let toastEl: HTMLDivElement | null = null

  function emit(ev: HeroActionEvent): void {
    for (const fn of listeners) fn(ev)
  }

  function toast(msg: string, ms = 1400): void {
    if (!toastEl) {
      toastEl = document.createElement('div')
      toastEl.id = 'hero-action-toast'
      toastEl.style.cssText =
        'position:fixed;left:50%;bottom:168px;transform:translateX(-50%);z-index:56;' +
        'padding:8px 14px;border-radius:10px;background:rgba(18,26,22,.9);color:#f7f1e3;' +
        'font:600 14px/1.3 Georgia,serif;pointer-events:none;opacity:0;transition:opacity .15s'
      document.body.appendChild(toastEl)
    }
    toastEl.textContent = msg
    toastEl.style.opacity = '1'
    window.setTimeout(() => {
      if (toastEl) toastEl.style.opacity = '0'
    }, ms)
  }

  function feedbackAt(pos: THREE.Vector3, color = 0xffd54f): void {
    const player = deps.getPlayer()
    const sc = player ? sceneOf(player) : null
    if (!sc) return
    const n = 14
    const positions = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 0.3
      positions[i * 3 + 1] = Math.random() * 0.4
      positions[i * 3 + 2] = (Math.random() - 0.5) * 0.3
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const mat = new THREE.PointsMaterial({
      color,
      size: 0.1,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    })
    const pts = new THREE.Points(geo, mat)
    pts.position.copy(pos)
    pts.position.y += 0.3
    sc.add(pts)
    const t0 = performance.now()
    const tick = () => {
      const age = (performance.now() - t0) / 700
      pts.position.y += 0.01
      mat.opacity = Math.max(0, 1 - age)
      if (age >= 1) {
        sc.remove(pts)
        geo.dispose()
        mat.dispose()
        return
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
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
    if (!prompt || deps.promptsBlocked?.()) {
      btn.classList.add('hidden')
      return
    }
    btn.textContent = `${prompt.label} (E)`
    btn.classList.remove('hidden')
  }

  function allObjects(): WorldIndexObject[] {
    return objects.concat(dynamicObjects)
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

  function enrichActions(obj: WorldIndexObject): string[] {
    const acts = [...obj.actions]
    const t = (obj.type || obj.kind || '').toLowerCase()
    if (['bench', 'chair', 'sofa', 'bed', 'prayer_mat', 'desk'].includes(t)) {
      if (!acts.includes('sit')) acts.push('sit')
      if (!acts.includes('stand_up')) acts.push('stand_up')
    }
    if (['shelf', 'table', 'counter', 'desk'].includes(t)) {
      if (!acts.includes('put_down')) acts.push('put_down')
      if (!acts.includes('place')) acts.push('place')
      if (!acts.includes('put_in')) acts.push('put_in')
      if (!acts.includes('pick_up') && !acts.includes('take_item')) acts.push('pick_up')
    }
    if (acts.includes('look') || acts.includes('search') || t === 'tree' || t === 'basket') {
      if (!acts.includes('inspect')) acts.push('inspect')
      if (!acts.includes('search')) acts.push('search')
    }
    if (t === 'crate' || t === 'box' || acts.includes('push')) {
      if (!acts.includes('push')) acts.push('push')
    }
    if (t === 'ball' || acts.includes('play_ball')) {
      if (!acts.includes('play_ball')) acts.push('play_ball')
    }
    if (acts.includes('take_item') && !acts.includes('pick_up')) acts.push('pick_up')
    if (acts.includes('put_item') && !acts.includes('put_down')) acts.push('put_down')
    return acts
  }

  function pickContextAction(obj: WorldIndexObject): string | null {
    if (sitting && sitting.objectId === obj.id) return 'stand_up'
    if (sitting) return null
    const acts = enrichActions(obj)
    if (filter?.action && acts.includes(String(filter.action))) return String(filter.action)
    if (acts.includes('help_up') && helpTargetId) return 'help_up'
    if (acts.includes('play_ball')) return 'play_ball'
    if (acts.includes('push') && !carriedItem) return 'push'
    if (acts.includes('sit')) return 'sit'
    if (acts.includes('wash_hands')) return 'wash_hands'
    if (acts.includes('open')) return 'open'
    if ((acts.includes('pick_up') || acts.includes('take_item')) && !carriedItem) return 'pick_up'
    if (carriedItem) {
      if (acts.includes('put_in')) return 'put_in'
      if (acts.includes('place') || acts.includes('put_down') || acts.includes('put_item')) {
        return acts.includes('place') ? 'place' : 'put_down'
      }
      if (acts.includes('give')) return 'give'
    }
    if (acts.includes('search')) return 'search'
    if (acts.includes('inspect')) return 'inspect'
    if (acts.includes('give') && carriedItem) return 'give'
    return acts[0] ?? null
  }

  function findNearestObject(placeId: string, hero: THREE.Vector3): typeof nearest {
    let best: typeof nearest = null
    let bestD = INTERACT_RADIUS
    for (const obj of allObjects()) {
      if (!placeMatches(obj.place, placeId)) continue
      const pos = resolveObjectPos(obj, placeId)
      if (!pos) continue
      // Live prop positions
      if (obj.type === 'ball' && ball) pos.copy(ball.mesh.position)
      if (obj.type === 'crate' && crate) pos.copy(crate.mesh.position)
      const action = pickContextAction(obj)
      if (!action) continue
      const d = hero.distanceTo(pos)
      const radius = action === 'play_ball' ? INTERACT_RADIUS + 0.4 : INTERACT_RADIUS
      if (d < Math.min(bestD, radius + 0.01) || (d < radius && (!best || d < bestD))) {
        if (d < radius) {
          bestD = d
          best = { obj, pos: pos.clone(), action }
        }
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
      for (const bg of deps.getBackgroundNpcs?.() ?? []) {
        if (
          bg.id.toLowerCase() === filter.characterId.toLowerCase() &&
          hero.distanceTo(bg.root.position) < NPC_TALK_RADIUS
        ) {
          return { id: bg.id, actor: bg }
        }
      }
      return null
    }
    let best: { id: string; actor: NpcActor; d: number } | null = null
    const all: NpcActor[] = [...(deps.getBackgroundNpcs?.() ?? [])]
    for (const a of all) {
      const d = hero.distanceTo(a.root.position)
      if (d < NPC_TALK_RADIUS && (!best || d < best.d)) best = { id: a.id, actor: a, d }
    }
    return best ? { id: best.id, actor: best.actor } : null
  }

  function findHelpNpc(hero: THREE.Vector3): { id: string; actor: NpcActor } | null {
    const wanted = helpTargetId || filter?.characterId
    const all = deps.getBackgroundNpcs?.() ?? []
    if (wanted) {
      const hit =
        deps.getNpc(wanted) ??
        all.find((a) => a.id.toLowerCase() === wanted.toLowerCase())
      if (hit && hero.distanceTo(hit.root.position) < NPC_TALK_RADIUS + 0.4) {
        return { id: hit.id, actor: hit }
      }
    }
    for (const a of all) {
      if (a.root.scale.y < 0.92 && hero.distanceTo(a.root.position) < NPC_TALK_RADIUS + 0.3) {
        return { id: a.id, actor: a }
      }
    }
    return null
  }

  function promptFromContext(placeId: string | null): ContextPrompt | null {
    const player = deps.getPlayer()
    if (!player || !placeId) return null

    if (sitting) {
      if (filter?.action && filter.action !== 'stand_up') return null
      return { label: 'Stand up', action: 'stand_up', keyHint: 'E' }
    }

    const hero = player.getPosition()

    if (filter?.action === 'help_up' || helpTargetId) {
      const help = findHelpNpc(hero)
      if (help) return { label: 'Help up', action: 'help_up', keyHint: 'E' }
    }

    if (filter?.characterId) {
      const npc =
        deps.getNpc(filter.characterId) ??
        deps.getBackgroundNpcs?.().find(
          (a) => a.id.toLowerCase() === filter!.characterId!.toLowerCase(),
        )
      if (npc && hero.distanceTo(npc.root.position) < NPC_TALK_RADIUS) {
        if (filter.action === 'give' && carriedItem) {
          return { label: 'Give', action: 'give', keyHint: 'E' }
        }
        if (filter.action === 'help_up') {
          return { label: 'Help up', action: 'help_up', keyHint: 'E' }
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

    const { action } = nearest
    if (filter?.action && filter.action !== action) {
      if (
        filter.action === 'put_down' &&
        carriedItem &&
        (action === 'put_down' || action === 'place' || action === 'put_in')
      ) {
        /* ok */
      } else if (!filter.spot) return null
    }
    if (
      filter?.spot &&
      mapSpotName(filter.spot) !==
        mapSpotName(nearest.obj.spot || nearest.obj.kind || nearest.obj.type || '')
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
    if (/pencil/i.test(item)) return
    const color = item.includes('water')
      ? '#4FC3F7'
      : item.includes('egg')
        ? '#FFF8E1'
        : item.includes('tea')
          ? '#8D6E63'
          : item.includes('glass')
            ? '#90CAF9'
            : item === 'gift'
              ? '#F4A261'
              : '#A5D6A7'
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.16, 0.16),
      new THREE.MeshStandardMaterial({ color, roughness: 0.5 }),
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
    toast('Sitting')
    feedbackAt(pos)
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
    toast('Standing')
    emit({ type: 'stand_up', objectId: id })
  }

  function doTalk(id: string, actor: NpcActor): void {
    const player = deps.getPlayer()
    if (!player) return
    const hero = player.getPosition()
    const npcPos = actor.root.position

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
    toast(`Talking with ${id}`)
    emit({ type: 'talk', characterId: id })
  }

  function doGive(id: string, actor: NpcActor): boolean {
    if (!carriedItem) return false
    const item = carriedItem
    carriedItem = null
    detachCarryVisual()
    actor.play('talk')
    actor.play('wave')
    sound.play('pop', 0.45)
    sound.play('star', 0.35)
    toast(`${id} takes the ${item}!`)
    feedbackAt(actor.root.position.clone())
    emit({ type: 'give', characterId: id, item })
    return true
  }

  function doHelpUp(id: string, actor: NpcActor): boolean {
    const player = deps.getPlayer()
    if (!player) return false
    player.character.playAction('talk')
    actor.root.scale.y = 1
    actor.stand()
    actor.play('wave')
    sound.play('chime', 0.45)
    sound.play('reward', 0.3)
    toast(`Helped ${id} up`)
    feedbackAt(actor.root.position.clone(), 0xa5d6a7)
    helpTargetId = null
    window.setTimeout(() => player.character.playAction('idle'), 900)
    emit({ type: 'help_up', characterId: id })
    return true
  }

  function doSearch(obj: WorldIndexObject, pos: THREE.Vector3): void {
    const player = deps.getPlayer()
    if (!player) return
    player.character.playAction('talk')
    leanUntil = performance.now() + 900
    leanCharacter(player.character.root, 0.22)
    sound.playTone(260, 0.12, 0.15, 'triangle', 180)
    sound.play('pop', 0.25)
    toast(`Searching ${obj.label || obj.spot || obj.id}…`)
    feedbackAt(pos, 0xffcc80)
    window.setTimeout(() => {
      leanCharacter(player.character.root, 0)
      player.character.playAction('idle')
      toast('Found something!')
      sound.play('chime', 0.35)
    }, 850)
    emit({ type: 'search', objectId: obj.id, spot: obj.spot })
  }

  function showInspectPopup(title: string, body: string): void {
    if (!inspectPopup) {
      inspectPopup = document.createElement('div')
      inspectPopup.id = 'hero-inspect-popup'
      inspectPopup.style.cssText =
        'position:fixed;left:50%;top:18%;transform:translateX(-50%);z-index:58;' +
        'min-width:220px;max-width:340px;padding:14px 16px;border-radius:14px;' +
        'background:rgba(255,250,240,.95);color:#2c2418;font:15px/1.4 Georgia,serif;' +
        'box-shadow:0 12px 32px rgba(0,0,0,.25)'
      document.body.appendChild(inspectPopup)
    }
    inspectPopup.innerHTML = `<strong style="display:block;margin-bottom:6px">${title}</strong><span>${body}</span>`
    inspectPopup.style.display = 'block'
    window.setTimeout(() => {
      if (inspectPopup) inspectPopup.style.display = 'none'
    }, 2800)
  }

  function doInspect(obj: WorldIndexObject, pos: THREE.Vector3): void {
    const player = deps.getPlayer()
    if (!player) return
    const sc = sceneOf(player)
    player.character.playAction('talk')
    leanUntil = performance.now() + 1100
    leanCharacter(player.character.root, 0.28)
    if (highlightMesh && sc) {
      sc.remove(highlightMesh)
      disposeObject3D(highlightMesh)
      highlightMesh = null
    }
    if (sc) {
      highlightMesh = createHighlightRing(0xfff59d)
      highlightMesh.position.set(pos.x, pos.y + 0.04, pos.z)
      sc.add(highlightMesh)
    }
    const title = obj.label || obj.spot || obj.type || 'Object'
    showInspectPopup(title, `You look closely. It seems important.`)
    sound.play('chime', 0.4)
    toast(`Inspecting ${title}`)
    feedbackAt(pos, 0xfff176)
    window.setTimeout(() => {
      leanCharacter(player.character.root, 0)
      player.character.playAction('idle')
      if (highlightMesh && sc) {
        sc.remove(highlightMesh)
        disposeObject3D(highlightMesh)
        highlightMesh = null
      }
    }, 1200)
    emit({ type: 'inspect', objectId: obj.id, spot: obj.spot })
  }

  function doPush(obj: WorldIndexObject, pos: THREE.Vector3): void {
    const player = deps.getPlayer()
    if (!player) return
    player.character.playAction('talk')
    if (crate && (obj.type === 'crate' || obj.id.includes('crate'))) {
      pushProp(crate, player.getPosition())
    } else if (obj.position) {
      obj.position.x += Math.sin(player.character.root.rotation.y) * 0.35
      obj.position.z += Math.cos(player.character.root.rotation.y) * 0.35
      sound.play('pop', 0.3)
    }
    toast('Pushed!')
    feedbackAt(pos, 0xb0bec5)
    window.setTimeout(() => player.character.playAction('idle'), 500)
    emit({ type: 'push', objectId: obj.id, spot: obj.spot })
  }

  function doPlayBall(obj: WorldIndexObject): void {
    const player = deps.getPlayer()
    if (!player || !ball) return
    player.character.playAction('jump', { once: true })
    kickBall(ball, player.getPosition(), 4.5)
    toast('Kick!')
    feedbackAt(ball.mesh.position.clone(), 0xef5350)
    emit({ type: 'play_ball', objectId: obj.id, spot: obj.spot })
  }

  function clearPlaceProps(): void {
    const player = deps.getPlayer()
    const sc = player ? sceneOf(player) : null
    if (ball && sc) {
      sc.remove(ball.mesh)
      disposeObject3D(ball.mesh)
    }
    if (crate && sc) {
      sc.remove(crate.mesh)
      disposeObject3D(crate.mesh)
    }
    ball = null
    crate = null
  }

  const api: HeroActions = {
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

    update(dt: number, placeId: string | null): void {
      currentPlaceId = placeId
      const player = deps.getPlayer()

      // Clear leftover ball/crate when leaving a place — never auto-respawn fillers
      if (placeId && placeId !== _propsPlace) {
        clearPlaceProps()
        _propsPlace = placeId
      }

      if (pendingSit && player && !sitting) {
        const hero = player.getPosition()
        if (hero.distanceTo(pendingSit.pos) <= SIT_ARRIVE) {
          finishSit(pendingSit.obj, pendingSit.pos)
        }
      }

      if (talkingUntil && performance.now() > talkingUntil) talkingUntil = 0

      if (leanUntil && performance.now() > leanUntil && player) {
        leanCharacter(player.character.root, 0)
        leanUntil = 0
      }

      if (ball) stepBall(ball, dt)
      if (crate) stepPushable(crate, dt)

      // Walk / run feedback (locomotion already animated by character)
      if (player && !sitting) {
        const dbg = player.getMoveDebug?.()
        const speed = dbg?.speed ?? 0
        const running = !!(dbg as { wantRun?: boolean } | undefined)?.wantRun || speed > 2.6
        const mode: 'idle' | 'walk' | 'run' =
          speed < 0.12 ? 'idle' : running ? 'run' : 'walk'
        if (mode !== 'idle') {
          footstepAcc += dt
          const interval = mode === 'run' ? 0.28 : 0.42
          if (footstepAcc >= interval) {
            footstepAcc = 0
            sound.playTone(mode === 'run' ? 160 : 120, 0.04, 0.06, 'triangle', 80)
          }
        }
        if (mode !== lastMoveMode) {
          if (mode === 'walk') emit({ type: 'walk' })
          if (mode === 'run') emit({ type: 'run' })
          lastMoveMode = mode
        }
      }

      const prompt = promptFromContext(placeId)
      updatePromptUi(prompt)

      // Feature host tick
      const host = (window as unknown as { __features?: { _tick?: (dt: number) => void } })
        .__features
      host?._tick?.(dt)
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
      if (!currentPlaceId) {
        const area = (
          window as unknown as { __test?: { areaId?: () => string | null } }
        ).__test?.areaId?.()
        if (area) currentPlaceId = area
      }
      if (!player || !currentPlaceId) return false

      if (sitting) {
        standUp()
        return true
      }

      const hero = player.getPosition()

      if (filter?.action === 'help_up' || helpTargetId) {
        const help = findHelpNpc(hero)
        if (help) return doHelpUp(help.id, help.actor)
      }

      if (filter?.characterId) {
        const npc =
          deps.getNpc(filter.characterId) ??
          deps.getBackgroundNpcs?.().find(
            (a) => a.id.toLowerCase() === filter!.characterId!.toLowerCase(),
          )
        if (npc && hero.distanceTo(npc.root.position) < NPC_TALK_RADIUS) {
          if (filter.action === 'give') return doGive(filter.characterId, npc)
          if (filter.action === 'help_up') return doHelpUp(filter.characterId, npc)
          if (filter.action === 'talk' || !filter.action) {
            doTalk(filter.characterId, npc)
            return true
          }
        }
      }

      if (!filter?.characterId) {
        const bg = findNpcForTalk(hero)
        const objNear = findNearestObject(currentPlaceId, hero)
        if (
          bg &&
          (!objNear || hero.distanceTo(bg.actor.root.position) <= hero.distanceTo(objNear.pos))
        ) {
          if (
            carriedItem &&
            hero.distanceTo(bg.actor.root.position) < GIVE_RADIUS &&
            !filter?.action
          ) {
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
            toast('Placed')
            feedbackAt(pos)
            emit({ type: 'put_down', spot: filter.spot, item })
            emit({ type: 'place', spot: filter.spot, item })
            return true
          }
        }
      }

      if (filter?.action === 'sit' && filter.spot) {
        const placeForSit = currentPlaceId
        const spot =
          deps.resolveSpot(placeForSit, mapSpotName(filter.spot)) ||
          deps.resolveSpot(placeForSit.replace(/_interior$/, ''), mapSpotName(filter.spot)) ||
          deps.resolveSpot(
            `${placeForSit.replace(/_interior$/, '')}_interior`,
            mapSpotName(filter.spot),
          )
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
        if (!filter?.action || filter.action === 'open') {
          if (deps.openNearestDoor?.(hero)) {
            sound.playDoor(0.45)
            toast('Opened')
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
          deps.openNearestDoor?.(hero)
          sound.playDoor(0.45)
          toast('Opened')
          emit({ type: 'open', objectId: obj.id, spot: obj.spot })
          return true
        }
        case 'wash_hands':
          player.character.playAction('talk')
          sound.play('chime', 0.4)
          toast('Washed hands')
          feedbackAt(pos, 0x81d4fa)
          window.setTimeout(() => player.character.playAction('idle'), 1600)
          emit({ type: 'wash_hands', objectId: obj.id, spot: obj.spot })
          return true
        case 'pick_up': {
          const item =
            obj.item ||
            (obj.kind === 'shelf' || obj.type === 'gift'
              ? 'gift'
              : obj.type === 'water' || String(obj.id).includes('water')
                ? 'water_bucket'
                : obj.type === 'egg' || String(obj.id).includes('egg')
                  ? 'egg'
                  : obj.type === 'litter' || String(obj.id).includes('litter')
                    ? 'litter'
                    : obj.type === 'toy' || String(obj.id).includes('toy')
                      ? 'toy'
                      : obj.type === 'feed' || String(obj.id).includes('feed')
                        ? 'hen_feed'
                        : obj.type === 'plant' || String(obj.id).includes('plant')
                          ? 'watering_can'
                          : 'item')
          carriedItem = item
          attachCarryVisual(item)
          sound.playPickup(0.5)
          toast(`Picked up ${item}`)
          feedbackAt(pos)
          // Hide / remove dynamic pick mesh if present
          const sc = sceneOf(player)
          const mesh = sc?.getObjectByName(`dynmesh:${obj.id}`)
          if (mesh) mesh.visible = false
          if (obj.id.startsWith('feat:')) {
            api.unregisterObject(obj.id)
          }
          emit({ type: 'pick_up', objectId: obj.id, spot: obj.spot, item })
          return true
        }
        case 'put_down':
        case 'place':
        case 'put_in': {
          if (!carriedItem) return false
          const item = carriedItem
          carriedItem = null
          detachCarryVisual()
          sound.play('pop', 0.45)
          toast(action === 'put_in' ? 'Put inside' : 'Placed')
          feedbackAt(pos, 0x81d4fa)
          emit({ type: action as HeroActionKind, objectId: obj.id, spot: obj.spot, item })
          if (action !== 'put_down') emit({ type: 'put_down', objectId: obj.id, spot: obj.spot, item })
          return true
        }
        case 'give':
          if (carriedItem) {
            const item = carriedItem
            carriedItem = null
            detachCarryVisual()
            sound.play('pop', 0.45)
            emit({ type: 'give', objectId: obj.id, spot: obj.spot, item })
            return true
          }
          return false
        case 'search':
          doSearch(obj, pos)
          return true
        case 'inspect':
          doInspect(obj, pos)
          return true
        case 'push':
          doPush(obj, pos)
          return true
        case 'play_ball':
          doPlayBall(obj)
          return true
        case 'help_up': {
          const help = findHelpNpc(hero)
          if (help) return doHelpUp(help.id, help.actor)
          return false
        }
        default:
          return false
      }
    },

    tryWave(): boolean {
      const player = deps.getPlayer()
      if (!player || sitting) return false
      player.character.playAction('wave', { once: true })
      sound.play('chime', 0.35)
      toast('Wave!')
      feedbackAt(player.getPosition().clone().add(new THREE.Vector3(0, 1, 0)))
      emit({ type: 'wave' })
      return true
    },

    tryJump(): boolean {
      const player = deps.getPlayer()
      if (!player || sitting) return false
      const ok = player.tryJump()
      if (ok) {
        sound.playTone(220, 0.08, 0.12, 'sine', 140)
        toast('Jump!')
        emit({ type: 'jump' })
      }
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

    registerObject(obj): void {
      const i = dynamicObjects.findIndex((o) => o.id === obj.id)
      if (i >= 0) dynamicObjects[i] = obj
      else dynamicObjects.push(obj)
    },

    unregisterObject(id): void {
      const i = dynamicObjects.findIndex((o) => o.id === id)
      if (i >= 0) dynamicObjects.splice(i, 1)
      const player = deps.getPlayer()
      const sc = player ? sceneOf(player) : null
      const mesh = sc?.getObjectByName(`dynmesh:${id}`)
      if (mesh && sc) {
        sc.remove(mesh)
        disposeObject3D(mesh)
      }
    },

    clearDynamicObjects(prefix): void {
      const keep = prefix
        ? dynamicObjects.filter((o) => !o.id.startsWith(prefix))
        : []
      const removing = prefix
        ? dynamicObjects.filter((o) => o.id.startsWith(prefix))
        : [...dynamicObjects]
      dynamicObjects.length = 0
      dynamicObjects.push(...keep)
      const player = deps.getPlayer()
      const sc = player ? sceneOf(player) : null
      for (const o of removing) {
        const mesh = sc?.getObjectByName(`dynmesh:${o.id}`)
        if (mesh && sc) {
          sc.remove(mesh)
          disposeObject3D(mesh)
        }
      }
    },

    setPlaceId(placeId: string | null): void {
      currentPlaceId = placeId
    },

    getPlaceId(): string | null {
      return currentPlaceId
    },

    ensurePlaceProps(placeId: string, kinds?: Array<'ball' | 'crate'>): void {
      const player = deps.getPlayer()
      if (!player) return
      const sc = sceneOf(player)
      if (!sc) return
      currentPlaceId = placeId
      clearPlaceProps()
      const base = placeId.replace(/_interior$/, '')
      const origin = player.getPosition()
      // Ball for park/city ball games when caller does not pass kinds (feature helper)
      const wantBall =
        kinds?.includes('ball') ||
        (!kinds && (base === 'city' || base === 'park'))
      const wantCrate = kinds?.includes('crate') === true
      const MIN_SEP = 0.8

      if (wantBall) {
        const bx = origin.x + 1.6
        const bz = origin.z + 0.8
        const ballMesh = createBallMesh()
        ballMesh.position.set(bx, 0.18, bz)
        // Keep ≥0.8 m from the hero
        if (Math.hypot(bx - origin.x, bz - origin.z) < MIN_SEP) {
          ballMesh.position.set(origin.x + MIN_SEP, 0.18, origin.z + 0.2)
        }
        sc.add(ballMesh)
        ball = { mesh: ballMesh, vel: new THREE.Vector3(), radius: 0.18 }
        api.registerObject({
          id: `prop:ball:${base}`,
          place: base,
          type: 'ball',
          kind: 'ball',
          spot: 'ball',
          position: { x: ballMesh.position.x, y: 0, z: ballMesh.position.z },
          actions: ['play_ball'],
          label: 'Ball',
        })
      }

      if (wantCrate) {
        const crateMesh = createCrateMesh()
        crateMesh.position.set(origin.x - Math.max(1.4, MIN_SEP), 0.175, origin.z + 1.1)
        sc.add(crateMesh)
        crate = { id: `prop:crate:${base}`, mesh: crateMesh, vel: new THREE.Vector3(), mass: 1 }
        api.registerObject({
          id: crate.id,
          place: base,
          type: 'crate',
          kind: 'crate',
          spot: 'crate',
          position: { x: crateMesh.position.x, y: 0, z: crateMesh.position.z },
          actions: ['push'],
          label: 'Crate',
        })
      }
    },

    getBallPosition(): THREE.Vector3 | null {
      return ball ? ball.mesh.position.clone() : null
    },

    kickBallToward(target: THREE.Vector3): boolean {
      if (!ball) return false
      const player = deps.getPlayer()
      if (!player) return false
      const from = player.getPosition()
      ball.mesh.position.set(from.x + 0.4, 0.18, from.z + 0.2)
      const dir = new THREE.Vector3().subVectors(target, ball.mesh.position)
      dir.y = 0
      if (dir.lengthSq() < 1e-4) return false
      dir.normalize()
      ball.vel.copy(dir.multiplyScalar(5.2))
      ball.vel.y = 1.0
      player.character.playAction('jump', { once: true })
      sound.play('pop', 0.4)
      emit({ type: 'play_ball' })
      return true
    },

    spawnHelpTarget(npcId: string): void {
      helpTargetId = npcId
      const actor =
        deps.getNpc(npcId) ??
        deps.getBackgroundNpcs?.().find((a) => a.id.toLowerCase() === npcId.toLowerCase())
      if (actor) {
        actor.root.scale.y = 0.72
        actor.setBehavior({ kind: 'idle' })
      }
    },

    on(listener): () => void {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    dispose(): void {
      detachCarryVisual()
      clearPlaceProps()
      document.querySelector('#btn-action-prompt')?.remove()
      inspectPopup?.remove()
      toastEl?.remove()
      listeners.clear()
    },
  }

  // Lazy-load features so hero boot is never blocked by the activity graph
  void import('../features/host')
    .then(({ attachFeatureHost }) => attachFeatureHost(api))
    .catch((err) => console.warn('[heroActions] features host failed', err))
  return api
}
