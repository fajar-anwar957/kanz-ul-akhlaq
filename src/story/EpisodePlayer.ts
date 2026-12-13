import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import type { UIController } from '../ui/ui'
import type { WorldManager } from '../world/WorldManager'
import type { PlayerController } from '../engine/player'
import type { CameraRig } from '../engine/camera'
import type { InputController } from '../engine/input'
import { sound } from '../audio/sound'
import { gameState } from '../state/gameState'
import type { PlayEvent } from '../agent/types'
import type { AgentClient } from '../agent/AgentClient'
import { mapSpotName, resolvePlayablePlace } from '../agent/normalizeRecipe'
import { createNpcActor, preloadNpcModels, type NpcActor, isChildCharacter } from '../game/npcActor'
import type { HeroStoryEmotion } from '../engine/character'
import type { HeroActions, HeroActionEvent } from '../game/heroActions'
import type { ActionFeedback } from '../game/actionFeedback'
import { createStoryOverlay, type StoryOverlay } from './StoryOverlay'
import {
  applyShotPose,
  fadeOccludersBetween,
  clearShotOccluderFades,
  pickStoryCamera,
} from './cinematicFraming'
import { buildRoomRig, pickClearShot, pickStageShot, type RoomRig, type ShotKind, type ShotSubject } from './clearShot'
import { createFloorQuery, type FloorQuery, type FloorRoom } from './floorPath'
import { runStoryFeature } from './FeatureRegistry'
import {
  isEpisodeV3,
  type Cutscene,
  type CutsceneShot,
  type EpisodeEnding,
  type EpisodeScene,
  type EpisodeSceneAction,
  type EpisodeStep,
  type EpisodeV3,
} from './types'
import { normalizeLibraryEpisode } from './normalizeLibraryEpisode'
import { ensureProblemIntro } from './ensureProblemIntro'
import { createStoryPropRuntime, type StoryPropRuntime } from './storyProps'
import { fetchFirstVerifiedHadith, showHadithAndReflection } from './HadithCard'
import { getLoggedStandIns } from '../game/characterModels'
import { getPropCatalogEntry, loadPropModel, loadPropsCatalog } from '../game/heroProps'
import { preloadVoiceLines, warmSpokenLines } from './lineVoice'

/** Step types that get big action cards instead of key prompts. */
const CARD_STEP_TYPES = new Set([
  'talk', 'find', 'inspect', 'spot_the_problem', 'go_to', 'sit', 'stand', 'stand_up',
  'jump', 'wave', 'give', 'give_item', 'pick_up', 'place', 'put_down',
])

export interface EpisodePlayerDeps {
  worldManager: WorldManager
  getPlayer: () => PlayerController | null
  camera: CameraRig
  ui: UIController
  input: InputController
  agent: AgentClient
  scene: THREE.Scene
  goToArea: (areaId: string, entrySpot?: string) => Promise<void>
  heroActions: HeroActions
  actionFeedback?: ActionFeedback
}

export interface EpisodePlayer {
  start(episode: EpisodeV3): Promise<void>
  update(dt: number): void
  isActive(): boolean
  getEvents(): PlayEvent[]
  getNpc(id: string): NpcActor | undefined
  setStoryNpcHook(cb: ((n: number) => void) | null): void
  /** Current story phase for proof screenshots. */
  getPhase(): string
  /** Tap near the glowing goal. Returns true when a story swallowed the tap. */
  tapGoal(x: number, y: number, z: number): boolean
  /** Walk instruction, shown only when the child presses Hint. */
  currentHint(): string
  dispose(): void
}

type RuntimePhase =
  | 'idle'
  | 'starting'
  | 'intro'
  | 'problem_card'
  | 'glide'
  | 'playing'
  | 'talk'
  | 'find'
  | 'choice'
  | 'outro'
  | 'done'

interface HideSpot {
  name: string
  pos: THREE.Vector3
  mesh: THREE.Mesh
  isCorrect: boolean
  isClue: boolean
  searched: boolean
}

