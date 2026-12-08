import * as THREE from 'three'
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
  clearShotOccluderFades,
} from './cinematicFraming'
import { runStoryFeature } from './FeatureRegistry'
import {
  isEpisodeV3,
  type Cutscene,
  type CutsceneShot,
  type EpisodeEnding,
  type EpisodeScene,
  type EpisodeStep,
  type EpisodeV3,
} from './types'
import { normalizeLibraryEpisode } from './normalizeLibraryEpisode'
import { ensureProblemIntro } from './ensureProblemIntro'
import { createStoryPropRuntime, type StoryPropRuntime } from './storyProps'
import { fetchFirstVerifiedHadith, showHadithAndReflection } from './HadithCard'
import { getLoggedStandIns } from '../game/characterModels'
import { getPropCatalogEntry, loadPropModel, loadPropsCatalog } from '../game/heroProps'
import { preloadVoiceLines } from './lineVoice'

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
  let shotVoiceEnded = true
  /** Elapsed time when the current shot's voice finished (for timing). */
  let shotVoiceEndAt = 0
  /** True while playCutscene's own clock is advancing the shots. */
  let cutsceneDrive = false
  /** Tap: finish the current line (or the walk into it). */
  let shotAdvance = false
  let heroHoldEmotion: HeroStoryEmotion | null = null
  let heroTalkingShot = false
  let heroEmotionTick = 0
  let propsSpawnedFor: string | null = null
  let choiceFov = 50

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
    const spots = deps.worldManager.spotsForArea(placeId)
    if (!spots.length) return null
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
    const starMat = new THREE.MeshBasicMaterial({
      color: 0xffd54f,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    const shape = new THREE.Shape()
    for (let i = 0; i < 10; i++) {
      const ang = (i * Math.PI) / 5 - Math.PI / 2
      const r = i % 2 === 0 ? 0.38 : 0.16
      const sx = Math.cos(ang) * r
      const sy = Math.sin(ang) * r
      if (i === 0) shape.moveTo(sx, sy)
      else shape.lineTo(sx, sy)
    }
    shape.closePath()
    const star = new THREE.Mesh(new THREE.ShapeGeometry(shape), starMat)
    star.name = 'goal-star'
    star.position.y = floatY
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
    g.add(ring, star)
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
    return s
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

  function worldRoot(): THREE.Object3D | null {
    return deps.worldManager.current?.root ?? deps.scene
  }

  function ensureStoryProps(): StoryPropRuntime {
    if (!storyProps) storyProps = createStoryPropRuntime(deps.scene, deps.heroActions)
    return storyProps
  }

  async function spawnEpisodeProps(placeId: string): Promise<void> {
    if (!episode?.props?.length) return
    if (propsSpawnedFor === placeId && storyProps && storyProps.props.size > 0) return
    const runtime = ensureStoryProps()
    await runtime.spawn(episode.props, placeId, (at) => {
      // Nested prop ids resolve after parent spawn; world spots via resolveSpot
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
      let x = spot.x
      let z = spot.z
      // Keep >=0.8 m from hero and already-placed cast
      const blockers: Array<{ x: number; z: number }> = []
      if (hero) blockers.push({ x: hero.x, z: hero.z })
      for (const other of npcs.values()) {
        blockers.push({ x: other.root.position.x, z: other.root.position.z })
      }
      for (let attempt = 0; attempt < 12; attempt++) {
        const clash = blockers.find((o) => Math.hypot(x - o.x, z - o.z) < 0.8)
        if (!clash) break
        const ang = (attempt / 12) * Math.PI * 2
        x = clash.x + Math.cos(ang) * 1.6
        z = clash.z + Math.sin(ang) * 1.6
      }
      // Stand on the floor beside the spot (desk/sofa), never on top of it
      const besideAng = (seen.size % 4) * (Math.PI / 2) + 0.35
      x = spot.x + Math.cos(besideAng) * 0.95
      z = spot.z + Math.sin(besideAng) * 0.95
      const cleared = deps.worldManager.findClearStand({ x, y: floorY, z })
      x = cleared.x
      z = cleared.z
      deps.worldManager.occupyStand?.(x, z)
      const actor = await createNpcActor(id, { x, y: floorY, z }, { child: isChildCharacter(id) })
      if (!actor) continue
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
    else if (!hold) actor.setBehavior({ kind: 'idle' })
  }

  function tickStoryCast(dt: number): void {
    const hero = deps.getPlayer()
    const budget = { used: 0, max: 24 }
    const heroPos = hero?.getPosition().clone() || new THREE.Vector3()
    for (const actor of npcs.values()) {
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

  function standPoint(
    placeId: string,
    spotName: string,
    floorY: number,
  ): { x: number; y: number; z: number } | null {
    const spot = resolveSpot(placeId, spotName)
    if (!spot) return null
    const cleared = deps.worldManager.findClearStand({ x: spot.x, y: floorY, z: spot.z })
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
    if (actor.face) return actor.face
    const speaker = shot.line?.speaker
    if (speaker && canonId(speaker) !== canonId(actor.id)) return speaker
    if (speaker && canonId(speaker) === canonId(actor.id)) {
      return (
        shot.look_at_b ||
        shot.actors?.find((x) => canonId(x.id) !== canonId(actor.id))?.id ||
        (isHeroId(actor.id) ? shot.look_at : 'hero')
      )
    }
    return shot.look_at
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

  function frameShot(shot: CutsceneShot, pan = 0): void {
    const focusId = shot.camera === 'pan' ? shot.pan_from || shot.look_at : shot.look_at
    const lookA =
      subjectOf(focusId) ||
      subjectOf(shot.actors?.[0]?.id) ||
      subjectOf('hero')
    const secondId =
      shot.camera === 'pan' ? shot.pan_to || shot.look_at_b : shot.look_at_b
    const lookB =
      subjectOf(secondId || shot.actors?.[1]?.id) ||
      (shot.camera === 'two_shot' || shot.camera === 'over_shoulder' || shot.camera === 'pan'
        ? subjectOf('hero')
        : null)
    if (!lookA) return
    // Whole scene so walls and props in front of the actors fade.
    applyShotPose(deps.camera, shot.camera, lookA, lookB, pan, deps.scene)
  }

  async function blockShot(shot: CutsceneShot): Promise<void> {
    if (!episode) return
    const placeId = deps.worldManager.current?.placeId ?? episode.place
    const floorY = deps.worldManager.floorY
    const moving: Array<{ id: string; spot: { x: number; y: number; z: number } }> = []
    for (const a of shot.actors || []) {
      if (!a.spot) continue
      const spot = standPoint(placeId, a.spot, floorY)
      if (!spot) continue
      moving.push({ id: a.id, spot })
      if (isHeroId(a.id)) {
        const hero = deps.getPlayer()
        if (!hero) continue
        const p = hero.getPosition().clone()
        if (Math.hypot(spot.x - p.x, spot.z - p.z) >= 0.4) {
          hero.setMovementLocked(false)
          hero.clearNavigateTarget()
          hero.setNavigateTarget(spot.x, spot.y, spot.z)
        }
      } else {
        getNpc(a.id)?.walkTo(spot, undefined, 1.5)
      }
    }
    const t0 = performance.now()
    await new Promise<void>((resolve) => {
      let last = performance.now()
      const tick = (now: number) => {
        const dt = Math.min(0.05, (now - last) / 1000)
        last = now
        tickStoryCast(dt)
        const elapsed = (now - t0) / 1000
        const arrived = moving.every((m) => {
          const sub = subjectOf(m.id)
          if (!sub) return true
          return Math.hypot(sub.position.x - m.spot.x, sub.position.z - m.spot.z) < 0.45
        })
        if (cutsceneSkip || shotAdvance || elapsed >= 1.5 || arrived) {
          resolve()
          return
        }
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    for (const m of moving) {
      if (isHeroId(m.id)) {
        const hero = deps.getPlayer()
        hero?.setPosition(m.spot.x, m.spot.y, m.spot.z)
        hero?.clearNavigateTarget()
        hero?.setMovementLocked(true)
      } else {
        const npc = getNpc(m.id)
        if (!npc) continue
        const d = Math.hypot(npc.root.position.x - m.spot.x, npc.root.position.z - m.spot.z)
        if (d > 0.35) npc.root.position.set(m.spot.x, m.spot.y, m.spot.z)
      }
    }
    // A tap during the walk opens this line. It does not skip the line.
    if (shotAdvance && !cutsceneSkip) shotAdvance = false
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

  function beginShotVoice(shot: CutsceneShot, ov: StoryOverlay): void {
    shotVoiceEnded = true
    shotVoiceEndAt = 0
    if (!shot.line?.text) return
    shotVoiceEnded = false
    const who = displaySpeaker(shot.line.speaker)
    ov.showSubtitle(who, shot.line.text, shot.line.portrait || who, true, () => {
      shotVoiceEnded = true
      shotVoiceEndAt = shotElapsed
    })
  }

  function shotMinDuration(shot: CutsceneShot): number {
    const raw = Number(shot.duration)
    return Number.isFinite(raw) && raw > 0 ? raw : 3.2
  }

  function waitShot(shot: CutsceneShot): Promise<void> {
    shotElapsed = 0.22
    panT = 0
    const minDur = shotMinDuration(shot)
    const maxDur = minDur + 4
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
        if (shot.camera === 'pan') {
          panT = Math.min(1, shotElapsed / Math.max(0.4, minDur))
          frameShot(shot, panT)
        }
        tickStoryCast(dt)
        let endAt = minDur
        if (shot.line?.text) {
          endAt = shotVoiceEnded
            ? Math.min(maxDur, Math.max(minDur, shotVoiceEndAt + 0.6))
            : maxDur
        }
        if (shotElapsed >= endAt) resolve()
        else requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
  }

  async function playCutscene(cut: Cutscene | undefined | null): Promise<void> {
    if (!cut?.shots?.length) return
    const ov = getOverlay()
    phase = cut === episode?.intro_cutscene ? 'intro' : 'outro'
    ;(window as unknown as { __storyPhase?: string }).__storyPhase = phase
    controlLocked = true
    cutsceneDrive = true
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

    for (shotIndex = 0; shotIndex < activeShots.length; shotIndex++) {
      if (cutsceneSkip) break
      const shot = activeShots[shotIndex]
      ov.hideSubtitle()
      await blockShot(shot)
      if (cutsceneSkip) break
      await ov.fadeDip(() => {
        frameShot(shot, 0)
        applyShotPerformance(shot)
        beginShotVoice(shot, ov)
      })
      if (cutsceneSkip) break
      await waitShot(shot)
    }

    ov.hideSkip()
    ov.setCutsceneTap(null)
    ov.hideSubtitle()
    ov.setLetterbox(false)
    clearShotOccluderFades()
    for (const actor of npcs.values()) actor.setPerforming(false)
    const hero = deps.getPlayer()
    hero?.setMovementLocked(false)
    hero?.clearNavigateTarget()
    heroHoldEmotion = null
    heroTalkingShot = false
    const done = cutsceneDone
    cutsceneDone = null
    cutsceneDrive = false
    activeShots = []
    cutsceneSkip = false
    done?.()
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

    // Camera glides to Yusuf first, then the problem card, then control
    const hero = deps.getPlayer()
    if (hero) {
      setPhase('glide')
      deps.camera.glideToFollow(hero.character.root, 1.4)
      await new Promise<void>((resolve) => {
        const start = performance.now()
        const tick = () => {
          if (!deps.camera.isGliding() || performance.now() - start > 4000) {
            deps.camera.endCinematicMode()
            resolve()
            return
          }
          requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      })
    } else {
      deps.camera.endCinematicMode()
    }

    phase = 'problem_card'
    ;(window as unknown as { __storyPhase?: string }).__storyPhase = 'problem_card'
    await getOverlay().showProblemCard(card.title, card.goal)

    controlLocked = false
    gameState.setPhase('playing')
    setPhase('playing')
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
    if (playable && playable !== current) {
      try {
        await deps.goToArea(playable)
      } catch (err) {
        console.warn(`[EpisodePlayer] place "${playable}" failed`, err)
      }
    }

    const placeChanged = Boolean(playable && playable !== current)
    if (placeChanged) propsSpawnedFor = null
    if (placeChanged || npcs.size === 0) await spawnCast(cast)
    else await spawnCast(cast, false)
    const placeNow = deps.worldManager.current?.placeId ?? episode.place
    await spawnEpisodeProps(placeNow)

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

  function waitDialogueDismiss(): Promise<void> {
    return new Promise((resolve) => {
      const btn = document.querySelector('#btn-dialogue-next')
      if (!btn) {
        window.setTimeout(resolve, 900)
        return
      }
      const handler = () => {
        btn.removeEventListener('click', handler)
        resolve()
      }
      btn.addEventListener('click', handler)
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
      npc.root.lookAt(heroPos.x, npcPos.y, heroPos.z)
      hero.character.faceDirection(npcPos.x - heroPos.x, npcPos.z - heroPos.z)
      npc.play('talk')
      applyShotPose(
        deps.camera,
        'two_shot',
        { position: npcPos.clone(), height: 1.35 },
        { position: heroPos.clone(), height: 1.35 },
        0,
        worldRoot(),
      )
    }
  }

  function clearTalkCamera(): void {
    talkingCharacterId = null
    clearShotOccluderFades()
    deps.camera.endCinematicMode()
    const hero = deps.getPlayer()
    if (hero) deps.camera.snapTo(hero.character.root)
  }

  /** Place Yusuf/Mariyam inside the story zone on free floor, facing the cast — never in a doorway. */
  function placeHeroInStoryZone(): void {
    const hero = deps.getPlayer()
    if (!hero || !episode) return
    const floorY = deps.worldManager.floorY
    const placeId = deps.worldManager.current?.placeId ?? episode.place
    const zoneId = episode.zone || ''

    let x = 0
    let z = 0
    let found = false

    // Prefer authored story zone centre (not a door)
    try {
      const zones = deps.worldManager.zones?.zonesForArea?.(placeId) || []
      const zone =
        zones.find(
          (zn) =>
            zn.id === zoneId ||
            zn.id.endsWith(`_${zoneId}`) ||
            zn.label?.toLowerCase() === zoneId.toLowerCase() ||
            (zoneId && zn.id.toLowerCase().includes(zoneId.toLowerCase())),
        ) || zones.find((zn) => !/door|exit|entrance|link/i.test(zn.id + zn.label))
      if (zone) {
        x = zone.center.x
        z = zone.center.z
        found = true
      }
    } catch {
      /* zones API optional */
    }

    // Else stand near the cast centroid
    if (!found && npcs.size) {
      let sx = 0
      let sz = 0
      for (const n of npcs.values()) {
        sx += n.root.position.x
        sz += n.root.position.z
      }
      x = sx / npcs.size
      z = sz / npcs.size + 1.6
      found = true
    }

    if (!found) {
      const safe =
        resolveSpot(placeId, 'desk_row_3') ||
        resolveSpot(placeId, 'table') ||
        resolveSpot(placeId, 'rug')
      if (safe && !/door|entrance|exit/i.test(safe.name)) {
        x = safe.x
        z = safe.z
        found = true
      }
    }

    if (!found) return
    const cleared = deps.worldManager.findClearStand({ x, y: floorY, z })
    hero.setPosition(cleared.x, floorY, cleared.z)
    deps.worldManager.occupyStand?.(cleared.x, cleared.z)

    // Face the cast
    if (npcs.size) {
      let sx = 0
      let sz = 0
      for (const n of npcs.values()) {
        sx += n.root.position.x
        sz += n.root.position.z
      }
      const cx = sx / npcs.size
      const cz = sz / npcs.size
      hero.character.faceDirection(cx - cleared.x, cz - cleared.z)
    }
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
          npc.root.lookAt(hp.x, npc.root.position.y, hp.z)
        }
      }
      const shown = displaySpeaker(speaker)
      const isNarrator = !speaker || /^narrator$/i.test(speaker)
      deps.ui.showDialogue({
        speaker: isNarrator ? undefined : shown,
        portrait: line.portrait || (isNarrator ? undefined : shown),
        text: line.text,
        narrator: isNarrator,
      })
      await waitDialogueDismiss()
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
        points += opt.points ?? 0
        if (opt.ending) chosenEnding = opt.ending
        if (opt.response) {
          deps.ui.showDialogue({ text: opt.response, narrator: true })
          gameState.setPhase('dialogue')
          await waitDialogueDismiss()
          deps.ui.hideDialogue()
        }
        if (opt.next && opt.next !== 'end') {
          clearTalkCamera()
          document.body.classList.remove('story-talking')
          controlLocked = false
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
    controlLocked = false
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
    return 'wave'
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
      const hero = deps.getPlayer()
      hero?.setMovementLocked(false)
      deps.camera.endCinematicMode()
      if (hero) deps.camera.snapTo(hero.character.root)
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
    let voiceDone = false
    ov.showSubtitle(heroDisplayName(), think, heroDisplayName(), true, () => {
      voiceDone = true
    })
    await zoomOnHero(1.2)
    const started = performance.now()
    await new Promise<void>((resolve) => {
      const tick = () => {
        const elapsed = (performance.now() - started) / 1000
        if ((voiceDone && elapsed >= 0.6) || elapsed >= 4.5) resolve()
        else requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    ov.hideSubtitle()
    return ov.showBigChoices(cardPrompt, options)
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
          getOverlay().showActionPrompt(labels[step.type] || step.type, () => {
            if (step.type === 'wave') deps.heroActions.tryWave()
            else deps.heroActions.tryJump()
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
          const setPts = opt.set
            ? Object.values(opt.set).reduce((a, b) => a + Math.max(0, Number(b) || 0), 0)
            : 0
          points += opt.points ?? setPts
          if ((opt.points ?? setPts) > 0) {
            gameState.addStars(Math.max(1, Math.round((opt.points ?? setPts) / 3)))
            deps.ui.setStars(gameState.stars, true)
            sound.play('reward')
          } else sound.play('wrong_soft')
          if (opt.ending) chosenEnding = opt.ending
          if (opt.response) {
            deps.ui.showDialogue({ text: opt.response, narrator: true })
            gameState.setPhase('dialogue')
            await waitDialogueDismiss()
            deps.ui.hideDialogue()
          }
          controlLocked = false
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
        controlLocked = false
        gameState.setPhase('playing')
        setPhase('playing')
        completeStep(step)
        break
      }
      case 'narrate': {
        const who = displaySpeaker(step.speaker)
        deps.ui.showDialogue({
          text: step.text || '',
          speaker: who && !/^narrator$/i.test(who) ? who : undefined,
          narrator: !step.speaker || /^narrator$/i.test(String(step.speaker)),
        })
        gameState.setPhase('dialogue')
        await waitDialogueDismiss()
        deps.ui.hideDialogue()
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
      completeStep(step)
    })()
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
        deps.ui.showDialogue({ text: body, narrator: true })
        gameState.setPhase('dialogue')
        await waitDialogueDismiss()
        deps.ui.hideDialogue()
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
    controlLocked = true

    if (ending?.outro_cutscene?.shots?.length) {
      await playCutscene(ending.outro_cutscene)
    } else if (ending?.text) {
      deps.getPlayer()?.setMovementLocked(false)
      deps.ui.showDialogue({
        text: ending.text,
        narrator: true,
      })
      gameState.setPhase('dialogue')
      await waitDialogueDismiss()
      deps.ui.hideDialogue()
    }

    // Reflection moment: verified hadith card (skip silently if none verified)
    const hadith = await fetchFirstVerifiedHadith(deps.agent, episode.hadith_ids)
    await showHadithAndReflection({
      hadith,
      reflectionQuestion: episode.reflection_question,
      minThinkSeconds: 5,
    })

    active = false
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

    await deps.agent.sendEvents(episode.recipe_id, events)
    const end = await deps.agent.endSession(episode.recipe_id)
    const stars = Math.max(
      1,
      Math.min(5, Math.round((end.points || points) / 2) || gameState.stars || 1),
    )
    gameState.setPhase('reward')
    deps.getPlayer()?.setMovementLocked(false)
    deps.ui.hideHud()
    getOverlay().dispose()
    overlay = null
    const q = end.question || episode.reflection_question || ''
    const mission = episode.real_life_mission ? `\n\nTry at home: ${episode.real_life_mission}` : ''
    const body = q
      ? `${end.reflection_text}\n\n${q}${mission}`
      : `${end.reflection_text || ending?.text || ''}${mission}`
    deps.ui.showReward(stars, episode.value ?? 'Kindness', ending?.title || 'Well done!', body)
    sound.play('level_complete')
  }

  function updateGuideArrow(dt: number): void {
    const player = deps.getPlayer()
    if (!player || !marker) {
      getOverlay().setScreenArrow(0, 0, false)
      return
    }
    const pos = player.getPosition()
    const target = marker.position
    const dx = target.x - pos.x
    const dz = target.z - pos.z
    const dist = Math.hypot(dx, dz)
    // World arrow
    if (dist > 1.2) {
      if (!guideArrow) {
        const dir = new THREE.Vector3(dx, 0, dz).normalize()
        guideArrow = new THREE.ArrowHelper(
          dir,
          pos.clone().add(new THREE.Vector3(0, 1.3, 0)),
          1.2,
          0xffca28,
          0.32,
          0.22,
        )
        deps.scene.add(guideArrow)
      } else {
        const dir = new THREE.Vector3(dx, 0, dz).normalize()
        guideArrow.position.copy(pos).add(new THREE.Vector3(0, 1.3, 0))
        guideArrow.setDirection(dir)
      }
    } else if (guideArrow) {
      deps.scene.remove(guideArrow)
      guideArrow.dispose()
      guideArrow = null
    }

    // Screen-space chevron toward marker
    const cam = deps.camera.camera
    const projected = target.clone()
    projected.y += 1.2
    projected.project(cam)
    const x = (projected.x * 0.5 + 0.5) * window.innerWidth
    const y = (-projected.y * 0.5 + 0.5) * window.innerHeight
    const onScreen = projected.z < 1 && x > 0 && x < window.innerWidth && y > 0 && y < window.innerHeight
    getOverlay().setScreenArrow(x, Math.max(40, y - 30), dist > 1.4 && onScreen)

    // Pulse marker
    marker.userData.bob = ((marker.userData.bob as number) || 0) + dt
    const baseY = (marker.userData.baseFloatY as number) || 2.15
    const star = marker.getObjectByName('goal-star')
    if (star) {
      star.position.y = baseY + Math.sin(marker.userData.bob * 3) * 0.12
      star.lookAt(cam.position.x, marker.position.y + baseY, cam.position.z)
    }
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
    const add = (speaker: string | undefined, text: string | undefined) => {
      const line = (text || '').trim()
      if (!line) return
      const who = displaySpeaker(speaker || '')
      if (!who || /^narrator$/i.test(who)) return
      out.push({ speaker: who, text: line })
    }
    const cut = (c: Cutscene | undefined) => {
      for (const shot of c?.shots || []) {
        if (shot.line) add(shot.line.speaker, shot.line.text)
      }
    }
    cut(ep.intro_cutscene)
    for (const ending of ep.endings || []) cut(ending.outro_cutscene)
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
    await preloadNpcModels(collectCastIds(ep))
    deps.ui.setLoadingProgress(0.62)
    await Promise.all((ep.props || []).map((p) => loadPropModel(p.prop)))
    deps.ui.setLoadingProgress(0.78)
    await preloadVoiceLines(collectVoiceLines(ep))
  }

  return {
    async start(next: EpisodeV3): Promise<void> {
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
      if (!ready.recipe_id && ready.episode_id) ready.recipe_id = ready.episode_id
      episode = ready
      events = []
      points = 0
      chosenEnding = null
      valueScores = {}
      sitHoldStep = null
      sitHoldUntil = 0
      completedStepKeys.clear()
      stepBusy = false
      clearMarker()
      document.body.classList.remove('story-talking')
      startedAt = performance.now()
      active = true
      controlLocked = true
      setPhase('starting')
      heroActionUnsub?.()
      heroActionUnsub = deps.heroActions.on(onHeroAction)
      getOverlay()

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
      await preloadEpisodeAssets(ready, deps.worldManager.current?.placeId || place)
      deps.ui.setLoadingProgress(0.9)
      deps.ui.setStars(gameState.stars)

      // Place cast before intro so shots can frame them acting the problem
      await spawnCast(
        cast.length
          ? cast
          : (ready.cast || [])
              .filter((c) => c.spot)
              .map((c) => ({ name: c.name, spot: c.spot!, anim: c.anim, feeling: c.feeling })),
      )
      await spawnEpisodeProps(deps.worldManager.current?.placeId || place)
      deps.ui.setLoadingProgress(1)
      deps.ui.hideLoading()

      // Inside the story zone on free floor, facing the cast — never a doorway
      placeHeroInStoryZone()
      callSetStoryArea(ready.zone || ready.place || null)

      log('adventure_start', { detail: ready.recipe_id })
      // Cast acts out the problem first (emotions + voices + cameras)
      await playCutscene(ready.intro_cutscene)
      // Then camera glides to Yusuf, problem card, child takes control
      await showProblemAndGlide()
      await beginScene(0)
    },

    update(dt: number): void {
      if (!active || !episode) return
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

      if (cutsceneDrive) return

      const player = deps.getPlayer()
      if (!player) return
      const pos = player.getPosition()

      // During glide, keep following blend alive
      if (phase === 'glide' || deps.camera.isGliding()) {
        deps.camera.follow(player.character.root, dt)
      } else if (!deps.camera.isCinematic()) {
        // Follow is normally driven by main loop; when cinematic talk, skip
      } else if (phase === 'talk') {
        // keep framed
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

        actor.update(dt, {
          heroPos: pos,
          camPos: deps.camera.camera.position,
          talking: isTalk,
          follow: isFollow && !followDest,
          animateBudget: budget,
        })
      }

      if (controlLocked && phase !== 'find') return

      updateGuideArrow(dt)

      const scene = episode.scenes[sceneIndex]
      const step = scene?.steps?.[stepIndex]
      if (!step) return

      if (step.type === 'go_to' && marker) {
        if (pos.distanceTo(marker.position) < 1.15) {
          sound.play('chime', 0.4)
          completeStep(step)
          return
        }
      }

      if (step.type === 'inspect' || (step.type === 'spot_the_problem' && awaitingHeroAction)) {
        if (marker && pos.distanceTo(marker.position) < 1.3) {
          if (deps.input.consumeInteract() || deps.heroActions.consumeActionButton()) {
            const text = step.text || step.hint || 'You take a closer look.'
            void (async () => {
              awaitingHeroAction = null
              deps.ui.showDialogue({ text, narrator: true })
              gameState.setPhase('dialogue')
              await waitDialogueDismiss()
              deps.ui.hideDialogue()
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
        if (step.type === 'wave' && deps.input.consumeWave()) deps.heroActions.tryWave()
        if (step.type === 'jump' && deps.input.consumeJump()) deps.heroActions.tryJump()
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
    getEvents: () => [...events],
    getNpc,
    setStoryNpcHook(cb) {
      onStoryNpcCount = cb
    },
    getPhase: () => phase,
    dispose(): void {
      active = false
      stepBusy = false
      document.body.classList.remove('story-talking')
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