export function createEpisodePlayer(deps: EpisodePlayerDeps): EpisodePlayer {
  let episode: EpisodeV3 | null = null
  let active = false
  let phase: RuntimePhase = 'idle'
  let sceneIndex = 0
  let stepIndex = 0
  let events: PlayEvent[] = []
  let startedAt = 0
  let points = 0
  /** Last moral choice. Negative means the child hid the truth or picked a wrong act. */
  let choiceDelta = 0
  /** Stars taken away by wrong choices this story. */
  let starsLost = 0
  /** The wrong choice in the child's own words, such as keeping the extra money. */
  let lostChoice = ''
  let chosenEnding: string | null = null
  let overlay: StoryOverlay | null = null
  let npcRoot = new THREE.Group()
  const npcs = new Map<string, NpcActor>()
  let onStoryNpcCount: ((n: number) => void) | null = null
  let marker: THREE.Group | null = null
  let guideArrow: THREE.ArrowHelper | null = null
  let awaitingHeroAction: EpisodeStep | null = null
  let heroActionUnsub: (() => void) | null = null
  let followCharacterId: string | null = null
  let followDest: THREE.Vector3 | null = null
  let talkingCharacterId: string | null = null
  /** Banner line while Yusuf is walking the room (search, or “Go to Bilal”). */
  let roamNote = ''
  let storyBarriers: RAPIER.RigidBody[] = []
  let pencilBeacon: THREE.Group | null = null
  let roamBanner: HTMLDivElement | null = null
  let cutsceneSkip = false
  let cutsceneDone: (() => void) | null = null
  let shotElapsed = 0
  let shotIndex = 0
  let activeShots: CutsceneShot[] = []
  let panT = 0
  let hideSpots: HideSpot[] = []
  let findItemMesh: THREE.Object3D | null = null
  let nearHide: HideSpot | null = null
  let controlLocked = true
  let revealAnimT = -1
  let revealMesh: THREE.Object3D | null = null
  let storyProps: StoryPropRuntime | null = null
  let sitHoldUntil = 0
  let sitHoldStep: EpisodeStep | null = null
  let valueScores: Record<string, number> = {}
  /** Finished step keys (`scene:index`) — never re-arm. */
  const completedStepKeys = new Set<string>()
  let stepBusy = false
  let searchingHide = false
  /** The room the story camera covers; Yusuf may roam inside it. */
  let stageRoom: FloorRoom | null = null
  /** Bumped on every new step so an old card loop never shows its cards again. */
  let cardsToken = 0
  /** Extra scene actions already used, as sceneIndex:id, so they are offered once. */
  const usedSceneActions = new Set<string>()
  let shotVoiceEnded = true
  /** True when this shot has a real voice clip (not just a duration). */
  let shotHasVoice = false
  /** performance.now() when the current line was shown. */
  let lineShownAt = 0
  /** True while playCutscene's own clock is advancing the shots. */
  let cutsceneDrive = false
  /** Tap: finish the current line (or the walk into it). */
  let shotAdvance = false
  /** Tap during a talk / narrated line. */
  let lineAdvance = false
  let heroHoldEmotion: HeroStoryEmotion | null = null
  let heroTalkingShot = false
  let heroEmotionTick = 0
  let propsSpawnedFor: string | null = null
  let choiceFov = 50
  let stagePos: THREE.Vector3 | null = null
  let stageLook: THREE.Vector3 | null = null
  let walkingToGoal = false
  let walkDest: THREE.Vector3 | null = null
  let walkPath: Array<{ x: number; y: number; z: number }> = []
  let walkPathIndex = 0
  let walkRescue: 'none' | 'out' | 'in' = 'none'
  let walkRescueT = 0
  let floorQ: FloorQuery | null = null
  let floorPlace = ''
  const fadedHeroMats: Array<{ mesh: THREE.Mesh; orig: THREE.Material | THREE.Material[] }> = []

  function log(type: string, extra: Partial<PlayEvent> = {}): void {
    events.push({
      t: (performance.now() - startedAt) / 1000,
      type,
      ...extra,
    })
  }

  function getOverlay(): StoryOverlay {
    if (!overlay) overlay = createStoryOverlay()
    return overlay
  }

  function placeScale(): number {
    const cur = deps.worldManager.current
    if (!cur) return 1
    const place = deps.worldManager.loader.getPlace(cur.placeId)
    if (!place) return 1
    return deps.worldManager.loader.placeScale(place, cur.view)
  }

  function scalePos(p: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
    const s = placeScale()
    if (s === 1) return { ...p }
    return { x: p.x * s, y: p.y * s, z: p.z * s }
  }

  function resolveSpot(
    placeId: string,
    spotName: string,
  ): { x: number; y: number; z: number; name: string } | null {
    const all = deps.worldManager.spotsForArea(placeId)
    if (!all.length) return null
    // Spots measured from the real room (home_sofa, home_tv) win over the old
    // template-room spots (sofa, bed, desk) that do not match the furniture.
    const base = placeId.replace(/_interior$/, '').toLowerCase()
    const real = all.filter((s) => s.id.toLowerCase().startsWith(`${base}_`))
    const spots = [...real, ...all.filter((s) => !real.includes(s))]
    const wanted = mapSpotName(spotName).toLowerCase()
    const exact = spots.find(
      (s) =>
        s.label.toLowerCase() === wanted ||
        s.id.toLowerCase() === wanted ||
        s.id.toLowerCase().endsWith(`_${wanted}`) ||
        s.label.toLowerCase() === spotName.toLowerCase(),
    )
    if (exact) return { ...scalePos(exact.position), name: exact.label }
    const hit = spots.find(
      (s) => s.id.toLowerCase().includes(wanted) || s.label.toLowerCase().includes(wanted),
    )
    if (hit) return { ...scalePos(hit.position), name: hit.label }
    const fallback = spots[0]
    return { ...scalePos(fallback.position), name: fallback.label }
  }

  function canonId(id: string): string {
    return id.toLowerCase().replace(/[^a-z0-9]/g, '')
  }

  function getNpc(id: string): NpcActor | undefined {
    if (!id) return undefined
    const direct = npcs.get(id)
    if (direct) return direct
    const lower = id.toLowerCase()
    const canon = canonId(id)
    for (const [k, v] of npcs) {
      if (k.toLowerCase() === lower || canonId(k) === canon) return v
    }
    return undefined
  }

  function isHeroId(id: string | undefined | null): boolean {
    const s = String(id || '').trim()
    if (!s) return false
    if (/^(hero|yusuf|mariyam)$/i.test(s)) return true
    return canonId(s) === canonId(heroDisplayName())
  }

  function subjectOf(
    id: string | undefined | null,
  ): { position: THREE.Vector3; height: number; yaw: number } | null {
    if (!id) return null
    if (isHeroId(id)) {
      const hero = deps.getPlayer()
      if (!hero) return null
      return {
        position: hero.getPosition().clone(),
        height: hero.character.targetHeight || 1.25,
        yaw: hero.character.root.rotation.y,
      }
    }
    const npc = getNpc(id)
    if (!npc) return null
    return {
      position: npc.root.position.clone(),
      height: Number(npc.root.userData.storyHeight) || 1.35,
      yaw: npc.root.rotation.y,
    }
  }

  function clearMarker(): void {
    if (marker) {
      marker.parent?.remove(marker)
      marker.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose()
          const m = o.material
          if (Array.isArray(m)) m.forEach((x) => x.dispose())
          else m.dispose()
        }
      })
      marker = null
    }
    if (guideArrow) {
      deps.scene.remove(guideArrow)
      guideArrow.dispose()
      guideArrow = null
    }
  }

  function showMarkerAt(pos: { x: number; y: number; z: number }, floatY = 2.15): void {
    clearMarker()
    const g = new THREE.Group()
    g.name = 'recipe-glow-marker'
    // Goal star only above the goal target — never on Yusuf/Mariyam
    let x = pos.x
    let z = pos.z
    const hero = deps.getPlayer()
    if (hero) {
      const hp = hero.getPosition()
      if (Math.hypot(x - hp.x, z - hp.z) < 1.05) {
        // Push off the hero so the star marks the destination, not the child
        const facing = hero.character.root.rotation.y
        x = hp.x + Math.sin(facing) * 1.85
        z = hp.z + Math.cos(facing) * 1.85
      }
    }
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.35, 0.55, 28),
      new THREE.MeshBasicMaterial({
        color: 0xffe082,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    )
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 0.06
    g.add(ring)
    g.position.set(x, pos.y, z)
    g.userData.baseFloatY = floatY
    g.userData.bob = 0
    marker = g
    deps.scene.add(marker)
  }

  function clearNpcs(): void {
    for (const a of npcs.values()) a.dispose()
    npcs.clear()
    npcRoot.clear()
    onStoryNpcCount?.(0)
  }

  function clearFindVisuals(): void {
    for (const h of hideSpots) {
      deps.scene.remove(h.mesh)
      h.mesh.geometry.dispose()
      ;(h.mesh.material as THREE.Material).dispose()
    }
    hideSpots = []
    if (findItemMesh) {
      deps.scene.remove(findItemMesh)
      findItemMesh = null
    }
    revealMesh = null
    revealAnimT = -1
    getOverlay().hideSearch()
    getOverlay().hideActionPrompt()
    getOverlay().hideClue()
    nearHide = null
  }

  function charName(ch: { name?: string; id?: string }): string {
    return String(ch.name || ch.id || 'friend')
  }

  function heroDisplayName(): string {
    const h = String(episode?.hero || gameState.hero || 'Yusuf').trim()
    if (/^mariyam$/i.test(h)) return 'Mariyam'
    if (/^hero$/i.test(h)) return 'Yusuf'
    return h || 'Yusuf'
  }

  /** Never show the literal id "hero" as a speaker name. */
  function displaySpeaker(raw: string | undefined | null): string {
    const s = String(raw || '').trim()
    if (!s || /^narrator$/i.test(s)) return s
    if (/^hero$/i.test(s)) return heroDisplayName()
    if (/^(blondie|storyteller|ending)$/i.test(s)) return 'blondie'
    return s
  }

  /** Outro / ending narration uses ElevenLabs Blondie (speaker id `blondie`). */
  function endingVoiceSpeaker(raw: string | undefined | null): string {
    const s = String(raw || '').trim()
    if (!s || /^narrator$/i.test(s) || /^narration$/i.test(s)) return 'blondie'
    if (/^(blondie|storyteller|ending)$/i.test(s)) return 'blondie'
    return displaySpeaker(s)
  }

  /** Step target may be authored as to / with / target / at / spot. */
  function stepTarget(step: EpisodeStep): string | undefined {
    const v = step.to || step.with || step.target || step.at || step.spot || step.character
    return v ? String(v) : undefined
  }

  function stepCharacter(step: EpisodeStep): string | undefined {
    const v = step.character || step.with || step.to || step.target
    return v ? String(v) : undefined
  }

  function storyGoalText(): string {
    if (!episode) return 'Be kind and help!'
    const scene = episode.scenes[sceneIndex]
    const step = scene?.steps?.[stepIndex]
    if (step?.type === 'find' && step.item) {
      return `Find ${itemDisplayName(step.item)}`
    }
    const raw =
      scene?.goal ||
      episode.problem_card?.goal ||
      episode.goal ||
      episode.intro_text ||
      episode.title ||
      'Be kind and help!'
    // Never surface raw prop ids like shamma_pencil in the banner
    if (/\b[a-z]+_[a-z0-9_]+\b/i.test(raw)) {
      const cleaned = raw.replace(/\b([a-z]+_[a-z0-9_]+)\b/gi, (_, id: string) =>
        itemDisplayName(id),
      )
      return cleaned
    }
    return raw
  }

  function refreshStoryBanner(opts?: {
    goal?: string
    title?: string
    step?: number
    total?: number
  }): void {
    if (!episode || !active) return
    const goal = opts?.goal || storyGoalText()
    const title = opts?.title ?? episode.title ?? 'Adventure'
    const step = opts?.step ?? sceneIndex + 1
    const total = opts?.total ?? Math.max(1, episode.scenes.length)
    gameState.currentTask = goal
    deps.ui.setTaskPanel({ title, goal, step, total })
  }

  function restorePlaceBanner(): void {
    const welcome = gameState.placeWelcome
    if (!welcome) return
    gameState.currentTask = welcome
    deps.ui.setTaskPanel({ goal: welcome })
  }

  function callSetStoryArea(zoneId: string | null): void {
    const wm = deps.worldManager as WorldManager & {
      setStoryArea?: (id: string | null) => void
    }
    wm.setStoryArea?.(zoneId)
  }

  function itemDisplayName(itemId: string | undefined): string {
    if (!itemId) return 'item'
    const spawned = storyProps?.get(itemId)
    const propKey = spawned?.prop || episode?.props?.find((p) => p.id === itemId)?.prop || itemId
    const catalog = getPropCatalogEntry(propKey) || getPropCatalogEntry(itemId)
    const base = catalog?.name || propKey.replace(/_/g, ' ')
    const m = String(itemId).match(/^([a-zA-Z]+)[_-](.+)$/)
    if (m) {
      const prefix = m[1]
      const castHit = episode?.cast?.find((c) => {
        const n = String(c.name || c.id || '').toLowerCase()
        return n === prefix.toLowerCase() || n.startsWith(prefix.toLowerCase())
      })
      if (castHit || catalog) {
        const who = castHit ? charName(castHit) : prefix.charAt(0).toUpperCase() + prefix.slice(1)
        return `${who}'s ${base.toLowerCase()}`
      }
    }
    return base
  }

  function ensureStoryProps(): StoryPropRuntime {
    if (!storyProps) storyProps = createStoryPropRuntime(deps.scene, deps.heroActions)
    return storyProps
  }

  function storyWords(): string {
    return JSON.stringify(episode || {}).toLowerCase()
  }

  function propsForThisStory(): NonNullable<typeof episode>['props'] {
    const props = [...(episode?.props || [])]
    const has = (kind: string) => props.some((item) => item.prop === kind)
    const add = (kind: string, at: string) => {
      if (has(kind)) return
      props.push({ id: `story_${kind}`, prop: kind, at })
    }
    const words = storyWords()
    if (/block|mess|clean|trash|dustbin|dust bin|litter|rubbish|basket/.test(words)) {
      add('dustbin', 'door')
      add('litter_paper', 'table')
      add('litter_wrapper', 'sofa')
      add('litter_bottle', 'chair')
      add('toy_car', 'shelf')
      add('egg_basket', 'rug')
    }
    if (/\bbag\b/.test(words)) add('school_bag', 'shelf')
    return props
  }

  async function spawnEpisodeProps(placeId: string): Promise<void> {
    const list = propsForThisStory()
    if (!list.length) return
    if (propsSpawnedFor === placeId && storyProps && storyProps.props.size > 0) return
    const runtime = ensureStoryProps()
    await runtime.spawn(list, placeId, (at) => {
      const nested = runtime.get(at)
      if (nested) {
        return {
          x: nested.mesh.position.x,
          y: nested.mesh.position.y,
          z: nested.mesh.position.z,
        }
      }
      return resolveSpot(placeId, at)
    })
    propsSpawnedFor = placeId
    settleStoryProps(placeId)
    placeStoryBlocks(placeId)
  }

  /** A mentioned bag sits on a surface. Mess, blocks, and the bin sit on the floor where the child can see them. */
  function settleStoryProps(placeId: string): void {
    if (!storyProps) return
    const floorY = deps.worldManager.floorY
    const fit: Record<string, number> = {
      school_bag: 0.28,
      dustbin: 0.42,
      litter_paper: 0.14,
      litter_wrapper: 0.12,
      litter_bottle: 0.16,
      toy_car: 0.2,
      egg_basket: 0.32,
    }
    const onFloor = new Set(['dustbin', 'litter_paper', 'litter_wrapper', 'litter_bottle', 'toy_car', 'egg_basket'])
    let n = 0
    for (const prop of storyProps.props.values()) {
      if (!prop.revealed) continue
      const metres = fit[prop.prop]
      if (!metres) continue
      const spot = resolveSpot(placeId, prop.at)
      const x = (spot?.x ?? prop.mesh.position.x) + (n % 3) * 0.35
      const z = (spot?.z ?? prop.mesh.position.z) + Math.floor(n / 3) * 0.35
      n += 1
      const y = onFloor.has(prop.prop) ? floorY : desktopY(x, z, floorY, prop.mesh)
      prop.mesh.position.set(x, y, z)
      prop.mesh.rotation.set(0, n * 0.6, 0)
      fitMeshLength(prop.mesh, metres)
      prop.mesh.position.y = y
    }
  }

  function placeStoryBlocks(placeId: string): void {
    if (!/block/.test(storyWords())) return
    if (deps.scene.getObjectByName('story-blocks')) return
    const origin = resolveSpot(placeId, 'table') || resolveSpot(placeId, 'sofa')
    if (!origin) return
    const group = new THREE.Group()
    group.name = 'story-blocks'
    const floorY = deps.worldManager.floorY
    const colors = [0xe74c3c, 0xf1c40f, 0x3498db, 0x2ecc71]
    colors.forEach((color, i) => {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.14, 0.14),
        new THREE.MeshStandardMaterial({ color, roughness: 0.55 }),
      )
      const ang = (i / colors.length) * Math.PI * 2
      mesh.position.set(
        origin.x + Math.cos(ang) * 0.7,
        floorY + 0.07,
        origin.z + Math.sin(ang) * 0.55,
      )
      mesh.rotation.y = ang
      group.add(mesh)
    })
    deps.scene.add(group)
  }

  async function spawnCast(
    list: Array<{ name?: string; id?: string; spot: string; anim?: string; animation?: string; state?: string; feeling?: string }>,
    replace = true,
  ): Promise<void> {
    if (replace) clearNpcs()
    if (!list.length || !episode) return
    const placeId = deps.worldManager.current?.placeId ?? episode.place
    if (replace || !npcRoot.parent) {
      npcRoot = new THREE.Group()
      npcRoot.name = 'story-npcs'
      deps.scene.add(npcRoot)
    }
    const floorY = deps.worldManager.floorY
    const hero = deps.getPlayer()?.getPosition()
    const seen = new Set<string>()

    for (const ch of list) {
      const id = charName(ch)
      if (isHeroId(id)) continue
      if (!replace && getNpc(id)) continue
      const key = id.trim().toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      const spot = resolveSpot(placeId, ch.spot)
      if (!spot) continue
      const foot = standPoint(placeId, ch.spot, floorY, id) || { x: spot.x, y: floorY, z: spot.z }
      let x = foot.x
      let z = foot.z
      deps.worldManager.occupyStand?.(x, z)
      const actor = await createNpcActor(id, { x, y: floorY, z }, { child: isChildCharacter(id) })
      if (!actor) continue
      actor.root.visible = true
      actor.root.position.set(x, floorY, z)
      if (hero) actor.root.lookAt(hero.x, floorY, hero.z)
      const anim = String(ch.anim || ch.animation || ch.state || ch.feeling || 'idle').toLowerCase()
      applyAnim(actor, anim)
      npcRoot.add(actor.root)
      npcs.set(id, actor)
    }
    onStoryNpcCount?.(npcs.size)
    const standIns = getLoggedStandIns()
    if (standIns.length) {
      console.info('[EpisodePlayer] cast stand-ins used:', standIns.join(', '))
    }
  }

  function applyAnim(actor: NpcActor, anim: string): void {
    const a = anim.toLowerCase()
    const hold = cutsceneDrive
    if (a.includes('cry') || a.includes('weep') || a.includes('sob')) {
      actor.playEmotion('cry', 0.25, hold)
      return
    }
    if (a.includes('worried') || a.includes('anxious') || a.includes('nervous')) {
      actor.playEmotion('worried', 0.25, hold)
      return
    }
    if (a.includes('thinking') || a.includes('think') || a.includes('ponder')) {
      actor.playEmotion('thinking', 0.25, hold)
      return
    }
    if (a.includes('angry') || a.includes('mad') || a.includes('cross')) {
      actor.playEmotion('angry', 0.25, hold)
      return
    }
    if (a.includes('happy') || a.includes('cheer') || a.includes('joy') || a.includes('laugh')) {
      actor.playEmotion('happy', 0.25, hold)
      return
    }
    if (a.includes('sit')) actor.setBehavior({ kind: 'sit' })
    else if (a.includes('wave')) actor.play('wave')
    else if (a.includes('talk')) actor.play('talk')
    else if (a.includes('surpris')) actor.react('surprised')
    else if (a.includes('sad') || a.includes('upset')) actor.playEmotion('cry', 0.25, hold)
    else if (a.includes('nod')) actor.play('nod')
    else if (a.includes('point')) actor.play('point')
    else {
      // Always assert a base pose — cutscenes used to skip idle and leave bind/T-pose.
      actor.play('idle')
      if (!hold) actor.setBehavior({ kind: 'idle' })
    }
  }

  function tickStoryCast(dt: number): void {
    const hero = deps.getPlayer()
    const budget = { used: 0, max: 24 }
    const heroPos = hero?.getPosition().clone() || new THREE.Vector3()
    for (const actor of npcs.values()) {
      actor.root.visible = true
      actor.update(dt, {
        heroPos,
        camPos: deps.camera.camera.position,
        talking: false,
        follow: false,
        animateBudget: budget,
      })
    }
    if (hero && heroHoldEmotion && !heroTalkingShot) {
      heroEmotionTick -= dt
      if (heroEmotionTick <= 0) {
        hero.character.playEmotion(heroHoldEmotion)
        heroEmotionTick = 1.45
      }
    }
    if (hero && heroTalkingShot && shotVoiceEnded && heroHoldEmotion) {
      heroTalkingShot = false
      hero.character.playEmotion(heroHoldEmotion)
      heroEmotionTick = 1.45
    }
  }

  /** Floor the child can walk on. Desk spots start one step away so nobody stands on the desktop. */
  function nearestOpenFloor(x: number, z: number, minStep = 0): { x: number; z: number } {
    const open = (nx: number, nz: number) => {
      try {
        return !floorQuery().blocked(nx, nz)
      } catch {
        return true
      }
    }
    if (minStep <= 0 && open(x, z)) return { x, z }
    for (const r of [1.25, 1.6, 2.0, 2.4]) {
      if (r < minStep) continue
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2
        const nx = x + Math.cos(a) * r
        const nz = z + Math.sin(a) * r
        if (open(nx, nz)) return { x: nx, z: nz }
      }
    }
    return { x: x + Math.max(1.25, minStep), z }
  }

  function standPoint(
    placeId: string,
    spotName: string,
    floorY: number,
    selfId?: string,
  ): { x: number; y: number; z: number } | null {
    const spot = resolveSpot(placeId, spotName)
    if (!spot) return null
    // Desk spots sit in the middle of the desk. Step onto the open floor beside it.
    const beside = /desk/i.test(spotName)
    let floorBlocked = false
    try {
      floorBlocked = floorQuery().blocked(spot.x, spot.z)
    } catch {
      floorBlocked = false
    }
    const room = schoolClassroomBox()
    const clampIn = (x: number, z: number) => {
      if (!room) return { x, z }
      return {
        x: THREE.MathUtils.clamp(x, room.cx - room.hx + 0.55, room.cx + room.hx - 0.55),
        z: THREE.MathUtils.clamp(z, room.cz - room.hz + 0.55, room.cz + room.hz - 0.55),
      }
    }
    // Desk spots are the desktop. Stand in the aisle beside the desk, inside the room.
    const aisle = beside ? clampIn(spot.x + 1.2, spot.z) : clampIn(spot.x, spot.z)
    const foot = beside || floorBlocked ? aisle : { x: spot.x, z: spot.z }
    const cleared = { x: foot.x, y: floorY, z: foot.z }
    // Two people never stand in the same place: step aside to free floor nearby.
    const others: Array<{ x: number; z: number }> = []
    for (const n of npcs.values()) {
      if (selfId && canonId(n.id) === canonId(selfId)) continue
      others.push({ x: n.root.position.x, z: n.root.position.z })
    }
    const hero = deps.getPlayer()
    if (hero && !(selfId && isHeroId(selfId))) {
      const p = hero.getPosition()
      others.push({ x: p.x, z: p.z })
    }
    const taken = (x: number, z: number) => others.some((o) => Math.hypot(o.x - x, o.z - z) < 0.6)
    if (!taken(cleared.x, cleared.z)) return { x: cleared.x, y: floorY, z: cleared.z }
    for (const r of [0.75, 1.1]) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2
        const x = cleared.x + Math.sin(a) * r
        const z = cleared.z + Math.cos(a) * r
        if (taken(x, z) || floorQuery().blocked(x, z)) continue
        return { x, y: floorY, z }
      }
    }
    return { x: cleared.x, y: floorY, z: cleared.z }
  }

  function faceActor(id: string, faceId: string): void {
    const target = subjectOf(faceId)
    if (!target) return
    if (isHeroId(id)) {
      const hero = deps.getPlayer()
      if (!hero) return
      const p = hero.getPosition().clone()
      hero.setFacing(Math.atan2(target.position.x - p.x, target.position.z - p.z))
      return
    }
    const npc = getNpc(id)
    if (!npc) return
    npc.setTalkPartner(target.position.clone())
    npc.faceSpot(target.position.x, target.position.z)
  }

  function faceIdFor(
    actor: { id: string; face?: string },
    shot: CutsceneShot,
  ): string | undefined {
    const speaker = shot.line?.speaker
    if (speaker && canonId(speaker) !== canonId(actor.id)) return speaker
    const other = shot.actors?.find((item) => canonId(item.id) !== canonId(actor.id))
    if (other) return other.id
    if (!isHeroId(actor.id)) return 'hero'
    return actor.face
  }

  function heroActFromAnim(anim: string | undefined): HeroStoryEmotion | 'talk' | 'wave' | null {
    const a = (anim || '').toLowerCase()
    if (!a) return null
    if (/cry|sob|weep|sad|upset/.test(a)) return 'cry'
    if (/worry|anxious|nervous|surpris/.test(a)) return 'worried'
    if (/angry|mad|cross/.test(a)) return 'angry'
    if (/think|ponder/.test(a)) return 'thinking'
    if (/happy|joy|cheer|laugh/.test(a)) return 'happy'
    if (/talk|speak/.test(a)) return 'talk'
    if (/wave|greet/.test(a)) return 'wave'
    return null
  }

  function holdEmotionOf(act: HeroStoryEmotion | 'talk' | 'wave' | null): HeroStoryEmotion | null {
    if (act === 'cry' || act === 'worried' || act === 'happy' || act === 'angry' || act === 'thinking') {
      return act
    }
    return null
  }

  /** A real person (not a pet or the narrator) is the best thing to point a lens at. */
  function personIn(ids: Array<string | undefined>): string | undefined {
    for (const id of ids) {
      const s = id ? subjectOf(id) : null
      if (s && s.height >= 0.8) return id
    }
    return undefined
  }

  /**
   * Build a camera beat focused on the current speaker, keeping others in frame
   * (Shamma + friends when she talks, Bilal + friends when he talks).
   */
  function shotFocusedOn(shot: CutsceneShot, speakerRaw: string | undefined): CutsceneShot {
    const speaker = speakerRaw ? displaySpeaker(speakerRaw) : undefined
    const actorIds = (shot.actors || []).map((a) => a.id)
    const hasBody = (id?: string) => !!(id && subjectOf(id))
    const focus =
      (speaker && hasBody(speaker) ? speaker : undefined) ||
      (shot.look_at && hasBody(shot.look_at) ? shot.look_at : undefined) ||
      personIn(actorIds) ||
      actorIds[0]
    const partners = actorIds.filter((id) => focus && canonId(id) !== canonId(focus))
    const partner =
      partners.find((id) => hasBody(id)) ||
      (shot.look_at_b && hasBody(shot.look_at_b) ? shot.look_at_b : undefined) ||
      (hasBody('hero') && focus && !isHeroId(focus) ? 'hero' : undefined)
    const crowd = partners.length >= 1 || Boolean(partner)
    let camera = shot.camera
    // A speaking line stays on that person. A room-wide shot was leaving Bilal behind the camera.
    if (speaker && (camera === 'wide' || camera === 'closeup')) {
      camera = 'two_shot'
    } else if (crowd && camera === 'closeup') {
      camera = 'two_shot'
    } else if (crowd && camera === 'over_shoulder' && !partner) {
      camera = 'two_shot'
    }
    return {
      ...shot,
      camera,
      look_at: focus,
      look_at_b: partner,
      line: speaker
        ? { speaker, text: shot.line?.text || '', portrait: shot.line?.portrait }
        : shot.line,
    }
  }

  function frameShot(shot: CutsceneShot, pan = 0, speakerOverride?: string): void {
    const focused = shotFocusedOn(
      speakerOverride ? { ...shot, line: { ...(shot.line || { speaker: '', text: '' }), speaker: speakerOverride, text: shot.line?.text || '' } } : shot,
      speakerOverride || shot.line?.speaker,
    )
    shot = focused
    const rawSpeaker = shot.line?.speaker
    // The narrator has no body: film the people in the shot instead.
    const speaker = rawSpeaker && subjectOf(rawSpeaker) ? rawSpeaker : undefined
    const actorIds = (shot.actors || []).map((x) => x.id)
    const narrated = Boolean(rawSpeaker && !speaker)
    if (narrated && shot.camera !== 'pan' && !shot.look_at) {
      const who = personIn(actorIds)
      if (who) shot = { ...shot, look_at: who }
    }
    const focusId =
      shot.camera === 'pan'
        ? shot.pan_from || speaker || shot.look_at
        : speaker || shot.look_at || shot.actors?.[0]?.id
    const lookA =
      subjectOf(focusId) ||
      subjectOf(shot.look_at) ||
      subjectOf(shot.actors?.[0]?.id) ||
      subjectOf('hero')
    const secondId =
      shot.camera === 'pan' ? shot.pan_to || shot.look_at_b : shot.look_at_b
    const lookB =
      subjectOf(secondId || shot.actors?.[1]?.id) ||
      (shot.camera === 'two_shot' || shot.camera === 'over_shoulder' || shot.camera === 'pan' || shot.camera === 'wide'
        ? subjectOf(personIn(actorIds.filter((id) => focusId && canonId(id) !== canonId(focusId))) || 'hero')
        : null)
    if (!lookA) return
    const group = actorIds.map((id) => subjectOf(id)).filter((s): s is NonNullable<typeof s> => Boolean(s))
    const room = storyRoom()
    // Bodies that must not stand between the lens and the face (everyone except the one we film).
    const bodies: THREE.Vector3[] = []
    for (const n of npcs.values()) bodies.push(n.root.position)
    const heroNow = deps.getPlayer()
    if (heroNow) bodies.push(heroNow.getPosition())
    const blocksView = (pos: THREE.Vector3, look: THREE.Vector3): boolean => {
      const seg = new THREE.Vector3(look.x - pos.x, 0, look.z - pos.z)
      const len = seg.length()
      if (len < 0.01) return false
      seg.multiplyScalar(1 / len)
      for (const b of bodies) {
        if (Math.hypot(b.x - lookA.position.x, b.z - lookA.position.z) < 0.3) continue
        const t = (b.x - pos.x) * seg.x + (b.z - pos.z) * seg.z
        if (t < 0.2 || t > len - 0.3) continue
        const px = pos.x + seg.x * t
        const pz = pos.z + seg.z * t
        if (Math.hypot(b.x - px, b.z - pz) < 0.38) return true
      }
      return false
    }
    const clear = (pos: THREE.Vector3, look: THREE.Vector3): boolean => {
      if (Math.abs(pos.x - room.cx) > room.hx + 0.2 || Math.abs(pos.z - room.cz) > room.hz + 0.2) return false
      if (blocksView(pos, look)) return false
      return !sightBlocked(pos, look)
    }
    // Clear Shot: the best measured camera point in this room for this shot.
    let usedClearShot = false
    const rig = shot.camera === 'pan' ? null : currentRig()
    if (rig) {
      const subj = (s: { position: THREE.Vector3; height: number; yaw: number }): ShotSubject => ({
        position: s.position,
        height: s.height,
        yaw: s.yaw,
      })
      const filmed = [lookA.position, ...(lookB ? [lookB.position] : [])]
      const blocked = (from: THREE.Vector3, to: THREE.Vector3) =>
        bodyBlocks(from, to, filmed) || sightBlocked(from, to)
      const picked = pickClearShot(
        rig,
        shot.camera as ShotKind,
        subj(lookA),
        lookB ? subj(lookB) : null,
        group.map(subj),
        blocked,
      )
      if (picked) {
        deps.camera.setWorldPose(picked.position, picked.lookAt)
        fadeOccludersBetween(picked.position, picked.lookAt, deps.scene)
        usedClearShot = true
      }
    }
    // Fallback: the older pose search (also used for pans).
    if (!usedClearShot) applyShotPose(deps.camera, shot.camera, lookA, lookB, pan, deps.scene, { clear, group })
    // Speaker faces the lens (or their partner) so we never film the back of a head.
    if (focusId && (shot.camera === 'closeup' || shot.camera === 'two_shot' || shot.camera === 'over_shoulder')) {
      const cam = deps.camera.camera.position
      const faceToward = lookB ? lookB.position : cam
      if (isHeroId(focusId)) {
        const hero = deps.getPlayer()
        const p = hero?.getPosition()
        if (hero && p) hero.setFacing(Math.atan2(faceToward.x - p.x, faceToward.z - p.z))
      } else {
        getNpc(focusId)?.faceSpot(faceToward.x, faceToward.z)
      }
    }
    const cam = deps.camera.camera
    ;(window as unknown as { __lastShot?: unknown }).__lastShot = {
      kind: shot.camera,
      clearShot: usedClearShot,
      focusId,
      actors: (shot.actors || []).map((x) => `${x.id}@${x.spot}`).join(' '),
      line: (shot.line?.text || '').slice(0, 30),
      a: { x: +lookA.position.x.toFixed(2), y: +lookA.position.y.toFixed(2), z: +lookA.position.z.toFixed(2), h: lookA.height, yaw: +lookA.yaw.toFixed(2) },
      cam: { x: +cam.position.x.toFixed(2), y: +cam.position.y.toFixed(2), z: +cam.position.z.toFixed(2) },
      bodies: [
        ...[...npcs.values()].map((n) => `${n.id}:${n.root.position.x.toFixed(2)},${n.root.position.z.toFixed(2)}`),
        `hero:${deps.getPlayer()?.getPosition().x.toFixed(2)},${deps.getPlayer()?.getPosition().z.toFixed(2)}/${deps.getPlayer()?.character.root.position.x.toFixed(2)},${deps.getPlayer()?.character.root.position.z.toFixed(2)}`,
      ].join(' '),
    }
  }

  /**
   * Place everyone for the next shot immediately. Cutscenes snap — walking
   * between dialogue beats was adding empty seconds with nothing on screen.
   */
  function stageShot(shot: CutsceneShot): void {
    if (!episode) return
    const placeId = deps.worldManager.current?.placeId ?? episode.place
    const floorY = deps.worldManager.floorY
    for (const a of shot.actors || []) {
      if (!a.spot) continue
      const spot = standPoint(placeId, a.spot, floorY, a.id)
      if (!spot) continue
      if (isHeroId(a.id)) {
        const hero = deps.getPlayer()
        if (!hero) continue
        hero.setScriptedWalk(0)
        hero.setPosition(spot.x, spot.y, spot.z)
        hero.clearNavigateTarget()
        hero.setMovementLocked(true)
      } else {
        const npc = getNpc(a.id)
        if (!npc) continue
        npc.root.position.set(spot.x, spot.y, spot.z)
        npc.setPerforming(true)
        // Snap must leave a living pose, never bind/T-pose.
        if (a.anim) applyAnim(npc, a.anim)
        else npc.play('idle')
      }
    }
    for (const a of shot.actors || []) {
      const face = faceIdFor(a, shot)
      if (face) faceActor(a.id, face)
    }
  }

  function applyShotPerformance(shot: CutsceneShot): void {
    heroHoldEmotion = null
    heroTalkingShot = false
    const speaker = shot.line?.speaker
    for (const a of shot.actors || []) {
      const speaking = !!speaker && canonId(speaker) === canonId(a.id)
      if (isHeroId(a.id)) {
        const hero = deps.getPlayer()
        if (!hero) continue
        const act = heroActFromAnim(a.anim)
        heroHoldEmotion = holdEmotionOf(act)
        if (speaking) {
          hero.character.playAction('talk')
          heroTalkingShot = true
        } else if (act === 'talk' || act === 'wave') {
          hero.character.playAction(act)
        } else if (heroHoldEmotion) {
          hero.character.playEmotion(heroHoldEmotion)
          heroEmotionTick = 1.45
        }
        continue
      }
      const npc = getNpc(a.id)
      if (!npc) continue
      npc.setPerforming(true)
      if (a.anim) applyAnim(npc, a.anim)
      if (speaking) npc.play('talk')
    }
    if (speaker && !shot.actors?.some((a) => canonId(a.id) === canonId(speaker))) {
      if (isHeroId(speaker)) {
        const hero = deps.getPlayer()
        hero?.character.playAction('talk')
        heroTalkingShot = true
        const face = shot.look_at && !isHeroId(shot.look_at) ? shot.look_at : shot.actors?.[0]?.id
        if (face) faceActor(speaker, face)
      } else {
        const npc = getNpc(speaker)
        npc?.setPerforming(true)
        npc?.play('talk')
      }
    }
  }

  /** "Yusuf sits on the sofa while Dada Jan looks at his book" is a camera note, not a line. */
  function isStageDirection(text: string): boolean {
    const line = text.trim()
    if (/^(i|i'm|i am|we|let's|please|oh|no|wait)\b/i.test(line)) return false
    return /^(?:[A-Z][\w'’]*(?:\s+[A-Z][\w'’]*){0,3})\s+(?:sits?|stands?|walks?|looks?|goes?|runs?|holds?|picks?|turns?|watches?|enters?|leaves?|gives?|puts?|nods?|waves?|cries|smiles?|shouts?|yells?|reads?|opens?|closes?|prepares?)\b/.test(
      line,
    )
  }

  function shotLines(shot: CutsceneShot): Array<{ speaker: string; text: string; portrait?: string }> {
    if (shot.lines?.length) {
      return shot.lines
        .map((l) => ({
          speaker: displaySpeaker(l.speaker),
          text: (l.text || '').replace(/\s*\n\s*/g, ' ').trim(),
          portrait: l.portrait,
        }))
        .filter((l) => l.text && !isStageDirection(l.text))
    }
    if (shot.line?.text) {
      const text = shot.line.text.replace(/\s*\n\s*/g, ' ').trim()
      if (!text || isStageDirection(text)) return []
      return [
        {
          speaker: displaySpeaker(shot.line.speaker),
          text,
          portrait: shot.line.portrait,
        },
      ]
    }
    return []
  }

  function warmShotVoices(fromIndex: number): void {
    const pack: Array<{ speaker: string; text: string }> = []
    for (let i = fromIndex; i < Math.min(activeShots.length, fromIndex + 3); i++) {
      for (const line of shotLines(activeShots[i])) {
        const who = phase === 'outro' ? endingVoiceSpeaker(line.speaker) : line.speaker
        if (phase === 'outro') {
          pack.push({ speaker: who, text: line.text })
        } else if (!/^narrator$/i.test(line.speaker)) {
          pack.push({ speaker: line.speaker, text: line.text })
        }
      }
    }
    warmSpokenLines(pack)
  }

  /** How long a spoken line may stay up if the audio never reports that it ended. */
  function voiceSafetySeconds(text: string): number {
    const words = text.trim().split(/\s+/).filter(Boolean).length
    return THREE.MathUtils.clamp(4 + words * 0.7, 6, 16)
  }

  /** On-screen hold when a line has no voice clip. */
  function silentHoldSeconds(text: string, authored?: number): number {
    if (text.trim()) return readingSeconds(text)
    const raw = Number(authored)
    return Number.isFinite(raw) && raw > 0 ? Math.min(raw, 2.4) : 1.4
  }

  function waitUntilVoiceOrHold(opts: {
    voiced: boolean
    holdSeconds: number
    shot: CutsceneShot
  }): Promise<void> {
    shotElapsed = 0
    panT = 0
    lineShownAt = performance.now()
    return new Promise((resolve) => {
      let last = performance.now()
      const tick = (now: number) => {
        if (cutsceneSkip || shotAdvance) {
          shotAdvance = false
          resolve()
          return
        }
        const dt = Math.min(0.05, (now - last) / 1000)
        last = now
        shotElapsed += dt
        if (opts.shot.camera === 'pan') {
          panT = Math.min(1, shotElapsed / Math.max(0.4, opts.holdSeconds))
          frameShot(opts.shot, panT)
        }
        tickStoryCast(dt)
        const shown = (now - lineShownAt) / 1000
        const finished = opts.voiced
          ? (shotVoiceEnded && shown >= 0.3) || shown >= opts.holdSeconds
          : shown >= opts.holdSeconds
        if (finished) resolve()
        else requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
  }

  async function playShotDialogue(shot: CutsceneShot, ov: StoryOverlay): Promise<void> {
    const lines = shotLines(shot)
    if (!lines.length) {
      shotVoiceEnded = true
      shotHasVoice = false
      frameShot(shot, 0)
      applyShotPerformance(shot)
      await waitUntilVoiceOrHold({
        voiced: false,
        holdSeconds: silentHoldSeconds('', shot.duration),
        shot,
      })
      return
    }

    for (let i = 0; i < lines.length; i++) {
      if (cutsceneSkip) return
      const line = lines[i]
      const next = lines[i + 1]
      const voiceWho = phase === 'outro' ? endingVoiceSpeaker(line.speaker) : line.speaker
      const nextWho = next
        ? phase === 'outro'
          ? endingVoiceSpeaker(next.speaker)
          : next.speaker
        : null
      // Always warm ahead in the background — never await TTS on the dialogue beat.
      if (next && nextWho) warmSpokenLines([{ speaker: nextWho, text: next.text }])
      else warmShotVoices(shotIndex + 1)
      warmSpokenLines([{ speaker: voiceWho, text: line.text }])

      // Line on screen first — camera work must never leave a silent frozen room.
      shotVoiceEnded = false
      shotHasVoice = false
      lineShownAt = performance.now()
      const subtitleWho =
        phase === 'outro' && (/^narrator$/i.test(line.speaker) || !line.speaker)
          ? 'blondie'
          : line.speaker
      shotHasVoice = ov.showSubtitle(subtitleWho, line.text, line.portrait || line.speaker, true, () => {
        shotVoiceEnded = true
      })
      if (!shotHasVoice) shotVoiceEnded = true
      ov.showTapSkipHint()

      const beat = shotFocusedOn(
        {
          ...shot,
          line: { speaker: line.speaker, text: line.text, portrait: line.portrait },
        },
        line.speaker,
      )
      try {
        frameShot(beat, 0, line.speaker)
        applyShotPerformance(beat)
      } catch (err) {
        console.warn('[story] frame shot', err)
      }

      const speakerId = line.speaker
      if (speakerId && !isHeroId(speakerId) && !/^(narrator|blondie|storyteller|ending)$/i.test(speakerId)) {
        const npc = getNpc(speakerId)
        npc?.setPerforming(true)
        npc?.play('talk')
      } else if (isHeroId(speakerId)) {
        deps.getPlayer()?.character.playAction('talk')
        heroTalkingShot = true
      }

      await waitUntilVoiceOrHold({
        voiced: shotHasVoice,
        holdSeconds: shotHasVoice
          ? voiceSafetySeconds(line.text)
          : silentHoldSeconds(line.text, shot.duration),
        shot: beat,
      })
      if (cutsceneSkip || shotAdvance) {
        shotAdvance = false
        if (cutsceneSkip) return
      }
    }
  }

  async function playCutscene(cut: Cutscene | undefined | null): Promise<void> {
    if (!cut?.shots?.length) return
    const ov = getOverlay()
    phase = cut === episode?.intro_cutscene ? 'intro' : 'outro'
    ;(window as unknown as { __storyPhase?: string }).__storyPhase = phase
    controlLocked = true
    ov.setScreenArrow(0, 0, false)
    cutsceneDrive = true
    showPencilBeacon(false)
    gameState.setPhase('dialogue')
    ov.setLetterbox(true)
    cutsceneSkip = false
    shotAdvance = false
    activeShots = cut.shots
    shotIndex = 0
    deps.getPlayer()?.setMovementLocked(true)
    for (const actor of npcs.values()) actor.setPerforming(true)

    ov.showSkip(() => {
      cutsceneSkip = true
      shotAdvance = true
    })
    ov.setCutsceneTap(() => {
      shotAdvance = true
    })

    // No fade, no camera scan before the first line. That gap was the frozen classroom.
    warmShotVoices(0)
    {
      const first = activeShots[0]
      if (first) {
        try {
          stageShot(first)
        } catch (err) {
          console.warn('[story] stage shot', err)
        }
      }
    }

    for (shotIndex = 0; shotIndex < activeShots.length; shotIndex++) {
      if (cutsceneSkip) break
      const shot = activeShots[shotIndex]
      if (shotIndex > 0) {
        warmShotVoices(shotIndex)
        try {
          stageShot(shot)
        } catch (err) {
          console.warn('[story] stage shot', err)
        }
        if (cutsceneSkip) break
      }
      await playShotDialogue(shot, ov)
    }

    ov.hideSkip()
    ov.setCutsceneTap(null)
    ov.hideSubtitle()
    ov.setLetterbox(false)
    ov.setScreenArrow(0, 0, false)
    clearShotOccluderFades()
    for (const actor of npcs.values()) {
      actor.setPerforming(false)
      actor.root.visible = true
    }
    const hero = deps.getPlayer()
    hero?.clearNavigateTarget()
    hero?.setMovementLocked(true)
    heroHoldEmotion = null
    heroTalkingShot = false
    const done = cutsceneDone
    cutsceneDone = null
    cutsceneDrive = false
    activeShots = []
    cutsceneSkip = false
    done?.()
  }

  /** The child may walk Yusuf around the room between story moments (never out of it). */
  function canRoam(): boolean {
    if (phase !== 'playing' && phase !== 'find') return false
    if (walkingToGoal || stepBusy || searchingHide || walkRescue !== 'none') return false
    const cls = document.body.classList
    return !cls.contains('cutscene-active') && !cls.contains('story-talking')
  }

  function lockStoryMotion(): void {
    document.body.classList.add('story-playing')
    const hero = deps.getPlayer()
    const roam = canRoam()
    hero?.setMovementLocked(!roam)
    document.body.classList.toggle('story-roam', roam)
    if (roam) deps.ui.showHud()
    if (!walkingToGoal && !roam) hero?.clearNavigateTarget()
  }

  /** Keep Yusuf inside the story room while the child walks him. */
  function keepInRoom(): void {
    if (!stageRoom || walkingToGoal) return
    const hero = deps.getPlayer()
    if (!hero) return
    const p = hero.getPosition()
    const r = stageRoom
    const margin = 0.35
    const x = THREE.MathUtils.clamp(p.x, r.cx - r.hx + margin, r.cx + r.hx - margin)
    const z = THREE.MathUtils.clamp(p.z, r.cz - r.hz + margin, r.cz + r.hz - margin)
    if (Math.abs(x - p.x) > 0.01 || Math.abs(z - p.z) > 0.01) hero.setPosition(x, p.y, z)
  }

  function floorQuery(): FloorQuery {
    const id = deps.worldManager.current?.placeId || ''
    if (!floorQ || floorPlace !== id) {
      floorPlace = id
      floorQ = createFloorQuery(
        deps.worldManager.physics,
        deps.worldManager.current?.worldColliders ?? null,
        deps.worldManager.floorY,
      )
    }
    return floorQ
  }

  function castPoints(): Array<{ x: number; z: number }> {
    const pts: Array<{ x: number; z: number }> = []
    for (const n of npcs.values()) {
      pts.push({ x: n.root.position.x, z: n.root.position.z })
    }
    return pts
  }

  /** The story's room: the matching zone when the cast is inside it, otherwise a box around the cast. */
  function storyRoom(): FloorRoom {
    const placeId = deps.worldManager.current?.placeId ?? episode?.place ?? ''
    const zoneId = (episode?.zone || '').toLowerCase()
    const pts = castPoints()
    let cx = 0
    let cz = 0
    if (pts.length) {
      for (const p of pts) {
        cx += p.x
        cz += p.z
      }
      cx /= pts.length
      cz /= pts.length
    } else {
      const hero = deps.getPlayer()?.getPosition()
      if (hero) {
        cx = hero.x
        cz = hero.z
      }
    }

    const zones = deps.worldManager.zones?.zonesForArea?.(placeId) || []
    const contains = (zn: { center: { x: number; z: number }; size: { x: number; z: number } }) =>
      Math.abs(cx - zn.center.x) <= zn.size.x / 2 && Math.abs(cz - zn.center.z) <= zn.size.z / 2
    const roomish = (zn: { id: string; label?: string; size: { x: number; z: number } }) => {
      if (/door|exit|entrance|link|portal/i.test(`${zn.id} ${zn.label || ''}`)) return false
      if (zn.size.x < 2.4 || zn.size.z < 2.4) return false
      if (zn.size.x > 18 || zn.size.z > 18) return false
      return true
    }
    const fitting = zones.filter((zn) => roomish(zn) && contains(zn))
    const named = zoneId
      ? fitting.filter((zn) => {
          const id = zn.id.toLowerCase()
          const label = (zn.label || '').toLowerCase()
          return id === zoneId || id.endsWith(`_${zoneId}`) || label === zoneId || id.includes(zoneId)
        })
      : []
    const zone = (named.length ? named : fitting).sort(
      (a, b) => a.size.x * a.size.z - b.size.x * b.size.z,
    )[0]

    let room: FloorRoom
    if (zone) {
      room = {
        cx: zone.center.x,
        cz: zone.center.z,
        hx: zone.size.x / 2,
        hz: zone.size.z / 2,
      }
    } else if (pts.length) {
      let minX = Infinity
      let maxX = -Infinity
      let minZ = Infinity
      let maxZ = -Infinity
      for (const p of pts) {
        minX = Math.min(minX, p.x)
        maxX = Math.max(maxX, p.x)
        minZ = Math.min(minZ, p.z)
        maxZ = Math.max(maxZ, p.z)
      }
      const pad = 2.4
      room = {
        cx: (minX + maxX) / 2,
        cz: (minZ + maxZ) / 2,
        hx: Math.max(2.6, (maxX - minX) / 2 + pad),
        hz: Math.max(2.6, (maxZ - minZ) / 2 + pad),
      }
    } else {
      room = { cx, cz, hx: 3.2, hz: 3.2 }
    }

    const bounds = deps.worldManager.current?.worldColliders?.bounds
    if (bounds) {
      const minX = Math.max(bounds.minX + 0.45, room.cx - room.hx)
      const maxX = Math.min(bounds.maxX - 0.45, room.cx + room.hx)
      const minZ = Math.max(bounds.minZ + 0.45, room.cz - room.hz)
      const maxZ = Math.min(bounds.maxZ - 0.45, room.cz + room.hz)
      if (maxX - minX > 1.4 && maxZ - minZ > 1.4) {
        room = {
          cx: (minX + maxX) / 2,
          cz: (minZ + maxZ) / 2,
          hx: (maxX - minX) / 2,
          hz: (maxZ - minZ) / 2,
        }
      }
    }
    const school = schoolClassroomBox()
    return school ?? room
  }

  /** School stories stay inside the classroom. The door and the yard are outside this box. */
  function schoolClassroomBox(): FloorRoom | null {
    const place = (deps.worldManager.current?.placeId || episode?.place || '').toLowerCase()
    if (!place.includes('school')) return null
    const minX = -4.8
    const maxX = 3.4
    const minZ = -4.6
    const maxZ = 2.45
    return {
      cx: (minX + maxX) / 2,
      cz: (minZ + maxZ) / 2,
      hx: (maxX - minX) / 2,
      hz: (maxZ - minZ) / 2,
    }
  }

  function clearStoryBarriers(): void {
    const world = deps.worldManager.physics
    for (const body of storyBarriers) {
      try {
        world.removeRigidBody(body)
      } catch {
        /* world already dropped it */
      }
    }
    storyBarriers = []
  }

  /** Desks are solid hurdles. The classroom door is sealed so Yusuf cannot walk outside. */
  function addClassroomHurdles(): void {
    clearStoryBarriers()
    const place = (deps.worldManager.current?.placeId || episode?.place || '').toLowerCase()
    if (!place.includes('school')) return
    const world = deps.worldManager.physics
    const floorY = deps.worldManager.floorY
    const add = (hx: number, hy: number, hz: number, x: number, z: number) => {
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, floorY + hy, z),
        body,
      )
      storyBarriers.push(body)
    }
    // Gaps between the desk rows. The aisles on either side stay open.
    for (const z of [-2.4, -0.8, 0.8]) add(0.7, 0.6, 0.45, 0.1, z)
    add(0.7, 0.6, 0.35, 0.1, 2.35)
    // Doorway, just past the back of the room.
    add(1.4, 1.2, 0.3, -3.6, 2.9)
  }

  /** Longest world edge of a mesh, in metres. The pencil GLB is about 7 m if this fails. */
  function meshLongest(mesh: THREE.Object3D): number {
    mesh.updateMatrixWorld(true)
    let longest = 0
    mesh.traverse((obj) => {
      const geo = (obj as THREE.Mesh).geometry as THREE.BufferGeometry | undefined
      if (!geo?.attributes?.position) return
      if (!geo.boundingBox) geo.computeBoundingBox()
      const bb = geo.boundingBox
      if (!bb) return
      const size = bb.getSize(new THREE.Vector3())
      const sc = new THREE.Vector3()
      obj.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), sc)
      longest = Math.max(longest, size.x * Math.abs(sc.x), size.y * Math.abs(sc.y), size.z * Math.abs(sc.z))
    })
    if (!Number.isFinite(longest) || longest < 0.05) return 7.15
    return longest
  }

  /** Shrink so the longest side is `metres`. Ignores a bad bounding box. */
  function fitMeshLength(mesh: THREE.Object3D, metres: number): void {
    mesh.scale.set(1, 1, 1)
    mesh.updateMatrixWorld(true)
    const size = new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3())
    let longest = Math.max(size.x, size.y, size.z)
    if (!Number.isFinite(longest) || longest < 0.05) longest = meshLongest(mesh)
    if (!Number.isFinite(longest) || longest < 0.05) longest = 7.15
    mesh.scale.setScalar(metres / longest)
  }

  /** Top of the desk under (x, z). Falls back to a classroom desktop height. */
  function desktopY(x: number, z: number, floorY: number, skip: THREE.Object3D): number {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, floorY + 2.4, z), new THREE.Vector3(0, -1, 0), 0, 3)
    // Sprites (the glowing pencil marker) need a camera to be hit-tested; without one
    // three.js throws and the whole story stops right after "Let's go".
    ray.camera = deps.camera.camera
    let hits: THREE.Intersection[] = []
    try {
      hits = ray.intersectObjects(deps.scene.children, true)
    } catch {
      return floorY + 0.74
    }
    for (const hit of hits) {
      let node: THREE.Object3D | null = hit.object
      let blocked = false
      while (node) {
        if (node === skip) {
          blocked = true
          break
        }
        node = node.parent
      }
      if (blocked || !hit.face) continue
      const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld)
      if (n.y < 0.55) continue
      if (hit.point.y < floorY + 0.4 || hit.point.y > floorY + 1.2) continue
      return hit.point.y
    }
    return floorY + 0.74
  }

  function placePencilBesideBag(): void {
    const id = `${episode?.episode_id || ''} ${episode?.title || ''}`.toLowerCase()
    if (!id.includes('missing_pencil') && !id.includes('missing pencil')) return
    const pencil = storyProps?.get('shamma_pencil') || storyProps?.get('pencil')
    if (!pencil) return
    const floorY = deps.worldManager.floorY
    const placeId = deps.worldManager.current?.placeId ?? episode?.place ?? 'school'
    const spot = resolveSpot(placeId, 'desk_row_4')
    const x = spot?.x ?? 0.1
    const z = spot?.z ?? 1.6
    const top = desktopY(x, z, floorY, pencil.mesh)
    pencil.hiddenIn = null
    pencil.revealed = true
    pencil.mesh.visible = true
    pencil.mesh.position.set(x, top, z)
    // The worlds/pencil mesh stands on its long axis. Lay a tiny one on the desk.
    pencil.mesh.rotation.set(Math.PI / 2, 0.35, 0)
    fitMeshLength(pencil.mesh, 0.012)
    // The source file is 7.15 m tall. Pin the scale so a bad bounding box cannot leave it huge.
    pencil.mesh.scale.setScalar(0.012 / 7.154228)
    pencil.mesh.rotation.set(Math.PI / 2, 0.35, 0)
    pencil.mesh.updateMatrixWorld(true)
    const grounded = new THREE.Box3().setFromObject(pencil.mesh)
    if (Number.isFinite(grounded.min.y)) {
      pencil.mesh.position.y += top + 0.004 - grounded.min.y
    }

    pencilBeacon?.removeFromParent()
    const beacon = new THREE.Group()
    beacon.name = 'pencil-beacon'
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.05, 0.08, 28),
      new THREE.MeshBasicMaterial({
        color: 0xffd54f,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    )
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 0.04
    beacon.add(ring)
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 160
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.fillStyle = 'rgba(18, 28, 48, 0.92)'
      ctx.fillRect(8, 16, 496, 128)
      ctx.fillStyle = '#ffe082'
      ctx.font = '800 78px sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('Pencil', 256, 82)
    }
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: new THREE.CanvasTexture(canvas),
        transparent: true,
        depthTest: false,
      }),
    )
    sprite.scale.set(0.28, 0.09, 1)
    sprite.position.y = 0.16
    beacon.add(sprite)
    beacon.position.set(x, top, z)
    beacon.visible = false
    deps.scene.add(beacon)
    pencilBeacon = beacon
  }

  /** The pencil file is 7.15 m. Keep it about 1.2 cm, on its side, every frame. */
  function enforceTinyPencil(): void {
    const id = `${episode?.episode_id || ''} ${episode?.title || ''}`.toLowerCase()
    if (!id.includes('missing_pencil') && !id.includes('missing pencil')) return
    const pencil = storyProps?.get('shamma_pencil') || storyProps?.get('pencil')
    if (pencil) {
      const mesh = pencil.mesh
      const tiny = 0.012 / 7.154228
      mesh.visible = true
      mesh.rotation.set(Math.PI / 2, 0.35, 0)
      if (mesh.scale.x > tiny * 3) mesh.scale.setScalar(tiny)
      mesh.updateMatrixWorld(true)
      const size = new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3())
      const longest = Math.max(size.x, size.y, size.z)
      if (longest > 0.05) mesh.scale.multiplyScalar(0.012 / longest)
    }
    deps.scene.traverse((obj) => {
      const name = (obj.name || '').toLowerCase()
      if (!/pencil|dwarf/.test(name)) return
      const parentName = (obj.parent?.name || '').toLowerCase()
      if (/pencil|dwarf/.test(parentName)) return
      if (pencil && obj === pencil.mesh) return
      if (obj.scale.x > 0.02) {
        obj.rotation.set(Math.PI / 2, 0.35, 0)
        obj.scale.setScalar(0.012 / 7.154228)
      }
    })
    const star = deps.scene.getObjectByName('goal-star')
    if (star) star.visible = false
    const hidden = deps.scene.getObjectByName('hidden-star')
    if (hidden) hidden.visible = false
  }

  function showPencilBeacon(on: boolean): void {
    if (pencilBeacon) pencilBeacon.visible = on
  }

  /** The carried prop used to be a green cube. Keep the real pencil, small, in Yusuf's hand. */
  function holdPencilInHand(mesh: THREE.Object3D): void {
    const hero = deps.getPlayer()
    if (!hero) {
      mesh.visible = false
      return
    }
    hero.character.root.attach(mesh)
    mesh.visible = true
    mesh.rotation.set(0.3, 0.2, 1.15)
    fitMeshLength(mesh, 0.016)
    mesh.position.set(0.12, 0.95, 0.1)
  }

  function syncRoamBanner(): void {
    if (!roamBanner) {
      const el = document.createElement('div')
      el.id = 'story-roam-note'
      el.style.cssText = [
        'position:fixed',
        'left:50%',
        'top:76px',
        'transform:translateX(-50%)',
        'z-index:40',
        'max-width:min(680px,92vw)',
        'padding:16px 26px',
        'border-radius:20px',
        'background:rgba(16,24,42,0.92)',
        'color:#fff8e1',
        'font:800 26px/1.25 Nunito,Segoe UI,sans-serif',
        'text-align:center',
        'pointer-events:none',
        'box-shadow:0 10px 28px rgba(0,0,0,0.35)',
        'display:none',
      ].join(';')
      document.body.appendChild(el)
      roamBanner = el
    }
    roamBanner.style.display = 'none'
  }

  function clearPencilBeacon(): void {
    pencilBeacon?.removeFromParent()
    pencilBeacon = null
  }

  /** Missing Pencil: walk the room, pick up the pencil by the bag, then talk, then choose. */
  function applyMissingPencilPlay(ep: EpisodeV3): void {
    const id = `${ep.episode_id || ''} ${ep.recipe_id || ''} ${ep.title || ''}`.toLowerCase()
    if (!id.includes('missing_pencil') && !id.includes('missing pencil')) return
    ep.hadith_ids = ['pdf_honesty']
    for (const prop of ep.props || []) {
      if (prop.id === 'shamma_pencil' || prop.prop === 'pencil') prop.at = 'desk_row_4'
    }
    const steps = ep.scenes.flatMap((scene) => scene.steps || [])
    const choice = steps.find((step) => step.type === 'choice')
    const bilal =
      steps.find(
        (step) =>
          step.type === 'talk' &&
          /bilal/i.test(`${step.character || ''} ${step.with || ''} ${step.target || ''}`),
      ) || {
        type: 'talk' as const,
        character: 'Bilal',
        hint: 'Talk to Bilal',
        lines: [
          {
            speaker: 'Bilal',
            text: "Wait! Please don't tell anyone yet. I can explain...",
          },
        ],
      }
    ep.scenes = [
      {
        id: 's1',
        goal: 'Walk around the classroom and look for the pencil',
        steps: [
          {
            type: 'pick_up',
            item: 'shamma_pencil',
            spot: 'desk_row_4',
            hint: 'Tap Go to the pencil.',
          },
        ],
      },
      {
        id: 's2',
        goal: 'Decide what to do',
        steps: [
          { ...bilal, character: bilal.character || 'Bilal', hint: 'Talk to Bilal' },
          choice || {
            type: 'choice',
            prompt: "Shamma's pencil was by your best friend's bag. What will you do?",
            options: [],
          },
        ],
      },
    ]
  }

  /** Fixed wide view from a high corner inside the story room. */
  // ---------------------------------------------------------------------------
  // Hidden stars: three small stars on free floor in the story room. The child
  // finds them by walking Yusuf around between story moments.
  // ---------------------------------------------------------------------------
  const hiddenStars: THREE.Mesh[] = []
  let starsFound = 0

  function clearHiddenStars(): void {
    for (const s of hiddenStars) {
      s.removeFromParent()
      s.geometry.dispose()
      ;(s.material as THREE.Material).dispose()
    }
    hiddenStars.length = 0
  }

  function spawnHiddenStars(): void {
    clearHiddenStars()
    starsFound = 0
    const storyId = `${episode?.episode_id || ''} ${episode?.title || ''}`.toLowerCase()
    // The Missing Pencil search uses the pencil itself. A tiny gold diamond
    // in the aisle looked like a loading mark and the story never moved on.
    if (storyId.includes('missing_pencil') || storyId.includes('missing pencil')) return
    const room = stageRoom ?? storyRoom()
    const floorY = deps.worldManager.floorY
    const taken: Array<{ x: number; z: number }> = castPoints()
    const hero = deps.getPlayer()
    if (hero) taken.push({ x: hero.getPosition().x, z: hero.getPosition().z })
    for (let i = 0; i < 3; i++) {
      // Spread them: one per third of the room, away from people.
      const a = (i / 3) * Math.PI * 2 + Math.random() * 1.2
      const r = 0.55 + Math.random() * 0.3
      const prefer = { x: room.cx + Math.sin(a) * room.hx * r, z: room.cz + Math.cos(a) * room.hz * r }
      const spot = floorQuery().freeStand(prefer, room, taken, 1.6)
      taken.push({ x: spot.x, z: spot.z })
      const mesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.13, 0),
        new THREE.MeshStandardMaterial({ color: 0xffd54f, emissive: 0xffb300, emissiveIntensity: 0.7, roughness: 0.3 }),
      )
      mesh.name = 'hidden-star'
      mesh.position.set(spot.x, floorY + 0.35, spot.z)
      deps.scene.add(mesh)
      hiddenStars.push(mesh)
    }
    ;(window as unknown as { __hiddenStars?: () => unknown }).__hiddenStars = () => ({
      left: hiddenStars.map((s) => [+s.position.x.toFixed(2), +s.position.z.toFixed(2)]),
      found: starsFound,
      // Test hook: put Yusuf on a star to check that collecting works.
      grab: () => {
        const s = hiddenStars[0]
        const hero = deps.getPlayer()
        if (s && hero) hero.setPosition(s.position.x, deps.worldManager.floorY, s.position.z)
      },
    })
  }

  function updateHiddenStars(dt: number, heroPos: THREE.Vector3): void {
    for (let i = hiddenStars.length - 1; i >= 0; i--) {
      const s = hiddenStars[i]
      s.rotation.y += dt * 2.2
      s.position.y += Math.sin(performance.now() / 400 + i) * 0.002
      if (Math.hypot(s.position.x - heroPos.x, s.position.z - heroPos.z) < 0.7) {
        s.removeFromParent()
        hiddenStars.splice(i, 1)
        starsFound++
        points += 2
        gameState.addStars(1)
        deps.ui.setStars(gameState.stars, true)
        sound.play('star', 0.55)
        void getOverlay().showClue(`⭐ You found a hidden star! (${starsFound} of 3)`)
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Self-check before playing: every line's speaker is in the shot, every place
  // name is a real spot. Fixes what it can and writes a short report.
  // ---------------------------------------------------------------------------
  function preflight(ep: EpisodeV3): void {
    const placeId = deps.worldManager.current?.placeId ?? ep.place
    const report: string[] = []
    const fixShots = (shots: CutsceneShot[] | undefined, label: string) => {
      for (const [i, shot] of (shots || []).entries()) {
        const speaker = shot.line?.speaker
        const actors = (shot.actors ||= [])
        if (speaker && !/^narrator$/i.test(speaker) && !actors.some((a) => canonId(a.id) === canonId(speaker))) {
          const prev = (shots || []).slice(0, i).reverse().flatMap((s) => s.actors || []).find((a) => canonId(a.id) === canonId(speaker))
          actors.push({ id: speaker, spot: prev?.spot || actors[0]?.spot || 'centre', anim: 'talk' })
          report.push(`${label} ${i + 1}: added ${speaker} so the speaker is on screen`)
        }
        for (const a of actors) {
          if (a.spot && !resolveSpot(placeId, a.spot)) {
            report.push(`${label} ${i + 1}: unknown place "${a.spot}" for ${a.id}`)
          }
        }
      }
    }
    fixShots(ep.intro_cutscene?.shots, 'intro shot')
    for (const en of ep.endings || []) fixShots(en.outro_cutscene?.shots, `${en.id} shot`)
    ;(window as unknown as { __storyCheck?: string[] }).__storyCheck = report
    console.info(`[story check] ${report.length ? report.join(' | ') : 'all shots OK'}`)
  }

  // ---------------------------------------------------------------------------
  // Line of sight for story cameras: anything tall (wall, hedge, pillar, bookcase)
  // between the lens and the person blocks the view, whatever its mesh is called.
  // ---------------------------------------------------------------------------
  const sightRay = new THREE.Raycaster()
  sightRay.camera = new THREE.PerspectiveCamera()
  const tallCache = new WeakMap<THREE.Object3D, boolean>()
  const sightBox = new THREE.Box3()
  const sightSize = new THREE.Vector3()

  function isTallBlocker(obj: THREE.Object3D): boolean {
    const known = tallCache.get(obj)
    if (known !== undefined) return known
    let tall = false
    let o: THREE.Object3D | null = obj
    let skip = false
    while (o) {
      if (/hero|npc|character|story-npc|story-props|prop-|dynmesh|marker|guide|sky|floor|ground|terrain|rug|carpet|grass|road/i.test(o.name || '')) {
        skip = true
        break
      }
      o = o.parent
    }
    if (!skip && (obj as THREE.Mesh).isMesh && !(obj as THREE.SkinnedMesh).isSkinnedMesh) {
      sightBox.setFromObject(obj)
      sightBox.getSize(sightSize)
      tall = sightSize.y > 1.2 && Math.max(sightSize.x, sightSize.z) > 0.25
    }
    tallCache.set(obj, tall)
    return tall
  }

  /** Distance to the room edge. A full-scene raycast here froze the classroom for 10–20s. */
  function probeTall(from: THREE.Vector3, dir: THREE.Vector3, far: number): number | null {
    const room = storyRoom()
    const step = 0.4
    for (let d = step; d <= far; d += step) {
      const x = from.x + dir.x * d
      const z = from.z + dir.z * d
      if (Math.abs(x - room.cx) > room.hx || Math.abs(z - room.cz) > room.hz) {
        return Math.max(0.5, d - step)
      }
    }
    return null
  }

  let roomRig: RoomRig | null = null
  let roomRigKey = ''

  /** Camera points for the current story room, measured once per room. */
  function currentRig(): RoomRig | null {
    const placeId = deps.worldManager.current?.placeId ?? ''
    const room = storyRoom()
    const key = `${placeId}:${room.cx.toFixed(1)}:${room.cz.toFixed(1)}`
    if (roomRig && roomRigKey === key) return roomRig
    const floorY = deps.worldManager.floorY
    const rig = buildRoomRig(new THREE.Vector3(room.cx, floorY, room.cz), floorY, probeTall)
    ;(window as unknown as { __roomRig?: unknown }).__roomRig = {
      key,
      points: rig.points.length,
      walls: rig.wallDist.map((d) => +d.toFixed(1)),
    }
    if (rig.points.length < 3) return null
    roomRig = rig
    roomRigKey = key
    return rig
  }

  /** Bodies standing between lens and face block the view too (everyone except the filmed). */
  function bodyBlocks(from: THREE.Vector3, to: THREE.Vector3, skip: THREE.Vector3[]): boolean {
    const seg = new THREE.Vector3(to.x - from.x, 0, to.z - from.z)
    const len = seg.length()
    if (len < 0.01) return false
    seg.multiplyScalar(1 / len)
    const bodies: THREE.Vector3[] = []
    for (const n of npcs.values()) bodies.push(n.root.position)
    const hero = deps.getPlayer()
    if (hero) bodies.push(hero.getPosition())
    for (const b of bodies) {
      // A lens inside or right behind anyone's head is never a good shot.
      const near = Math.hypot(b.x - from.x, b.z - from.z)
      if (near < 0.6) return true
      if (skip.some((s) => Math.hypot(b.x - s.x, b.z - s.z) < 0.3)) {
        // The partner may be in frame, but not as a big blur in front of the lens.
        if (near < 1.8) return true
        continue
      }
      const t = (b.x - from.x) * seg.x + (b.z - from.z) * seg.z
      if (t < 0 || t > len - 0.3) continue
      // Anyone in the near part of the frame covers the picture, not only those on the line.
      const lateral = Math.hypot(b.x - (from.x + seg.x * t), b.z - (from.z + seg.z * t))
      const reach = t < len * 0.85 ? 0.3 + t * 0.4 : 0.36
      if (lateral < reach) return true
    }
    return false
  }

  function sightBlocked(from: THREE.Vector3, to: THREE.Vector3): boolean {
    // Walls only. Scanning every desk mesh blocked the story thread.
    return deps.camera.wallBetween(from, to)
  }

  function frameStoryStage(rebuild = false): void {
    if (!stagePos || !stageLook || rebuild) {
      const room = storyRoom()
      stageRoom = room
      const floorY = deps.worldManager.floorY
      const look = new THREE.Vector3(room.cx, floorY + 1.05, room.cz)
      const sights: THREE.Vector3[] = [look.clone()]
      for (const n of npcs.values()) {
        n.root.visible = true
        sights.push(new THREE.Vector3(n.root.position.x, floorY + 1.2, n.root.position.z))
      }
      const hero = deps.getPlayer()
      if (hero) {
        const p = hero.getPosition()
        sights.push(new THREE.Vector3(p.x, floorY + 1.15, p.z))
      }
      const people: ShotSubject[] = []
      for (const n of npcs.values()) {
        people.push({ position: n.root.position.clone(), height: Number(n.root.userData.storyHeight) || 1.35, yaw: n.root.rotation.y })
      }
      if (hero) {
        people.push({ position: hero.getPosition().clone(), height: hero.character.targetHeight || 1.25, yaw: hero.character.root.rotation.y })
      }
      const rig = currentRig()
      const staged = rig ? pickStageShot(rig, people, (from, to) => sightBlocked(from, to)) : null
      const pose = staged ?? pickStoryCamera(room, floorY, look, sights, (from, to) => sightBlocked(from, to))
      stagePos = pose.position
      stageLook = pose.lookAt
    }
    deps.camera.setWorldPose(stagePos, stageLook)
  }

  function openingCast(): Array<{
    name: string
    id: string
    spot: string
    anim?: string
    feeling?: string
  }> {
    if (!episode) return []
    const map = new Map<
      string,
      { name: string; id: string; spot: string; anim?: string; feeling?: string }
    >()
    const put = (id: string | undefined, spot?: string, anim?: string, feeling?: string) => {
      const name = String(id || '').trim()
      if (!name || isHeroId(name) || /^narrator$/i.test(name)) return
      const key = name.toLowerCase()
      const prev = map.get(key)
      if (!prev) {
        map.set(key, { name, id: name, spot: spot || 'entrance', anim, feeling })
      } else if (spot) {
        prev.spot = spot
        if (anim) prev.anim = anim
      }
    }
    for (const c of episode.cast || []) put(c.name || c.id, c.spot, c.anim, c.feeling)
    for (const sc of episode.scenes) {
      for (const c of sc.characters || []) {
        put(c.name || c.id, c.spot, c.anim || c.animation || c.state, c.feeling)
      }
    }
    const shots = episode.intro_cutscene?.shots || []
    for (const shot of shots) {
      for (const a of shot.actors || []) put(a.id, a.spot, a.anim)
      if (shot.line?.speaker) put(shot.line.speaker)
    }
    const first = shots[0]
    for (const a of first?.actors || []) put(a.id, a.spot, a.anim)
    return [...map.values()]
  }

  async function showProblemAndGlide(): Promise<void> {
    if (!episode) return
    controlLocked = true
    const card = episode.problem_card || {
      title: episode.title || 'Adventure',
      goal:
        episode.scenes[0]?.goal ||
        episode.goal ||
        episode.intro_text ||
        'Be kind and help!',
    }

    await getOverlay().fadeDip(() => {
      frameStoryStage(true)
    })

    phase = 'problem_card'
    ;(window as unknown as { __storyPhase?: string }).__storyPhase = 'problem_card'
    await getOverlay().showProblemCard(card.title, card.goal)

    lockStoryMotion()
    gameState.setPhase('playing')
    setPhase('playing')
    frameStoryStage(true)
    deps.ui.showHud()
    refreshStoryBanner({
      title: card.title || episode.title,
      goal: card.goal,
      step: 1,
      total: Math.max(1, episode.scenes.length),
    })
  }

  function setPhase(next: RuntimePhase): void {
    phase = next
    ;(window as unknown as { __storyPhase?: string }).__storyPhase = next
  }

  function spotsFromCutscenes(): Map<string, { spot: string; anim?: string }> {
    const map = new Map<string, { spot: string; anim?: string }>()
    const collect = (cut: Cutscene | undefined | null) => {
      for (const shot of cut?.shots || []) {
        for (const a of shot.actors || []) {
          if (!a.id || !a.spot) continue
          if (!map.has(a.id.toLowerCase())) {
            map.set(a.id.toLowerCase(), { spot: a.spot, anim: a.anim })
          }
        }
      }
    }
    collect(episode?.intro_cutscene)
    for (const e of episode?.endings || []) collect(e.outro_cutscene)
    return map
  }

  function sceneCast(scene: EpisodeScene): Array<{
    name?: string
    id?: string
    spot: string
    anim?: string
    animation?: string
    state?: string
    feeling?: string
  }> {
    if (scene.characters?.length) return scene.characters
    const fromShots = spotsFromCutscenes()
    if (episode?.cast?.length) {
      const rows = episode.cast.map((c) => {
        const name = c.name || c.id || 'friend'
        const hit = fromShots.get(name.toLowerCase())
        const spot = c.spot || hit?.spot || 'entrance'
        return {
          name,
          id: c.id || name,
          spot,
          anim: c.anim || hit?.anim,
          feeling: c.feeling,
        }
      })
      return rows
    }
    if (fromShots.size) {
      return [...fromShots.entries()].map(([id, v]) => ({
        name: id,
        id,
        spot: v.spot,
        anim: v.anim,
      }))
    }
    return episode?.characters || []
  }

  function stepKey(si = sceneIndex, sti = stepIndex): string {
    return `${si}:${sti}`
  }

  async function beginScene(index: number): Promise<void> {
    if (!episode) return
    sceneIndex = index
    stepIndex = 0
    stepBusy = false
    for (const k of [...completedStepKeys]) {
      if (k.startsWith(`${index}:`)) completedStepKeys.delete(k)
    }
    clearMarker()
    clearFindVisuals()
    followCharacterId = null
    followDest = null
    talkingCharacterId = null
    awaitingHeroAction = null
    deps.heroActions.setInteractFilter(null)

    const scene = episode.scenes[index]
    if (!scene) {
      await finishWithEnding(null)
      return
    }
    if (scene.is_ending) {
      await finishWithEnding(scene.id)
      return
    }

    const cast = sceneCast(scene)
    const playable = resolvePlayablePlace(scene.place || episode.place, {
      spots: cast.map((c) => c.spot),
      characters: cast.map((c) => ({ id: charName(c), spot: c.spot })),
    })
    const current = deps.worldManager.current?.placeId
    const placeChanged = Boolean(playable && playable !== current)
    if (placeChanged && playable) {
      stagePos = null
      stageLook = null
      deps.ui.showStoryLoading(playable)
      try {
        await deps.goToArea(playable)
      } catch (err) {
        console.warn(`[EpisodePlayer] place "${playable}" failed`, err)
      }
      propsSpawnedFor = null
    }

    const everyone = openingCast()
    if (placeChanged || npcs.size === 0) await spawnCast(everyone.length ? everyone : cast)
    else await spawnCast(everyone.length ? everyone : cast, false)
    for (const actor of npcs.values()) actor.root.visible = true
    const placeNow = deps.worldManager.current?.placeId ?? episode.place
    await spawnEpisodeProps(placeNow)

    frameStoryStage(true)
    lockStoryMotion()
    if (placeChanged) {
      deps.ui.clearCovers()
      deps.ui.hideLoading()
    }
    refreshStoryBanner()

    void runCurrentStep()
  }

  async function runCurrentStep(): Promise<void> {
    if (!episode) return
    const scene = episode.scenes[sceneIndex]
    if (!scene) {
      await finishWithEnding(null)
      return
    }
    const steps = scene.steps ?? []
    if (stepIndex >= steps.length) {
      const nextId = scene.next
      if (nextId && nextId !== 'end') {
        // Ending id?
        const ending = episode.endings?.find((e) => e.id === nextId)
        if (ending) {
          await finishWithEnding(ending.id)
          return
        }
        const idx = episode.scenes.findIndex((s) => s.id === nextId)
        await beginScene(idx >= 0 ? idx : sceneIndex + 1)
      } else if (sceneIndex + 1 < episode.scenes.length) {
        await beginScene(sceneIndex + 1)
      } else {
        await finishWithEnding(chosenEnding)
      }
      return
    }
    await activateStep(steps[stepIndex])
  }

  function completeStep(step: EpisodeStep): void {
    const cur = episode?.scenes[sceneIndex]?.steps?.[stepIndex]
    if (!cur || cur !== step) return
    roamNote = ''
    const key = stepKey()
    if (completedStepKeys.has(key)) return
    completedStepKeys.add(key)
    stepBusy = false
    log('step_done', { step: step.type, target: stepTarget(step) })
    clearMarker()
    awaitingHeroAction = null
    deps.heroActions.setInteractFilter(null)
    getOverlay().hideActionPrompt()
    getOverlay().hideSearch()
    getOverlay().hideActionCards()
    talkingCharacterId = null
    document.body.classList.remove('story-talking')
    sound.play('star', 0.55)
    sound.play('correct', 0.35)
    const player = deps.getPlayer()
    if (player && deps.actionFeedback) {
      deps.actionFeedback.sparkleAt(player.getPosition().clone().add(new THREE.Vector3(0, 0.15, 0)))
    }
    deps.ui.showGoalComplete()
    stepIndex += 1
    void runCurrentStep()
  }

  function readingSeconds(text: string): number {
    const words = text.trim().split(/\s+/).filter(Boolean).length
    // Text-only lines stay up long enough to read the whole sentence.
    return THREE.MathUtils.clamp(1.8 + words * 0.42, 2.6, 9)
  }

  /** One line. Stays up until the voice finishes, or until the sentence can be read. */
  async function playSpokenLine(speaker: string | undefined, text: string): Promise<void> {
    const line = (text || '').replace(/\s*\n\s*/g, ' ').trim()
    if (!line || isStageDirection(line)) return
    const ov = getOverlay()
    deps.ui.hideDialogue()
    lineAdvance = false
    const who = displaySpeaker(speaker)
    warmSpokenLines([{ speaker: who, text: line }])
    const shownAt = performance.now()
    let voiceDone = false
    const hasVoice = ov.showSubtitle(who, line, who, true, () => {
      voiceDone = true
    })
    ov.showTapSkipHint()
    ov.setCutsceneTap(() => {
      lineAdvance = true
    })
    const dur = hasVoice ? voiceSafetySeconds(line) : readingSeconds(line)
    await new Promise<void>((resolve) => {
      const tick = (now: number) => {
        if (lineAdvance || cutsceneSkip) {
          lineAdvance = false
          finish()
          return
        }
        const shown = (now - shownAt) / 1000
        const finished = hasVoice
          ? (voiceDone && shown >= 0.3) || shown >= dur
          : shown >= dur
        if (finished) finish()
        else requestAnimationFrame(tick)
      }
      const finish = () => {
        ov.hideSubtitle()
        if (!cutsceneDrive) ov.setCutsceneTap(null)
        resolve()
      }
      requestAnimationFrame(tick)
    })
  }

  function frameTalk(speakerId: string): void {
    const hero = deps.getPlayer()
    if (!hero) return
    const heroPos = hero.getPosition()
    const npc = getNpc(speakerId)
    talkingCharacterId = npc?.id ?? null
    if (npc) {
      const npcPos = npc.root.position
      npc.root.visible = true
      // Face the hero and keep facing them. A performing cast member turns to its
      // talk partner every frame, so a stale partner from a cutscene would undo a
      // one-off lookAt and the speaker would talk to the wall.
      npc.setTalkPartner(new THREE.Vector3(heroPos.x, npcPos.y, heroPos.z))
      npc.faceSpot(heroPos.x, heroPos.z)
      hero.character.faceDirection(npcPos.x - heroPos.x, npcPos.z - heroPos.z)
      npc.play('talk')
    }
    frameStoryStage(false)
  }

  function clearTalkCamera(): void {
    talkingCharacterId = null
    clearShotOccluderFades()
    frameStoryStage(false)
    lockStoryMotion()
  }

  /** Place Yusuf/Mariyam on free floor inside the story room, near the cast, before the first shot. */
  function placeHeroInStoryZone(): void {
    const hero = deps.getPlayer()
    if (!hero || !episode) return
    const room = storyRoom()
    const cast = castPoints()
    let px = room.cx
    let pz = room.cz
    if (cast.length) {
      px = 0
      pz = 0
      for (const p of cast) {
        px += p.x
        pz += p.z
      }
      px /= cast.length
      pz /= cast.length
    }
    const cleared = floorQuery().freeStand({ x: px, z: pz }, room, cast, Math.max(room.hx, room.hz))
    hero.setPosition(cleared.x, cleared.y, cleared.z)
    hero.markSafe()
    deps.worldManager.occupyStand?.(cleared.x, cleared.z)
    hero.character.faceDirection(px - cleared.x, pz - cleared.z)
  }

  async function playTalkLines(
    character: string,
    lines: Array<{ speaker?: string; text: string; portrait?: string }>,
    inlineChoices?: EpisodeStep['options'],
  ): Promise<void> {
    setPhase('talk')
    controlLocked = true
    gameState.setPhase('dialogue')
    document.body.classList.add('story-talking')
    deps.heroActions.setInteractFilter(null)
    frameTalk(character)

    for (const line of lines) {
      const speaker = (line.speaker || character).trim()
      if (speaker && !/^hero$/i.test(speaker) && !/^narrator$/i.test(speaker)) {
        frameTalk(speaker)
      } else {
        // Keep NPC facing the hero even on hero/narrator lines
        const npc = getNpc(character)
        const hero = deps.getPlayer()
        if (npc && hero) {
          const hp = hero.getPosition()
          npc.setTalkPartner(new THREE.Vector3(hp.x, npc.root.position.y, hp.z))
          npc.faceSpot(hp.x, hp.z)
        }
      }
      await playSpokenLine(speaker, line.text)
    }

    deps.ui.hideDialogue()

    if (inlineChoices?.length) {
      const pick = await runChoiceMoment(
        'What do you say?',
        'Hmm… what should I say?',
        inlineChoices,
      )
      const opt = inlineChoices.find((o) => o.id === pick)
      await playHeroChoiceAction(opt)
      if (opt) {
        applyChoiceScore(opt)
        if (opt.ending) chosenEnding = opt.ending
        if (opt.response) await playSpokenLine('narrator', opt.response)
        if (opt.next && opt.next !== 'end') {
          clearTalkCamera()
          document.body.classList.remove('story-talking')
          lockStoryMotion()
          gameState.setPhase('playing')
          setPhase('playing')
          const ending = episode?.endings?.find((e) => e.id === opt.next)
          if (ending) {
            settleAfterChoice(true)
            await finishWithEnding(ending.id)
            return
          }
          const idx = episode?.scenes.findIndex((s) => s.id === opt.next) ?? -1
          if (idx >= 0) {
            settleAfterChoice(false)
            await beginScene(idx)
            return
          }
        }
      }
      settleAfterChoice(Boolean(opt?.ending || opt?.next === 'end'))
      if (opt?.ending || opt?.next === 'end') {
        await finishWithEnding(opt.ending || chosenEnding)
        return
      }
    }

    clearTalkCamera()
    document.body.classList.remove('story-talking')
    lockStoryMotion()
    gameState.setPhase('playing')
    setPhase('playing')
  }

  function setSceneBlur(on: boolean): void {
    const canvas = document.querySelector('canvas')
    if (!(canvas instanceof HTMLCanvasElement)) return
    canvas.style.transition = 'filter .7s ease'
    canvas.style.filter = on ? 'blur(2.5px)' : ''
  }

  function restoreChoiceFov(): void {
    deps.camera.camera.fov = choiceFov
    deps.camera.camera.updateProjectionMatrix()
  }

  async function zoomOnHero(seconds: number): Promise<void> {
    const cam = deps.camera
    const hero = deps.getPlayer()
    if (!hero) return
    const fromPos = cam.camera.position.clone()
    const dir = new THREE.Vector3()
    cam.camera.getWorldDirection(dir)
    const fromLook = fromPos.clone().addScaledVector(dir, 3.2)
    const yaw = hero.character.root.rotation.y
    const face = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw))
    const feet = hero.getPosition().clone()
    const height = hero.character.targetHeight || 1.25
    const toLook = feet.clone()
    toLook.y += height * 0.72
    const toPos = feet.clone().addScaledVector(face, 1.85)
    toPos.y += height * 0.7
    const start = performance.now()
    choiceFov = cam.camera.fov
    await new Promise<void>((resolve) => {
      const tick = () => {
        const u = Math.min(1, (performance.now() - start) / (seconds * 1000))
        const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2
        cam.setWorldPose(
          fromPos.clone().lerp(toPos, e * 0.85),
          fromLook.clone().lerp(toLook, e),
        )
        cam.camera.fov = choiceFov - e * 7
        cam.camera.updateProjectionMatrix()
        if (u < 1) requestAnimationFrame(tick)
        else resolve()
      }
      requestAnimationFrame(tick)
    })
  }

  function choiceAction(
    label: string,
    points?: number,
  ): 'sit' | 'wave' | 'jump' | 'talk' | 'idle' | HeroStoryEmotion {
    const s = label.toLowerCase()
    if (/jump/.test(s)) return 'jump'
    if (/\bsit\b/.test(s)) return 'sit'
    if (/cry|sad|sorry|apolog/.test(s)) return 'cry'
    if (/angry|shout|yell|blame/.test(s)) return 'angry'
    if (/think|wonder|hmm/.test(s)) return 'thinking'
    if (/laugh|happy|share|help|give|kind|hug/.test(s)) return 'happy'
    if (/talk|tell|say|honest|truth|ask/.test(s)) return 'talk'
    if (/wave|hello/.test(s)) return 'wave'
    if ((points ?? 0) > 0) return 'happy'
    return 'talk'
  }

  async function playHeroChoiceAction(
    opt: { label: string; id: string; points?: number } | undefined,
  ): Promise<void> {
    const hero = deps.getPlayer()
    if (!hero || !opt) return
    setSceneBlur(false)
    hero.character.playAction(choiceAction(`${opt.id} ${opt.label}`, opt.points))
    await new Promise((resolve) => window.setTimeout(resolve, 1000))
  }

  function settleAfterChoice(toCutscene: boolean): void {
    setSceneBlur(false)
    restoreChoiceFov()
    getOverlay().setLetterbox(false)
    for (const actor of npcs.values()) actor.setPerforming(false)
    if (!toCutscene) {
      clearShotOccluderFades()
      frameStoryStage(true)
      lockStoryMotion()
    }
  }

  async function runChoiceMoment(
    cardPrompt: string,
    think: string,
    options: Array<{ id: string; label: string; icon?: string }>,
  ): Promise<string> {
    const ov = getOverlay()
    setPhase('choice')
    controlLocked = true
    gameState.setPhase('choice')
    const hero = deps.getPlayer()
    hero?.setMovementLocked(true)
    hero?.clearNavigateTarget()
    for (const actor of npcs.values()) actor.setPerforming(true)
    setSceneBlur(true)
    ov.setLetterbox(true)
    hero?.character.playEmotion('thinking')
    let skipThink = false
    warmSpokenLines([{ speaker: heroDisplayName(), text: think }])
    ov.showSubtitle(heroDisplayName(), think, heroDisplayName(), true)
    ov.showTapSkipHint()
    ov.setCutsceneTap(() => {
      skipThink = true
    })
    await zoomOnHero(1.2)
    const started = performance.now()
    const quiet = readingSeconds(think)
    await new Promise<void>((resolve) => {
      const tick = (now: number) => {
        if (skipThink || (now - started) / 1000 >= quiet) resolve()
        else requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    ov.hideSubtitle()
    ov.setCutsceneTap(null)
    return ov.showBigChoices(cardPrompt, options)
  }

  function arriveAndAct(step: EpisodeStep): void {
    if (stepBusy || completedStepKeys.has(stepKey())) return
    if (episode?.scenes[sceneIndex]?.steps?.[stepIndex] !== step) return
    walkingToGoal = false
    walkDest = null
    walkPath = []
    walkPathIndex = 0
    walkRescue = 'none'
    setHeroFade(1)
    const hero = deps.getPlayer()
    hero?.clearNavigateTarget()
    hero?.setMovementLocked(true)
    const t = step.type
    if (step.lesson && t !== 'talk' && t !== 'find' && t !== 'inspect') {
      // A hands-on lesson step from the writers' room: arriving and doing it is enough.
      stepBusy = true
      void finishLessonStep(step)
      return
    }
    if (t === 'go_to' || t === 'follow') {
      followCharacterId = null
      followDest = null
      sound.play('chime', 0.4)
      completeStep(step)
      return
    }
    if (t === 'talk') {
      startTalkStep(step)
      return
    }
    if (t === 'find') {
      const hide =
        hideSpots.find((h) => !h.searched && marker && h.pos.distanceTo(marker.position) < 1.4) ||
        hideSpots.find((h) => !h.searched)
      if (hide) void searchNearHide(step, hide)
      return
    }
    if (t === 'wave') {
      hero?.character.playAction('wave')
      completeStep(step)
      return
    }
    if (t === 'jump') {
      hero?.character.playAction('jump')
      completeStep(step)
      return
    }
    if (t === 'inspect' || t === 'spot_the_problem') {
      stepBusy = true
      void (async () => {
        const text = step.reveal_text || step.text || step.hint || 'You take a closer look.'
        await playSpokenLine('narrator', text)
        gameState.setPhase('playing')
        lockStoryMotion()
        completeStep(step)
      })()
      return
    }
    if (t === 'sit' || t === 'stand' || t === 'stand_up') {
      deps.heroActions.tryInteract()
      return
    }
    const evType = t === 'give_item' ? 'give' : t === 'place' ? 'put_down' : t
    onHeroAction({
      type: evType as HeroActionEvent['type'],
      item: step.item,
      characterId: stepCharacter(step),
      spot: step.spot || step.at,
    })
  }

  function setHeroFade(alpha: number): void {
    const root = deps.getPlayer()?.character.root
    if (!root) return
    if (alpha >= 0.99) {
      for (const rec of fadedHeroMats) rec.mesh.material = rec.orig
      fadedHeroMats.length = 0
      return
    }
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return
      let rec = fadedHeroMats.find((item) => item.mesh === obj)
      if (!rec) {
        rec = { mesh: obj, orig: obj.material }
        fadedHeroMats.push(rec)
        const list = Array.isArray(obj.material) ? obj.material : [obj.material]
        const clones = list.map((m) => m.clone())
        obj.material = Array.isArray(obj.material) ? clones : clones[0]
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const m of mats) {
        if (!('opacity' in m)) continue
        const mat = m as THREE.Material & { opacity: number; transparent: boolean; depthWrite: boolean }
        mat.transparent = true
        mat.depthWrite = alpha > 0.85
        mat.opacity = alpha
        mat.needsUpdate = true
      }
    })
  }

  /** Step along the floor path. A blocked step does not push the hero through a wall. */
  function stepHeroAlongPath(player: NonNullable<ReturnType<EpisodePlayerDeps['getPlayer']>>, dt: number): void {
    const floorY = deps.worldManager.floorY
    let px = player.getPosition().x
    let pz = player.getPosition().z
    let left = 1.5 * dt
    player.setScriptedWalk(walkPathIndex < walkPath.length ? 1.5 : 0)
    while (left > 0.0001 && walkPathIndex < walkPath.length) {
      const wp = walkPath[walkPathIndex]
      const dx = wp.x - px
      const dz = wp.z - pz
      const d = Math.hypot(dx, dz)
      if (d < 0.12) {
        walkPathIndex++
        continue
      }
      const step = Math.min(left, d)
      const nx = px + (dx / d) * step
      const nz = pz + (dz / d) * step
      // The path was planned around furniture already; just follow it.
      player.setPosition(nx, floorY, nz)
      player.character.faceDirection(dx, dz)
      player.clearNavigateTarget()
      px = nx
      pz = nz
      left -= step
    }
  }

  /** Test hook: why a story walk fell back to a fade. */
  function walkLog(reason: string, dist: number): void {
    const w = window as unknown as { __walkLog?: string[] }
    ;(w.__walkLog ||= []).push(`${reason}:${dist.toFixed(2)}`)
  }

  let walkProgressAt = 0
  let walkSimT = 0
  let walkBestDist = Infinity

  /** Metres left along the planned path. */
  function walkPathLength(player: NonNullable<ReturnType<EpisodePlayerDeps['getPlayer']>>): number {
    const p = player.getPosition()
    let len = 0
    let px = p.x
    let pz = p.z
    for (let i = walkPathIndex; i < walkPath.length; i++) {
      len += Math.hypot(walkPath[i].x - px, walkPath[i].z - pz)
      px = walkPath[i].x
      pz = walkPath[i].z
    }
    return len
  }

  function beginGoalWalk(step: EpisodeStep): void {
    const hero = deps.getPlayer()
    const goal = marker?.position
    if (!hero || !goal || stepBusy || walkRescue !== 'none') return
    const room = storyRoom()
    const pos = hero.getPosition()
    let destX = goal.x
    let destZ = goal.z
    const beside =
      step.type === 'talk' ||
      step.type === 'wave' ||
      step.type === 'give' ||
      step.type === 'give_item' ||
      [...npcs.values()].some((n) => Math.hypot(n.root.position.x - goal.x, n.root.position.z - goal.z) < 1.2)
    if (beside) {
      const dx = pos.x - goal.x
      const dz = pos.z - goal.z
      const len = Math.hypot(dx, dz) || 1
      destX = goal.x + (dx / len) * 0.95
      destZ = goal.z + (dz / len) * 0.95
    }
    const cleared = floorQuery().freeStand({ x: destX, z: destZ }, room, [], 1.6)
    const dest = new THREE.Vector3(cleared.x, cleared.y, cleared.z)
    if (Math.hypot(pos.x - dest.x, pos.z - dest.z) < 0.75) {
      arriveAndAct(step)
      return
    }
    let path = floorQuery().findPath({ x: pos.x, z: pos.z }, { x: dest.x, z: dest.z })
    // No route to that exact point: try free floor around it before any fade.
    if (!path.length) {
      outer: for (const r of [0.6, 1.0, 1.4]) {
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2
          const x = dest.x + Math.sin(a) * r
          const z = dest.z + Math.cos(a) * r
          if (floorQuery().blocked(x, z)) continue
          const alt = floorQuery().findPath({ x: pos.x, z: pos.z }, { x, z })
          if (alt.length) {
            path = alt
            dest.set(x, dest.y, z)
            break outer
          }
        }
      }
    }
    if (!path.length) {
      // Still no route (tight desks): walk straight there rather than vanish.
      walkLog('nopath', Math.hypot(pos.x - dest.x, pos.z - dest.z))
      path = [{ x: dest.x, y: dest.y, z: dest.z }]
    }
    walkingToGoal = true
    walkDest = dest
    walkPath = path
    walkPathIndex = 0
    walkProgressAt = 0
    walkSimT = 0
    walkBestDist = Infinity
    walkRescue = 'none'
    walkRescueT = 0
    hero.setMovementLocked(true)
    hero.clearNavigateTarget()
    if (!path.length) {
      walkRescue = 'out'
      walkRescueT = 0
    }
  }

  function tapGoal(x: number, y: number, z: number): boolean {
    void y
    if (!active || cutsceneDrive) return false
    if (!canRoam()) return true
    const hero = deps.getPlayer()
    if (!hero) return true
    const room = stageRoom ?? storyRoom()
    const margin = 0.45
    const cx = THREE.MathUtils.clamp(x, room.cx - room.hx + margin, room.cx + room.hx - margin)
    const cz = THREE.MathUtils.clamp(z, room.cz - room.hz + margin, room.cz + room.hz - margin)
    const foot = nearestOpenFloor(cx, cz)
    hero.setMovementLocked(false)
    hero.setNavigateTarget(foot.x, deps.worldManager.floorY, foot.z)
    return true
  }

  async function activateStep(step: EpisodeStep): Promise<void> {
    if (!episode) return
    if (completedStepKeys.has(stepKey())) {
      stepIndex += 1
      void runCurrentStep()
      return
    }
    const placeId = deps.worldManager.current?.placeId ?? episode.place
    clearMarker()
    clearFindVisuals()
    awaitingHeroAction = null
    followCharacterId = null
    stepBusy = false
    deps.heroActions.setInteractFilter(null)
    getOverlay().hideActionPrompt()
    getOverlay().hideActionCards()
    cardsToken += 1
    setPhase('playing')
    refreshStoryBanner()

    switch (step.type) {
      case 'go_to': {
        const spot = resolveSpot(placeId, step.spot || step.at || stepTarget(step) || 'table')
        if (spot) {
          showMarkerAt(spot)
        } else {
          completeStep(step)
        }
        break
      }
      case 'talk': {
        const charId = stepCharacter(step) || 'friend'
        showMarkerOnCharacter(charId)
        deps.heroActions.setInteractFilter({ action: 'talk', characterId: charId })
        awaitingHeroAction = step
        break
      }
      case 'find': {
        setPhase('find')
        await setupFind(step, placeId)
        break
      }
      case 'inspect': {
        const targetName = step.object || step.spot || step.at || stepTarget(step) || 'table'
        const prop = storyProps?.get(targetName)
        if (prop) {
          showMarkerAt({
            x: prop.mesh.position.x,
            y: prop.mesh.position.y,
            z: prop.mesh.position.z,
          })
          awaitingHeroAction = step
          deps.heroActions.setInteractFilter({
            action: 'inspect',
            spot: prop.at,
          })
          break
        }
        const spot = resolveSpot(placeId, targetName)
        if (spot) {
          showMarkerAt(spot)
          awaitingHeroAction = step
        } else {
          completeStep(step)
        }
        break
      }
      case 'activity': {
        const fid = step.feature || step.feature_id || step.activity || ''
        await runStoryFeature(fid, step as unknown as Record<string, unknown>)
        completeStep(step)
        break
      }
      case 'sit':
      case 'stand':
      case 'stand_up':
      case 'jump':
      case 'wave':
      case 'give':
      case 'give_item':
      case 'pick_up':
      case 'place':
      case 'put_down': {
        if (step.type === 'pick_up' && isPencilSearch(step)) {
          clearMarker()
          awaitingHeroAction = null
          getOverlay().hideActionPrompt()
          break
        }
        const charId = stepCharacter(step)
        const spotName = step.spot || step.at || (!charId ? stepTarget(step) : undefined)
        const itemId = step.item
        if (step.type === 'place' || step.type === 'put_down') {
          if (spotName) {
            const spot = resolveSpot(placeId, spotName)
            if (spot) showMarkerAt(spot)
          }
        } else if (itemId && storyProps?.get(itemId)) {
          const sp = storyProps.get(itemId)!
          if (step.type === 'pick_up' && !sp.revealed && sp.hiddenIn) {
            storyProps.reveal(itemId)
          }
          showMarkerAt({
            x: sp.mesh.position.x,
            y: sp.mesh.position.y,
            z: sp.mesh.position.z,
          })
        } else if (
          charId &&
          (step.type === 'wave' || step.type === 'give' || step.type === 'give_item')
        ) {
          showMarkerOnCharacter(charId)
        } else if (spotName) {
          const spot = resolveSpot(placeId, spotName)
          if (spot) showMarkerAt(spot)
        }
        const labels: Record<string, string> = {
          sit: 'Sit (E)',
          stand: 'Stand up (E)',
          stand_up: 'Stand up (E)',
          jump: 'Jump (Space)',
          wave: 'Wave (Q)',
          give: 'Give the item (E)',
          give_item: 'Give the item (E)',
          pick_up: 'Pick it up (E)',
          place: 'Place it here (E)',
          put_down: 'Put it down (E)',
        }
        awaitingHeroAction = step
        sitHoldStep = null
        sitHoldUntil = 0
        const action =
          step.type === 'stand'
            ? 'stand_up'
            : step.type === 'give_item'
              ? 'give'
              : step.type === 'place'
                ? 'put_down'
                : step.type
        if (step.type === 'wave' || step.type === 'jump') {
          deps.heroActions.setInteractFilter(null)
          // Put the person we're waving to on camera so the room doesn't look empty.
          if (charId) {
            showMarkerOnCharacter(charId)
            frameTalk(charId)
          }
          getOverlay().showActionPrompt(labels[step.type] || step.type, () => {
            if (step.type === 'wave') {
              deps.heroActions.tryWave()
              if (awaitingHeroAction === step && !stepBusy) {
                points += step.points ?? 3
                completeStep(step)
              }
            } else {
              deps.heroActions.tryJump()
              if (awaitingHeroAction === step && !stepBusy) {
                points += step.points ?? 3
                completeStep(step)
              }
            }
          })
        } else {
          deps.heroActions.setInteractFilter({
            action,
            spot: spotName,
            characterId:
              step.type === 'place' || step.type === 'put_down' ? undefined : charId,
          })
          getOverlay().showActionPrompt(labels[step.type] || step.type, () => {
            deps.heroActions.tryInteract()
          })
        }
        break
      }
      case 'follow': {
        const charId = stepCharacter(step) || 'Bilal'
        followCharacterId = charId
        const spot = resolveSpot(placeId, step.spot || step.at || 'door')
        const npc = getNpc(charId)
        if (spot) {
          followDest = new THREE.Vector3(spot.x, spot.y, spot.z)
          showMarkerAt(spot)
          npc?.walkTo({ x: spot.x, y: spot.y, z: spot.z })
        } else {
          npc?.setBehavior({ kind: 'follow' })
          window.setTimeout(() => {
            if (followCharacterId === charId) {
              followCharacterId = null
              completeStep(step)
            }
          }, 7000)
        }
        break
      }
      case 'choice': {
        await offerSceneMenu(step)
        if (!isCurrentStep(step)) break
        const prompt = step.prompt || step.text || 'What will you do?'
        const think =
          step.text && step.text !== prompt ? step.text : 'Hmm… what should I do?'
        const options = step.options || []
        const pick = await runChoiceMoment(prompt, think, options)
        const opt = options.find((o) => o.id === pick)
        await playHeroChoiceAction(opt)
        log('choice_made', { choice_id: pick, step: 'choice' })
        if (opt) {
          if (opt.set) {
            for (const [k, v] of Object.entries(opt.set)) {
              valueScores[k] = (valueScores[k] || 0) + Number(v || 0)
            }
            log('value_set', { choice_id: pick, detail: JSON.stringify(valueScores) })
          }
          applyChoiceScore(opt)
          if (opt.ending) chosenEnding = opt.ending
          if (opt.response) await playSpokenLine('narrator', opt.response)
          lockStoryMotion()
          gameState.setPhase('playing')
          setPhase('playing')
          const nextId = opt.next
          if (!nextId || nextId === 'end') {
            settleAfterChoice(true)
            await finishWithEnding(opt.ending || chosenEnding)
            return
          }
          const ending = episode.endings?.find((e) => e.id === nextId)
          if (ending || /^end_/i.test(nextId)) {
            settleAfterChoice(true)
            await finishWithEnding(ending?.id || nextId)
            return
          }
          const idx = episode.scenes.findIndex((s) => s.id === nextId)
          if (idx >= 0) {
            settleAfterChoice(false)
            await beginScene(idx)
            return
          }
          settleAfterChoice(true)
          await finishWithEnding(opt.ending || chosenEnding || nextId)
          return
        }
        settleAfterChoice(false)
        lockStoryMotion()
        gameState.setPhase('playing')
        setPhase('playing')
        completeStep(step)
        break
      }
      case 'narrate': {
        const who = displaySpeaker(step.speaker)
        gameState.setPhase('dialogue')
        await playSpokenLine(who, step.text || '')
        gameState.setPhase('playing')
        completeStep(step)
        break
      }
      case 'spot_the_problem': {
        // Treat as find/inspect hybrid for v2 compatibility inside v3
        const spot = resolveSpot(placeId, stepTarget(step) || 'table')
        if (spot) {
          showMarkerAt(spot)
          awaitingHeroAction = { ...step, type: 'inspect' }
        } else completeStep(step)
        break
      }
      default:
        completeStep(step)
    }
    if (CARD_STEP_TYPES.has(step.type) && isCurrentStep(step) && !stepBusy) {
      void offerStepCards(step)
    }
  }

  function showMarkerOnCharacter(characterId: string): void {
    // Never put the goal star on the playable heroes
    if (/^(hero|yusuf|mariyam)$/i.test(String(characterId || '').trim())) {
      clearMarker()
      return
    }
    const npc = getNpc(characterId)
    if (!npc) {
      clearMarker()
      return
    }
    const p = npc.root.position
    showMarkerAt({ x: p.x, y: p.y, z: p.z }, 2.35)
  }

  async function setupFind(step: EpisodeStep, placeId: string): Promise<void> {
    clearFindVisuals()
    await loadPropsCatalog()
    const spots = step.spots?.length
      ? step.spots
      : ([step.spot, step.at, step.correct, step.target].filter(Boolean) as string[])
    const correct = step.correct || spots[spots.length - 1] || ''
    const clues = new Set([
      ...(step.clue_spots || []).map((s) => s.toLowerCase()),
      ...Object.keys(step.clue_texts || {}),
    ])
    const findLabel = itemDisplayName(step.item)
    // Banner keeps the story goal; find uses readable prop name (never raw ids)
    refreshStoryBanner()
    void findLabel

    for (const name of spots) {
      const resolved = resolveSpot(placeId, name)
      if (!resolved) continue
      const isCorrect = name.toLowerCase() === correct.toLowerCase()
      const isClue = clues.has(name.toLowerCase())
      // Soft sparkle always visible so the child knows where to look
      const geo = new THREE.SphereGeometry(0.22, 12, 12)
      const mat = new THREE.MeshBasicMaterial({
        color: isClue ? 0xfff59d : 0x80deea,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.set(resolved.x, resolved.y + 0.45, resolved.z)
      mesh.name = `find-hide-${name}`
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.18, 0.32, 20),
        new THREE.MeshBasicMaterial({
          color: 0xe1f5fe,
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      )
      ring.rotation.x = -Math.PI / 2
      ring.position.y = -0.35
      mesh.add(ring)
      deps.scene.add(mesh)
      hideSpots.push({
        name,
        pos: new THREE.Vector3(resolved.x, resolved.y, resolved.z),
        mesh,
        isCorrect,
        isClue,
        searched: false,
      })
    }

    // Never leave the child stuck with nowhere to search
    if (!hideSpots.length) {
      const fallbackNames = ['desk_row_2', 'desk_row_4', 'teacher_desk', 'board_front', 'table']
      for (const name of fallbackNames) {
        const resolved = resolveSpot(placeId, name)
        if (!resolved) continue
        const geo = new THREE.SphereGeometry(0.22, 12, 12)
        const mat = new THREE.MeshBasicMaterial({
          color: 0x80deea,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
        })
        const mesh = new THREE.Mesh(geo, mat)
        mesh.position.set(resolved.x, resolved.y + 0.45, resolved.z)
        deps.scene.add(mesh)
        hideSpots.push({
          name,
          pos: new THREE.Vector3(resolved.x, resolved.y, resolved.z),
          mesh,
          isCorrect: name === fallbackNames[fallbackNames.length - 1] || name === correct,
          isClue: false,
          searched: false,
        })
      }
    }

    // Star marks the search area (first unsearched spot), never the hero
    const first = hideSpots.find((h) => !h.searched) || hideSpots[0]
    if (first) showMarkerAt({ x: first.pos.x, y: first.pos.y, z: first.pos.z }, 1.8)

    awaitingHeroAction = step
  }

  async function searchNearHide(step: EpisodeStep, hide: HideSpot): Promise<void> {
    if (hide.searched) return
    hide.searched = true
    searchingHide = true
    try {
      await searchHideInner(step, hide)
    } finally {
      searchingHide = false
    }
  }

  async function searchHideInner(step: EpisodeStep, hide: HideSpot): Promise<void> {
    getOverlay().hideSearch()
    const clueForSpot =
      step.clue_texts?.[hide.name.toLowerCase()] ||
      (hide.isClue ? step.clue_text : undefined)
    if (!hide.isCorrect && clueForSpot) {
      await getOverlay().showClue(clueForSpot)
      for (const n of npcs.values()) n.react('surprised')
      return
    }
    if (hide.isCorrect) {
      // Prefer real story prop mesh if present
      let revealed: THREE.Object3D | null = null
      if (step.item && storyProps) {
        revealed = storyProps.reveal(step.item)
        if (revealed) {
          revealed.position.copy(hide.pos)
          revealed.position.y += 0.25
          findItemMesh = revealed
          revealMesh = revealed
        }
      }
      if (!revealed) {
        const item = new THREE.Mesh(
          new THREE.CylinderGeometry(0.04, 0.04, 0.55, 8),
          new THREE.MeshStandardMaterial({ color: 0xffeb3b, roughness: 0.35 }),
        )
        item.position.copy(hide.pos)
        item.position.y += 0.2
        item.rotation.z = Math.PI / 2
        item.name = 'find-reveal-item'
        deps.scene.add(item)
        findItemMesh = item
        revealMesh = item
      }
      revealAnimT = 0
      sound.play('reward')
      for (const n of npcs.values()) n.react('laugh')
      deps.actionFeedback?.sparkleAt(hide.pos.clone().add(new THREE.Vector3(0, 0.5, 0)))
      if (step.item) deps.heroActions.setCarriedItem(step.item)
      stepBusy = true // found it: no more cards while the reveal plays
      window.setTimeout(() => {
        clearFindVisuals()
        completeStep(step)
      }, 1200)
      return
    }
    await getOverlay().showClue(clueForSpot || 'Nothing here… try another spot.')
    for (const n of npcs.values()) {
      if (Math.random() < 0.5) n.react('sad')
    }
    const nextSpot = hideSpots.find((h) => !h.searched)
    if (nextSpot) showMarkerAt({ x: nextSpot.pos.x, y: nextSpot.pos.y, z: nextSpot.pos.z }, 1.8)
  }

  function startTalkStep(step: EpisodeStep, characterId?: string): void {
    if (stepBusy || completedStepKeys.has(stepKey())) return
    if (episode?.scenes[sceneIndex]?.steps?.[stepIndex] !== step) return
    stepBusy = true
    awaitingHeroAction = null
    deps.heroActions.setInteractFilter(null)
    const charId = stepCharacter(step) || characterId || 'friend'
    const lines =
      step.lines?.length
        ? step.lines
        : [{ speaker: charId, text: step.text || 'Assalamu alaikum!' }]
    void (async () => {
      await playTalkLines(charId, lines, step.options)
      if (step.say_options?.length && isCurrentStep(step)) {
        await runSayOptions(step, charId)
      }
      if (isCurrentStep(step)) completeStep(step)
    })()
  }

  // ---------------------------------------------------------------------------
  // Action cards: clear options instead of "Talk (E)", the star and the hand.
  // The hero walks there by himself after the child taps a card.
  // ---------------------------------------------------------------------------

  function isCurrentStep(step: EpisodeStep): boolean {
    return Boolean(active && episode?.scenes[sceneIndex]?.steps?.[stepIndex] === step && !completedStepKeys.has(stepKey()))
  }

  function castDisplay(id: string | undefined): string {
    const raw = String(id || '').trim()
    if (!raw) return 'your friend'
    if (/^(hero|yusuf|mariyam)$/i.test(raw)) return heroDisplayName()
    const hit = episode?.cast?.find(
      (c) => String(c.id || '').toLowerCase() === raw.toLowerCase() || String(c.name || '').toLowerCase() === raw.toLowerCase(),
    )
    const name = hit ? charName(hit) : raw.replace(/[_-]+/g, ' ')
    return name.replace(/\b\w/g, (c) => c.toUpperCase())
  }

  function spotDisplay(name: string | undefined): string {
    const raw = String(name || '').trim()
    if (!raw) return 'that spot'
    if (storyProps?.get(raw) || episode?.props?.some((p) => p.id === raw)) return itemDisplayName(raw)
    const low = raw.toLowerCase()
    const row = low.match(/^desk[_-]?row[_-]?(\d+)$/)
    if (row) return `desks in row ${row[1]}`
    const named: Record<string, string> = {
      teacher_desk: "teacher's desk",
      board_front: 'board',
      board: 'board',
      sofa: 'sofa',
      tv: 'TV',
    }
    if (named[low]) return named[low]
    return raw.replace(/[_-]+/g, ' ').trim()
  }

  /** A camera note such as "Yusuf sits beside Grandpa and says, '...'" is not the task. */
  function taskPrompt(goal: string | undefined): string {
    const line = (goal || '').replace(/\s+/g, ' ').trim()
    if (!line || isStageDirection(line)) {
      const quoted = line.match(/[“"]([^”"]{4,})[”"]/)
      if (quoted) return quoted[1].trim()
      return 'What will you do?'
    }
    return line
  }

  function mainCardFor(step: EpisodeStep): { label: string; icon: string } | null {
    const who = castDisplay(stepCharacter(step))
    const where = spotDisplay(step.object || step.spot || step.at || stepTarget(step))
    switch (step.type) {
      case 'talk':
        return { label: `Go to ${who} and talk`, icon: '💬' }
      case 'inspect':
      case 'spot_the_problem':
        return { label: `Look at the ${where}`, icon: '🔍' }
      case 'go_to':
        return { label: `Go to the ${where}`, icon: '🚶' }
      case 'sit':
        return { label: 'Sit down', icon: '🪑' }
      case 'stand':
      case 'stand_up':
        return { label: 'Stand up', icon: '🧍' }
      case 'pick_up':
        return { label: `Pick up ${itemDisplayName(step.item)}`, icon: '✋' }
      case 'place':
      case 'put_down':
        return { label: `Put it on the ${where}`, icon: '📥' }
      case 'give':
      case 'give_item':
        return { label: `Give it to ${who}`, icon: '🎁' }
      case 'wave':
        return { label: stepCharacter(step) ? `Wave to ${who}` : 'Wave', icon: '👋' }
      case 'jump':
        return { label: 'Jump', icon: '🦘' }
      default:
        return null
    }
  }

  function waitForStepIdle(step: EpisodeStep, maxMs = 6000): Promise<void> {
    const started = performance.now()
    return new Promise((resolve) => {
      const check = () => {
        const idle =
          !walkingToGoal &&
          walkRescue === 'none' &&
          !stepBusy &&
          !searchingHide &&
          sitHoldStep !== step
        if (!isCurrentStep(step) || idle || performance.now() - started > maxMs) {
          resolve()
          return
        }
        window.setTimeout(check, 150)
      }
      window.setTimeout(check, 150)
    })
  }

  function waitUntilNear(distance: () => number, close: number, step: EpisodeStep): Promise<void> {
    return new Promise((resolve) => {
      const tick = () => {
        if (!isCurrentStep(step) || distance() <= close) {
          resolve()
          return
        }
        window.setTimeout(tick, 200)
      }
      tick()
    })
  }

  function isPencilSearch(step: EpisodeStep): boolean {
    if (step.type !== 'pick_up') return false
    return /pencil|classroom|glowing|floor/i.test(`${step.hint || ''} ${step.item || ''}`)
  }

  function pencilSpot(step: EpisodeStep): { x: number; y: number; z: number } | null {
    const itemId = step.item || 'shamma_pencil'
    const placeId = deps.worldManager.current?.placeId ?? episode?.place ?? 'school'
    const fallback = resolveSpot(placeId, step.spot || 'desk_row_4')
    const prop = storyProps?.get(itemId)
    const marked = pencilBeacon?.position
    if (marked) return { x: marked.x, y: marked.y, z: marked.z }
    if (prop) return { x: prop.mesh.position.x, y: prop.mesh.position.y, z: prop.mesh.position.z }
    return fallback
  }

  async function offerClassroomPickup(step: EpisodeStep): Promise<void> {
    clearMarker()
    showPencilBeacon(true)
    getOverlay().hideActionPrompt()
    const spot = pencilSpot(step)
    if (spot) showMarkerAt(spot, 2.35)
    setPhase('playing')
    gameState.setPhase('playing')
    stepBusy = false
    lockStoryMotion()
    deps.ui.showHud()
    roamNote = 'Tap Go to the pencil.'
    refreshStoryBanner()
    const go = await getOverlay().showActionCards('The pencil is on the classroom floor.', [
      { id: 'go', label: 'Go to the pencil', icon: '🚶' },
    ])
    if (go !== 'go' || !isCurrentStep(step)) return
    const hero = deps.getPlayer()
    const walkTo = pencilSpot(step)
    if (hero && walkTo) {
      if (marker) beginGoalWalk(step)
      if (!walkingToGoal) {
        hero.setMovementLocked(false)
        hero.setNavigateTarget(walkTo.x, deps.worldManager.floorY, walkTo.z)
      }
    }
    const itemId = step.item || 'shamma_pencil'
    let lastDist = 999
    let lastMove = performance.now()
    await waitUntilNear(() => {
      const pos = deps.getPlayer()?.getPosition()
      const target = pencilSpot(step)
      if (!pos || !target) return 999
      const dist = Math.hypot(pos.x - target.x, pos.z - target.z)
      if (dist < lastDist - 0.08) {
        lastDist = dist
        lastMove = performance.now()
      }
      // Desks can block a straight walk. Step Yusuf beside the pencil so the next action can happen.
      if (performance.now() - lastMove > 2200) {
        deps.getPlayer()?.setPosition(target.x, deps.worldManager.floorY, target.z + 0.7)
        return 0
      }
      return dist
    }, 1.35, step)
    if (!isCurrentStep(step)) return
    deps.getPlayer()?.clearNavigateTarget()
    roamNote = ''
    refreshStoryBanner()
    syncRoamBanner()
    getOverlay().hideActionPrompt()
    const pick = await getOverlay().showActionCards('', [
      { id: 'pick', label: 'Pick up the pencil', icon: '✋' },
    ])
    if (pick !== 'pick' || !isCurrentStep(step)) return
    const prop = storyProps?.get(itemId)
    if (prop) {
      if (!prop.revealed) storyProps?.reveal(itemId)
      holdPencilInHand(prop.mesh)
    }
    deps.heroActions.setCarriedItem(itemId)
    clearPencilBeacon()
    sound.play('reward')
    roamNote = ''
    await playSpokenLine('hero', 'The pink pencil. It was right here, next to Bilal’s bag.')
    gameState.setPhase('playing')
    if (isCurrentStep(step)) completeStep(step)
  }

  async function offerTalkAfterWalk(step: EpisodeStep): Promise<void> {
    const who = castDisplay(stepCharacter(step))
    const id = stepCharacter(step) || ''
    roamNote = ''
    refreshStoryBanner()
    const pick = await getOverlay().showActionCards('What will you do?', [
      { id: 'main', label: `Talk to ${who}`, icon: '💬' },
    ])
    if (pick !== 'main' || !isCurrentStep(step)) return
    const npc = getNpc(id)
    if (!npc) {
      startTalkStep(step)
      return
    }
    const gap = () => {
      const hero = deps.getPlayer()?.getPosition()
      if (!hero) return 999
      const p = npc.root.position
      return Math.hypot(hero.x - p.x, hero.z - p.z)
    }
    if (gap() > 1.35) {
      roamNote = `Drag the yellow circle to go to ${who}`
      refreshStoryBanner()
      showMarkerOnCharacter(id)
      await waitUntilNear(gap, 1.35, step)
      if (!isCurrentStep(step)) return
    }
    clearMarker()
    roamNote = ''
    const talk = await getOverlay().showActionCards('', [{ id: 'talk', label: 'Talk', icon: '💬' }])
    if (talk !== 'talk' || !isCurrentStep(step)) return
    startTalkStep(step)
  }

  async function offerStepCards(step: EpisodeStep): Promise<void> {
    if (step.type === 'pick_up' && isPencilSearch(step)) {
      await offerClassroomPickup(step)
      return
    }
    if (step.type === 'talk') {
      await offerTalkAfterWalk(step)
      return
    }
    const scene = episode?.scenes[sceneIndex]
    const extrasUsed = usedSceneActions
    const token = cardsToken
    let tries = 0
    let mainTries = 0
    while (isCurrentStep(step) && token === cardsToken && !stepBusy && tries < 12) {
      tries += 1
      const cards: Array<{ id: string; label: string; icon?: string }> = []
      if (step.type === 'find') {
        for (const h of hideSpots) {
          if (h.searched) continue
          cards.push({ id: `hide:${h.name}`, label: `Search the ${spotDisplay(h.name)}`, icon: '🔍' })
        }
      } else {
        const main = mainCardFor(step)
        const hint = (step.hint || '').trim()
        const hintLabel = step.lesson && hint && hint.length <= 64 ? hint : ''
        if (main) {
          cards.push({
            id: 'main',
            label: hintLabel || main.label,
            icon: main.icon,
          })
        }
      }
      for (const a of scene?.actions || []) {
        if (a.advances || extrasUsed.has(`${sceneIndex}:${a.id}`)) continue
        if (cards.length >= 4) break
        cards.push({ id: `extra:${a.id}`, label: a.label, icon: a.icon || '✨' })
      }
      if (!cards.length) return
      const prompt =
        step.type === 'find'
          ? findPrompt(step)
          : taskPrompt((step.lesson ? scene?.goal : step.hint) || scene?.goal)
      const pick = await getOverlay().showActionCards(prompt, cards)
      if (!pick || !isCurrentStep(step) || token !== cardsToken) return
      log('action_card', { choice_id: pick, step: step.type })

      if (pick.startsWith('extra:')) {
        const action = scene?.actions?.find((a) => `extra:${a.id}` === pick)
        if (!action) continue
        extrasUsed.add(`${sceneIndex}:${action.id}`)
        await playSceneAction(action)
        continue
      }

      if (pick.startsWith('hide:')) {
        const hide = hideSpots.find((h) => `hide:${h.name}` === pick)
        if (!hide) continue
        showMarkerAt({ x: hide.pos.x, y: hide.pos.y, z: hide.pos.z }, 1.8)
        beginGoalWalk(step)
        await waitForStepIdle(step)
        continue
      }

      // Main card — wave/jump must complete from the card itself. Relying on
      // tryWave() → emit → onHeroAction often fails in embed (sitting lock,
      // missed listener), which left kids stuck on the same card.
      if (step.type === 'wave') {
        deps.heroActions.tryWave()
        if (isCurrentStep(step) && !stepBusy) {
          points += step.points ?? 3
          completeStep(step)
        }
        return
      }
      if (step.type === 'jump') {
        deps.heroActions.tryJump()
        if (isCurrentStep(step) && !stepBusy) {
          points += step.points ?? 3
          completeStep(step)
        }
        return
      }
      if (step.type === 'inspect' || step.type === 'spot_the_problem') {
        arriveAndAct(step)
        await waitForStepIdle(step, 8000)
        if (!isCurrentStep(step)) return
        if (isCurrentStep(step) && !stepBusy) {
          log('step_forced', { step: step.type })
          completeStep(step)
        }
        return
      }
      if (!marker) {
        arriveAndAct(step)
      } else {
        beginGoalWalk(step)
      }
      mainTries += 1
      await waitForStepIdle(step)
      if (!isCurrentStep(step)) return
      if (mainTries >= 2 && !stepBusy) {
        // Never leave a child stuck tapping the same card.
        log('step_forced', { step: step.type })
        completeStep(step)
        return
      }
      // Give a moment for an action to register before showing the cards again
      await new Promise((r) => window.setTimeout(r, 600))
    }
  }

  function findPrompt(step: EpisodeStep): string {
    const n = itemDisplayName(step.item)
    return /'s /.test(n) ? `Where could ${n} be?` : `Where could the ${n.toLowerCase()} be?`
  }

  async function finishLessonStep(step: EpisodeStep): Promise<void> {
    const hero = deps.getPlayer()
    const who = stepCharacter(step)
    const npc = who ? getNpc(who) : null
    if (npc && hero) {
      const hp = hero.getPosition()
      hero.character.faceDirection(npc.root.position.x - hp.x, npc.root.position.z - hp.z)
    }
    const lesson = String(step.lesson || '').toLowerCase()
    if (lesson === 'sit_with' || step.type === 'sit') {
      deps.heroActions.tryInteract()
    } else {
      hero?.character.playAction('talk')
    }
    if (npc) applyAnim(npc, lesson === 'comfort' || lesson === 'give' || lesson === 'sit_with' ? 'happy' : 'thinking')
    sound.play('chime', 0.4)
    await new Promise((r) => window.setTimeout(r, 1100))
    points += step.points ?? 3
    stepBusy = false
    if (isCurrentStep(step)) completeStep(step)
  }

  /** Before a dilemma: the scene menu (look at someone, think). The forward card opens the choice. */
  async function offerSceneMenu(step: EpisodeStep): Promise<void> {
    const scene = episode?.scenes[sceneIndex]
    const actions = scene?.actions || []
    if (!actions.some((a) => a.advances)) return
    for (let guard = 0; guard < 6 && isCurrentStep(step); guard++) {
      const cards = actions
        .filter((a) => a.advances || !usedSceneActions.has(`${sceneIndex}:${a.id}`))
        .slice(0, 4)
        .map((a) => ({ id: a.id, label: a.label, icon: a.icon || (a.advances ? '🤔' : '✨') }))
      if (!cards.length) return
      const pick = await getOverlay().showActionCards(scene?.goal || 'What will you do?', cards)
      const action = actions.find((a) => a.id === pick)
      if (!action || !isCurrentStep(step)) return
      log('action_card', { choice_id: action.id, step: 'choice_menu' })
      usedSceneActions.add(`${sceneIndex}:${action.id}`)
      await playSceneAction(action)
      if (action.advances) return
    }
  }

  async function playSceneAction(action: EpisodeSceneAction): Promise<void> {
    const target = action.target
    const npc = target ? getNpc(target) : null
    controlLocked = true
    if (npc) {
      document.body.classList.add('story-talking')
      frameTalk(target!)
    }
    for (const line of action.lines || []) {
      const speaker = (line.speaker || target || 'narrator').trim()
      if (speaker && !/^(hero|narrator)$/i.test(speaker) && getNpc(speaker)) frameTalk(speaker)
      if (line.emotion) {
        const actor = getNpc(speaker)
        if (actor) applyAnim(actor, line.emotion)
      }
      await playSpokenLine(speaker, line.text)
    }
    if (action.clue) await getOverlay().showClue(action.clue)
    if (npc) {
      clearTalkCamera()
      document.body.classList.remove('story-talking')
    }
    lockStoryMotion()
    gameState.setPhase('playing')
  }

  async function runSayOptions(step: EpisodeStep, charId: string): Promise<void> {
    let options = [...(step.say_options || [])]
    const toneIcon: Record<string, string> = { kind: '😊', honest: '🤝', curious: '🤔', unkind: '😠', rude: '😠', shy: '🙈' }
    document.body.classList.add('story-talking')
    frameTalk(charId)
    while (options.length && isCurrentStep(step)) {
      const pick = await getOverlay().showActionCards(
        'What will you say?',
        options.map((o) => ({ id: o.id, label: o.text, icon: o.icon || toneIcon[String(o.tone || '').toLowerCase()] || '💬' })),
      )
      if (!pick || !isCurrentStep(step)) break
      const opt = options.find((o) => o.id === pick)
      if (!opt) break
      log('say_choice', { choice_id: opt.id, detail: opt.tone || '' })
      await playSpokenLine('hero', opt.text)
      if (opt.reaction?.text) {
        const who = opt.reaction.speaker || charId
        const actor = getNpc(who)
        if (actor) {
          frameTalk(who)
          if (opt.reaction.emotion) applyAnim(actor, opt.reaction.emotion)
        }
        await playSpokenLine(who, opt.reaction.text)
      }
      if (opt.tone === 'kind' || opt.tone === 'honest' || opt.tone === 'curious') points += 1
      if (!opt.retry) break
      options = options.filter((o) => o.id !== opt.id)
    }
    clearTalkCamera()
    document.body.classList.remove('story-talking')
    lockStoryMotion()
    gameState.setPhase('playing')
    setPhase('playing')
  }

  function finishPlaceStep(step: EpisodeStep): void {
    if (stepBusy || completedStepKeys.has(stepKey())) return
    if (episode?.scenes[sceneIndex]?.steps?.[stepIndex] !== step) return
    stepBusy = true
    awaitingHeroAction = null
    deps.heroActions.setInteractFilter(null)
    const itemId = step.item || deps.heroActions.getCarriedItem() || ''
    const placeId = deps.worldManager.current?.placeId ?? episode?.place ?? 'home'
    const at = step.at || step.spot || step.target
    const spot = at ? resolveSpot(placeId, at) : null
    if (itemId && spot && storyProps?.get(itemId)) {
      storyProps.placeOnTarget(itemId, spot, 0.05)
    }
    deps.actionFeedback?.clearCarried()
    deps.heroActions.setCarriedItem(null)
    if (spot) deps.actionFeedback?.celebratePlace(new THREE.Vector3(spot.x, spot.y, spot.z))
    points += step.points ?? 3
    completeStep(step)
  }

  function onHeroAction(ev: HeroActionEvent): void {
    if (!awaitingHeroAction || !active || stepBusy) return
    const step = awaitingHeroAction
    if (completedStepKeys.has(stepKey())) return
    const t = step.type
    const match =
      (t === 'sit' && ev.type === 'sit') ||
      ((t === 'stand' || t === 'stand_up') && ev.type === 'stand_up') ||
      (t === 'wave' && ev.type === 'wave') ||
      (t === 'jump' && ev.type === 'jump') ||
      (t === 'pick_up' && ev.type === 'pick_up') ||
      ((t === 'give' || t === 'give_item') && ev.type === 'give') ||
      ((t === 'place' || t === 'put_down') &&
        (ev.type === 'put_down' || ev.type === 'place')) ||
      (t === 'inspect' && ev.type === 'inspect') ||
      (t === 'talk' && ev.type === 'talk')
    if (!match) return
    if (t === 'talk') {
      startTalkStep(step, ev.characterId)
      return
    }
    if (t === 'place' || t === 'put_down') {
      finishPlaceStep(step)
      return
    }
    if (t === 'inspect') {
      void (async () => {
        awaitingHeroAction = null
        deps.heroActions.setInteractFilter(null)
        const targetName = step.object || step.spot || step.target || ''
        // Nested prop inside bag etc.
        const nested = episode?.props?.find((p) => p.at === targetName)
        if (nested && storyProps) {
          storyProps.reveal(nested.id)
          deps.heroActions.setCarriedItem(nested.id)
        }
        const body =
          step.reveal_text ||
          step.text ||
          'You look closely. It seems important.'
        await playSpokenLine('narrator', body)
        gameState.setPhase('playing')
        points += step.points ?? 3
        completeStep(step)
      })()
      return
    }
    if (t === 'sit' && step.hold_seconds && step.hold_seconds > 0) {
      // Start hold timer — complete when still seated long enough (update watches)
      sitHoldStep = step
      sitHoldUntil = performance.now() + step.hold_seconds * 1000
      refreshStoryBanner()
      awaitingHeroAction = step
      return
    }
    awaitingHeroAction = null
    deps.heroActions.setInteractFilter(null)
    if (ev.type === 'pick_up') {
      const itemId = ev.item || step.item || 'item'
      const player = deps.getPlayer()
      if (player && storyProps?.get(itemId)) {
        storyProps.attachToHand(itemId, player.character.root)
        deps.heroActions.setCarriedItem(itemId)
      } else if (player && deps.actionFeedback) {
        deps.actionFeedback.attachCarried(itemId, player.character.root)
      }
    }
    if (ev.type === 'give') {
      const itemId = ev.item || step.item || deps.heroActions.getCarriedItem() || ''
      const npc = getNpc(ev.characterId || step.to || step.character || step.target || '')
      if (itemId && npc && storyProps?.get(itemId)) {
        storyProps.attachToNpc(itemId, npc.root)
        npc.play('talk')
      }
      deps.actionFeedback?.clearCarried()
      deps.heroActions.setCarriedItem(null)
    }
    points += step.points ?? 3
    completeStep(step)
  }

  /** Moral score. A negative `set` (hiding the truth) subtracts points. */
  function choicePoints(opt: { points?: number; set?: Record<string, number> }): number {
    if (opt.set && Object.keys(opt.set).length) {
      return Object.values(opt.set).reduce((sum, n) => sum + (Number(n) || 0), 0)
    }
    if (typeof opt.points === 'number') return opt.points
    return 0
  }

  function lossNotice(count: number, choiceText: string): string {
    const stars = count === 1 ? '1 star' : `${count} stars`
    const words = choiceText.toLowerCase()
    if (/keep|hide|sweet|coin|money|change|wallet/.test(words) || !choiceText) {
      return `You lost ${stars} for hiding the extra money.`
    }
    return `You lost ${stars}. That was not the right choice.`
  }

  function applyChoiceScore(opt: { text?: string; points?: number; set?: Record<string, number> }): void {
    const delta = choicePoints(opt)
    choiceDelta = delta
    points += delta
    gameState.addStars(delta)
    if (delta < 0) {
      starsLost += -delta
      if (opt.text) lostChoice = opt.text
    }
    deps.ui.setStars(gameState.stars, delta > 0, delta)
    const honesty = Number(opt.set?.honesty || 0)
    let note = 'No points this time. There is a kinder way.'
    if (delta < 0) note = lossNotice(-delta, opt.text || (honesty < 0 ? '' : 'choice'))
    else if (delta > 0) note = `+${delta} points. That was the right choice.`
    if (delta > 0) sound.play('reward')
    else sound.play('wrong_soft')
    deps.ui.showHint(note)
    flashScore(note, delta <= 0)
  }

  function flashScore(text: string, bad: boolean): void {
    let el = document.getElementById('story-score-toast')
    if (!el) {
      el = document.createElement('div')
      el.id = 'story-score-toast'
      el.style.cssText = [
        'position:fixed',
        'left:50%',
        'top:38%',
        'transform:translate(-50%,-50%)',
        'z-index:70',
        'max-width:min(560px,90vw)',
        'padding:18px 26px',
        'border-radius:18px',
        'color:#fff',
        'font:800 26px/1.3 Nunito,Segoe UI,sans-serif',
        'text-align:center',
        'pointer-events:none',
        'box-shadow:0 12px 28px rgba(0,0,0,.35)',
      ].join(';')
      document.body.appendChild(el)
    }
    el.textContent = text
    el.style.background = bad ? '#b71c1c' : '#1b5e20'
    el.style.display = 'block'
    window.setTimeout(() => {
      if (el) el.style.display = 'none'
    }, bad ? 4500 : 2200)
  }

  function pickEnding(id: string | null): EpisodeEnding | null {
    if (!episode?.endings?.length) return null
    if (id) {
      const hit = episode.endings.find((e) => e.id === id)
      if (hit) return hit
    }
    return episode.endings[0]
  }

  async function finishWithEnding(endingId: string | null): Promise<void> {
    if (!episode) return
    const ending = pickEnding(endingId || chosenEnding)
    clearMarker()
    clearFindVisuals()
    getOverlay().hideActionPrompt()
    getOverlay().hideActionCards()
    controlLocked = true

    if (ending?.outro_cutscene?.shots?.length) {
      await playCutscene(ending.outro_cutscene)
    } else if (ending?.text) {
      deps.getPlayer()?.setMovementLocked(true)
      gameState.setPhase('dialogue')
      // Ending narration — ElevenLabs Blondie storyteller voice.
      await playSpokenLine('blondie', ending.text)
    } else if (ending?.title) {
      deps.getPlayer()?.setMovementLocked(true)
      gameState.setPhase('dialogue')
      await playSpokenLine('blondie', ending.title)
    }

    // Reflection moment: verified hadith card (skip silently if none verified)
    // Faith features are off unless the app opens the player with faith=1.
    const faithOn = new URLSearchParams(window.location.search).get('faith') === '1'
    const hadith = faithOn ? await fetchFirstVerifiedHadith(deps.agent, episode.hadith_ids) : null
    await showHadithAndReflection({
      hadith,
      reflectionQuestion: episode.reflection_question,
      minThinkSeconds: 5,
    })

    clearHiddenStars()
    clearStoryBarriers()
    clearPencilBeacon()
    roamBanner?.remove()
    roamBanner = null
    roamNote = ''
    active = false
    document.body.classList.remove('story-playing')
    setPhase('done')
    callSetStoryArea(null)
    clearShotOccluderFades()
    clearNpcs()
    storyProps?.clear()
    restorePlaceBanner()
    log('adventure_end')
    if (Object.keys(valueScores).length) {
      log('value_scores', { detail: JSON.stringify(valueScores) })
    }

    void deps.agent.sendEvents(episode.recipe_id, events)
    void deps.agent.endSession(episode.recipe_id)
    const lostStars = starsLost
    const stars = lostStars > 0 ? 0 : Math.max(points > 0 ? 1 : 0, Math.min(5, Math.round(Math.max(points, 0) / 2)))
    gameState.setPhase('reward')
    deps.getPlayer()?.setMovementLocked(false)
    deps.ui.hideHud()
    getOverlay().dispose()
    overlay = null
    const headline = lostStars > 0
      ? `You lost ${lostStars} star${lostStars === 1 ? '' : 's'}`
      : points > 0
        ? ending?.title || 'You did it!'
        : ending?.title || 'Story finished'
    const body = lostStars > 0
      ? lossNotice(lostStars, lostChoice)
      : points > 0
        ? 'You chose the honest way.'
        : 'The story is finished.'
    deps.ui.showReward(stars, episode.value ?? 'Honesty', headline, body, {
      points,
      starsLost: lostStars,
      celebrate: lostStars === 0 && points > 0,
      brief: true,
    })
    if (lostStars > 0 || points <= 0) sound.play('wrong_soft')
  }

  function updateGuideArrow(dt: number): void {
    const player = deps.getPlayer()
    if (!player || !marker) {
      getOverlay().setScreenArrow(0, 0, false)
      return
    }
    const target = marker.position
    if (guideArrow) {
      deps.scene.remove(guideArrow)
      guideArrow.dispose()
      guideArrow = null
    }

    const cam = deps.camera.camera
    const projected = target.clone()
    projected.y += 1.35
    projected.project(cam)
    let x = (projected.x * 0.5 + 0.5) * window.innerWidth
    let y = (-projected.y * 0.5 + 0.5) * window.innerHeight
    if (projected.z > 1) y = window.innerHeight - 140
    x = THREE.MathUtils.clamp(x, 56, window.innerWidth - 56)
    y = THREE.MathUtils.clamp(y, 88, window.innerHeight - 88)
    // Action cards replace the tapping hand during stories.
    const showHand = false
    getOverlay().setScreenArrow(x, y - 36, showHand)

    // Pulse marker
    marker.userData.bob = ((marker.userData.bob as number) || 0) + dt
    const star = marker.getObjectByName('goal-star')
    if (star) star.visible = false
  }

  function updateFind(dt: number): void {
    const step = episode?.scenes[sceneIndex]?.steps?.[stepIndex]
    if (!step || step.type !== 'find') return
    const player = deps.getPlayer()
    if (!player) return
    const pos = player.getPosition()
    let nearest: HideSpot | null = null
    let best = 1.45
    const t = performance.now() / 1000
    for (const h of hideSpots) {
      const d = pos.distanceTo(h.pos)
      const mat = h.mesh.material as THREE.MeshBasicMaterial
      if (h.searched) {
        mat.opacity = THREE.MathUtils.lerp(mat.opacity, 0.08, 1 - Math.exp(-4 * dt))
      } else {
        // Soft sparkle always on; brighter when near
        const base = 0.38 + Math.sin(t * 4 + h.pos.x) * 0.08
        const nearGlow = d < 2.2 ? 0.72 : base
        mat.opacity = THREE.MathUtils.lerp(mat.opacity, nearGlow, 1 - Math.exp(-6 * dt))
        mat.color.setHex(h.isClue ? 0xfff176 : 0x4dd0e1)
        h.mesh.scale.setScalar(1 + Math.sin(t * 5 + h.pos.z) * 0.12)
      }
      if (d < best && !h.searched) {
        best = d
        nearest = h
      }
    }
    nearHide = nearest
    if (nearest) {
      getOverlay().showSearch(() => {
        void searchNearHide(step, nearest!)
      })
      if (deps.input.consumeInteract() || deps.heroActions.consumeActionButton()) {
        void searchNearHide(step, nearest)
      }
    } else {
      getOverlay().hideSearch()
    }

    if (revealAnimT >= 0 && revealMesh) {
      revealAnimT += dt
      revealMesh.position.y = nearHide
        ? nearHide.pos.y + 0.2 + revealAnimT * 0.8
        : revealMesh.position.y + dt * 0.8
      revealMesh.rotation.y += dt * 4
      revealMesh.scale.setScalar(1 + Math.sin(revealAnimT * 8) * 0.08)
    }
  }

  function collectCastIds(ep: EpisodeV3): string[] {
    const ids = new Set<string>()
    const add = (id?: string) => {
      if (id && !isHeroId(id)) ids.add(id)
    }
    for (const c of ep.cast || []) add(c.name || c.id)
    for (const sc of ep.scenes) {
      for (const c of sc.characters || []) add(c.name || c.id)
    }
    const cuts = [ep.intro_cutscene, ...(ep.endings || []).map((e) => e.outro_cutscene)]
    for (const cut of cuts) {
      for (const shot of cut?.shots || []) {
        for (const actor of shot.actors || []) add(actor.id)
        if (shot.line?.speaker) add(shot.line.speaker)
      }
    }
    return [...ids]
  }

  function collectVoiceLines(ep: EpisodeV3): Array<{ speaker: string; text: string }> {
    const out: Array<{ speaker: string; text: string }> = []
    const add = (speaker: string | undefined, text: string | undefined, asEnding = false) => {
      const line = (text || '').trim()
      if (!line || isStageDirection(line)) return
      let who = displaySpeaker(speaker || '')
      if (asEnding && (!who || /^narrator$/i.test(who))) who = 'blondie'
      if (!who || /^narrator$/i.test(who)) return
      out.push({ speaker: who, text: line })
    }
    const cut = (c: Cutscene | undefined, asEnding = false) => {
      for (const shot of c?.shots || []) {
        const pack = shot.lines?.length
          ? shot.lines
          : shot.line
            ? [shot.line]
            : []
        for (const line of pack) add(line.speaker, line.text, asEnding)
      }
    }
    cut(ep.intro_cutscene)
    for (const ending of ep.endings || []) {
      cut(ending.outro_cutscene, true)
      if (ending.text) add('blondie', ending.text, true)
      if (ending.title) add('blondie', ending.title, true)
    }
    for (const sc of ep.scenes) {
      for (const line of sc.dialogue || []) add(line.speaker, line.text)
      for (const step of sc.steps || []) {
        if (step.type === 'choice') {
          add('hero', step.text && step.text !== step.prompt ? step.text : 'Hmm… what should I do?')
        }
        for (const line of step.lines || []) add(line.speaker || step.character, line.text)
      }
    }
    return out
  }

  async function preloadEpisodeAssets(ep: EpisodeV3, place: string): Promise<void> {
    const places = new Set<string>()
    if (ep.place) places.add(ep.place)
    for (const sc of ep.scenes) {
      if (sc.place) places.add(sc.place)
    }
    for (const id of places) {
      if (id !== place) deps.worldManager.loader.preloadPlace(id)
    }
    await Promise.race([
      preloadNpcModels(collectCastIds(ep)),
      new Promise<void>((resolve) => window.setTimeout(resolve, 1500)),
    ])
    deps.ui.setLoadingProgress(0.62)
    void Promise.all((ep.props || []).map((p) => loadPropModel(p.prop).catch(() => null)))
    deps.ui.setLoadingProgress(0.78)

    // Never await TTS here. One agent line is ~4–5s; waiting for the intro
    // batch froze the classroom for 10–20s before the first shot moved.
    const allLines = collectVoiceLines(ep)
    void preloadVoiceLines(allLines.slice(0, 1))
  }

  return {
    async start(next: EpisodeV3): Promise<void> {
      usedSceneActions.clear()
      // Test hook: where the story cast is standing (used by automated play tests).
      ;(window as unknown as { __storyCast?: () => unknown }).__storyCast = () =>
        [...npcs.values()].map((n) => ({
          id: n.id,
          x: +n.root.position.x.toFixed(2),
          z: +n.root.position.z.toFixed(2),
        }))
      ;(window as unknown as { __storyStep?: () => unknown }).__storyStep = () => {
        const st = episode?.scenes[sceneIndex]?.steps?.[stepIndex]
        return { scene: sceneIndex, step: stepIndex, type: st?.type, busy: stepBusy, walking: walkingToGoal, rescue: walkRescue, searching: searchingHide }
      }
      ;(window as unknown as { __probeSpot?: (n: string) => unknown }).__probeSpot = (n: string) => {
        const placeId = deps.worldManager.current?.placeId ?? episode?.place ?? 'home'
        const r = resolveSpot(placeId, n)
        const c = r ? deps.worldManager.findClearStand({ x: r.x, y: deps.worldManager.floorY, z: r.z }) : null
        return { placeId, mapped: mapSpotName(n), r, c: c ? { x: +c.x.toFixed(2), z: +c.z.toFixed(2) } : null }
      }
      ;(window as unknown as { __storySpots?: () => unknown }).__storySpots = () => {
        const placeId = deps.worldManager.current?.placeId ?? episode?.place ?? 'home'
        return deps.worldManager.spotsForArea(placeId).map((s) => ({
          id: s.id,
          label: s.label,
          x: +s.position.x.toFixed(2),
          z: +s.position.z.toFixed(2),
        }))
      }
      const normalized =
        normalizeLibraryEpisode(next, String(next.hero || 'Yusuf')) || next
      if (!isEpisodeV3(normalized)) {
        // Accept episode_id-only library payloads after normalize
        if (!normalized || !Array.isArray((normalized as EpisodeV3).scenes)) {
          console.warn('[EpisodePlayer] not a v3 episode')
          return
        }
      }
      let ready = ensureProblemIntro(normalized as EpisodeV3)
      applyMissingPencilPlay(ready)
      if (!ready.recipe_id && ready.episode_id) ready.recipe_id = ready.episode_id
      episode = ready
      events = []
      points = 0
      choiceDelta = 0
      starsLost = 0
      lostChoice = ''
      chosenEnding = null
      valueScores = {}
      sitHoldStep = null
      sitHoldUntil = 0
      completedStepKeys.clear()
      stepBusy = false
      stagePos = null
      stageLook = null
      walkingToGoal = false
      walkDest = null
      walkPath = []
      walkPathIndex = 0
      walkRescue = 'none'
      floorQ = null
      clearMarker()
      document.body.classList.remove('story-talking')
      startedAt = performance.now()
      gameState.stars = 0
      deps.ui.setStars(0)
      active = true
      controlLocked = true
      setPhase('starting')
      lockStoryMotion()
      heroActionUnsub?.()
      heroActionUnsub = deps.heroActions.on(onHeroAction)
      const ov = getOverlay()
      ov.setGoalTap(() => {
        const step = episode?.scenes[sceneIndex]?.steps?.[stepIndex]
        if (!step || stepBusy || cutsceneDrive) return
        if (phase !== 'playing' && phase !== 'find') return
        beginGoalWalk(step)
      })
      refreshStoryBanner({
        title: ready.title,
        goal: ready.problem_card?.goal || ready.goal || ready.intro_text || ready.title || 'Help kindly',
      })

      const first = ready.scenes[0]
      const cast = sceneCast(first || { id: 's0', characters: [] })
      const place = resolvePlayablePlace(first?.place || ready.place || 'school', {
        spots: cast.map((c) => c.spot),
        characters: cast.map((c) => ({ id: charName(c), spot: c.spot })),
      })

      deps.ui.showLoading("Preparing today's adventure…")
      deps.ui.setLoadingProgress(0.2)
      try {
        await deps.goToArea(place)
      } catch {
        await deps.goToArea('home_interior')
      }
      deps.ui.setLoadingProgress(0.4)
      // Assets warm in the background. Awaiting them (especially voices) left
      // the room frozen for 10–20s before the intro started.
      void preloadEpisodeAssets(ready, deps.worldManager.current?.placeId || place)
      deps.ui.setLoadingProgress(0.9)
      deps.ui.setStars(gameState.stars)

      // Every cast member is on the floor at their spot before the first shot.
      const roster = openingCast()
      await spawnCast(
        roster.length
          ? roster
          : cast.length
            ? cast
            : (ready.cast || [])
                .filter((c) => c.spot)
                .map((c) => ({ name: c.name, id: c.id, spot: c.spot!, anim: c.anim, feeling: c.feeling })),
      )
      for (const actor of npcs.values()) actor.root.visible = true
      addClassroomHurdles()
      await spawnEpisodeProps(deps.worldManager.current?.placeId || place)
      placePencilBesideBag()
      deps.ui.setLoadingProgress(1)

      const heroNow = deps.getPlayer()
      if (heroNow) heroNow.character.root.visible = true
      placeHeroInStoryZone()
      callSetStoryArea(ready.zone || ready.place || null)
      const openingShot = ready.intro_cutscene?.shots?.[0]
      if (openingShot) frameShot(openingShot, 0)
      else frameStoryStage(true)
      lockStoryMotion()
      deps.ui.clearCovers()
      deps.ui.hideLoading()

      log('adventure_start', { detail: ready.recipe_id })
      // Cast acts out the problem first (emotions + voices + cameras)
      preflight(ready)
      await playCutscene(ready.intro_cutscene)
      // Then camera glides to Yusuf, problem card, child takes control
      await showProblemAndGlide()
      spawnHiddenStars()
      await beginScene(0)
    },

    update(dt: number): void {
      if (!active || !episode) return
      void controlLocked
      deps.actionFeedback?.update(dt)

      // Sit hold_seconds: child must remain seated
      if (sitHoldStep && sitHoldUntil > 0) {
        if (!deps.heroActions.isSitting()) {
          sitHoldUntil = performance.now() + (sitHoldStep.hold_seconds || 5) * 1000
          refreshStoryBanner()
        } else if (performance.now() >= sitHoldUntil) {
          const done = sitHoldStep
          sitHoldStep = null
          sitHoldUntil = 0
          awaitingHeroAction = null
          deps.heroActions.setInteractFilter(null)
          points += done.points ?? 3
          completeStep(done)
        } else {
          refreshStoryBanner()
        }
      }

      // Cutscenes must keep NPC mixers alive or bodies freeze in bind/T-pose.
      enforceTinyPencil()
      if (cutsceneDrive) {
        tickStoryCast(dt)
        return
      }

      const player = deps.getPlayer()
      if (!player) return
      const pos = player.getPosition()

      if (phase === 'playing' || phase === 'find' || phase === 'talk') {
        // Action part: drag the picture to look around, even while a line is on screen.
        deps.camera.endCinematicMode()
        lockStoryMotion()
        if (canRoam()) keepInRoom()
        if (!walkingToGoal) player.setScriptedWalk(0)
        updateHiddenStars(dt, pos)
        if (pencilBeacon) {
          pencilBeacon.rotation.y += dt * 0.8
          const ring = pencilBeacon.children[0]
          if (ring) ring.scale.setScalar(1 + Math.sin(performance.now() / 280) * 0.08)
        }
        syncRoamBanner()
      }

      const budget = { used: 0, max: 5 }
      for (const actor of npcs.values()) {
        const isTalk =
          talkingCharacterId !== null &&
          actor.id.toLowerCase() === talkingCharacterId.toLowerCase()
        const isFollow =
          followCharacterId !== null &&
          actor.id.toLowerCase() === followCharacterId.toLowerCase()

        // Follow: wait if child falls behind
        if (isFollow && followDest) {
          const distHero = actor.root.position.distanceTo(pos)
          if (distHero > 3.2) {
            // Pause walk — face the hero
            actor.setBehavior({ kind: 'idle' })
            actor.root.lookAt(pos.x, actor.root.position.y, pos.z)
          } else if (actor.root.position.distanceTo(followDest) > 0.45) {
            actor.walkTo({ x: followDest.x, y: followDest.y, z: followDest.z })
          }
        }

        actor.root.visible = true
        actor.update(dt, {
          heroPos: pos,
          camPos: deps.camera.camera.position,
          talking: isTalk,
          follow: isFollow && !followDest,
          animateBudget: budget,
        })
      }

      if (phase !== 'playing' && phase !== 'find') return

      updateGuideArrow(dt)

      const scene = episode.scenes[sceneIndex]
      const step = scene?.steps?.[stepIndex]
      if (!step) return

      if (walkingToGoal && walkDest) {
        if (walkRescue === 'out' || walkRescue === 'in') {
          walkRescueT += dt
          if (walkRescue === 'out') {
            setHeroFade(1 - Math.min(1, walkRescueT / 0.25))
            if (walkRescueT >= 0.25) {
              player.setPosition(walkDest.x, walkDest.y, walkDest.z)
              player.markSafe()
              player.clearNavigateTarget()
              const cast = castPoints()
              if (cast.length) {
                let sx = 0
                let sz = 0
                for (const p of cast) {
                  sx += p.x
                  sz += p.z
                }
                player.character.faceDirection(sx / cast.length - walkDest.x, sz / cast.length - walkDest.z)
              }
              walkRescue = 'in'
              walkRescueT = 0
              setHeroFade(0)
            }
          } else {
            setHeroFade(Math.min(1, walkRescueT / 0.25))
            if (walkRescueT >= 0.25) {
              setHeroFade(1)
              walkRescue = 'none'
              arriveAndAct(step)
            }
          }
          return
        }
        stepHeroAlongPath(player, dt)
        walkSimT += Math.min(0.05, dt)
        const here = player.getPosition()
        const dist = Math.hypot(here.x - walkDest.x, here.z - walkDest.z)
        if (dist < 0.7) {
          arriveAndAct(step)
          return
        }
        // Fade-jump only when really stuck: no progress for 1.5 s, or far over the time the path needs.
        // Game time, not wall time: a slow computer must not cause a fade-jump.
        const left = walkPathLength(player)
        if (left < walkBestDist - 0.15) {
          walkBestDist = left
          walkProgressAt = walkSimT
        }
        const allowed = 4 + (walkPathLength(player) / 1.5) * 3
        if (walkSimT - walkProgressAt > 1.5 || walkSimT > allowed) {
          walkLog(walkSimT - walkProgressAt > 1.5 ? 'stuck' : 'timeout', dist)
          player.clearNavigateTarget()
          player.setScriptedWalk(0)
          walkRescue = 'out'
          walkRescueT = 0
        }
      }

      if (step.type === 'inspect' || (step.type === 'spot_the_problem' && awaitingHeroAction)) {
        if (marker && pos.distanceTo(marker.position) < 1.3) {
          if (deps.input.consumeInteract() || deps.heroActions.consumeActionButton()) {
            const text = step.text || step.hint || 'You take a closer look.'
            void (async () => {
              awaitingHeroAction = null
              await playSpokenLine('narrator', text)
              gameState.setPhase('playing')
              completeStep(step)
            })()
          }
        }
      }

      if (step.type === 'find') updateFind(dt)

      if (step.type === 'talk' && awaitingHeroAction === step && !stepBusy) {
        const charId = stepCharacter(step) || ''
        const npc = getNpc(charId)
        const near = npc
          ? pos.distanceTo(npc.root.position) < 1.85
          : marker
            ? pos.distanceTo(marker.position) < 1.85
            : false
        if (near && (deps.input.consumeInteract() || deps.heroActions.consumeActionButton())) {
          // Direct story talk — never heroActions.doTalk (avoids re-arm / ambient line)
          startTalkStep(step, charId)
        }
      }

      if (
        (step.type === 'place' || step.type === 'put_down') &&
        awaitingHeroAction === step &&
        !stepBusy
      ) {
        const placeId = deps.worldManager.current?.placeId ?? episode.place
        const at = step.at || step.spot || step.target
        const spot = at ? resolveSpot(placeId, at) : null
        const near =
          spot != null &&
          pos.distanceTo(new THREE.Vector3(spot.x, spot.y, spot.z)) < 1.7
        if (near && (deps.input.consumeInteract() || deps.heroActions.consumeActionButton())) {
          finishPlaceStep(step)
        }
      }

      if (awaitingHeroAction === step && !stepBusy) {
        if (step.type === 'wave' && deps.input.consumeWave()) {
          deps.heroActions.tryWave()
          points += step.points ?? 3
          completeStep(step)
        }
        if (step.type === 'jump' && deps.input.consumeJump()) {
          deps.heroActions.tryJump()
          points += step.points ?? 3
          completeStep(step)
        }
        if (
          (step.type === 'sit' ||
            step.type === 'stand' ||
            step.type === 'stand_up' ||
            step.type === 'pick_up' ||
            step.type === 'give' ||
            step.type === 'give_item') &&
          (deps.input.consumeInteract() || deps.heroActions.consumeActionButton())
        ) {
          deps.heroActions.tryInteract()
        }
      }

      if (step.type === 'follow' && followCharacterId) {
        const npc = getNpc(followCharacterId)
        if (npc && followDest) {
          if (pos.distanceTo(followDest) < 1.35 && npc.root.position.distanceTo(followDest) < 1.6) {
            followCharacterId = null
            followDest = null
            sound.play('chime', 0.4)
            completeStep(step)
          }
        } else if (marker && pos.distanceTo(marker.position) < 1.25) {
          followCharacterId = null
          completeStep(step)
        }
      }
    },

    isActive: () => active,
    currentHint: () => roamNote || storyGoalText(),
    getEvents: () => [...events],
    getNpc,
    setStoryNpcHook(cb) {
      onStoryNpcCount = cb
    },
    getPhase: () => phase,
    tapGoal,
    dispose(): void {
      clearHiddenStars()
      clearStoryBarriers()
      clearPencilBeacon()
      roamBanner?.remove()
      roamBanner = null
      roamNote = ''
      active = false
      walkingToGoal = false
      walkRescue = 'none'
      setHeroFade(1)
      stepBusy = false
      document.body.classList.remove('story-talking', 'story-playing')
      callSetStoryArea(null)
      clearShotOccluderFades()
      clearMarker()
      clearFindVisuals()
      clearNpcs()
      awaitingHeroAction = null
      deps.heroActions.setInteractFilter(null)
      heroActionUnsub?.()
      heroActionUnsub = null
      cutsceneSkip = true
      shotAdvance = true
      cutsceneDrive = false
      deps.getPlayer()?.setMovementLocked(false)
      setSceneBlur(false)
      restoreChoiceFov()
      overlay?.dispose()
      overlay = null
      deps.camera.endCinematicMode()
      restorePlaceBanner()
    },
  }
}
