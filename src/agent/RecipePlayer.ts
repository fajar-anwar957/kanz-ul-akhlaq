import * as THREE from 'three'
import type { UIController } from '../ui/ui'
import type { WorldManager } from '../world/WorldManager'
import type { PlayerController } from '../engine/player'
import type { CameraRig } from '../engine/camera'
import type { InputController } from '../engine/input'
import { sound } from '../audio/sound'
import { gameState } from '../state/gameState'
import type { PlayEvent, RecipeScene, RecipeStep, SceneRecipe } from './types'
// RecipeScene used for activity_zone resolution
import type { AgentClient } from './AgentClient'
import { mapSpotName, resolvePlayablePlace } from './normalizeRecipe'
import { createNpcActor, type NpcActor, isChildCharacter } from '../game/npcActor'
import type { HeroActions, HeroActionEvent } from '../game/heroActions'
import type { ActionFeedback } from '../game/actionFeedback'
import type { InspectorController } from '../game/agentInspector'
import type { ActivityZoneRef } from './types'
import { createEpisodePlayer, isEpisodeV3, type EpisodePlayer } from '../story'
import type { EpisodeV3 } from '../story/types'

export interface RecipePlayerDeps {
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
  inspector?: InspectorController
}

export interface RecipePlayer {
  start(recipe: SceneRecipe): Promise<void>
  update(dt: number): void
  isActive(): boolean
  currentHint(): string
  getEvents(): PlayEvent[]
  getNpc(id: string): NpcActor | undefined
  /** Tell the living-world system how many story NPCs are animating. */
  setStoryNpcHook(cb: ((n: number) => void) | null): void
  /** Story phase when playing a v3 episode (for tests / proof). */
  getStoryPhase(): string | null
  /** Story tap-to-walk. True when the story handled the tap. */
  tapGoal(x: number, y: number, z: number): boolean
  dispose(): void
}

const PLACE_SPOT_ALIASES: Record<string, string[]> = {
  table: ['table', 'desk', 'counter', 'centre', 'center', 'front', 'kitchen_table'],
  sofa: ['sofa', 'bench', 'left', 'sit'],
  door: ['door', 'gate', 'entrance', 'exit', 'right', 'home_door', 'classroom_door', 'neighbour_door'],
  courtyard: ['courtyard', 'path', 'street', 'yard', 'back', 'garden_corner'],
  prayer_mat: ['prayer_mat', 'mihrab', 'mat'],
  bench: ['bench', 'sofa', 'park_bench'],
  gate: ['gate', 'door', 'entrance', 'school_gate'],
  street: ['street', 'path', 'courtyard', 'neighbour_door'],
  market: ['market', 'street', 'counter'],
  park: ['park', 'tree', 'swing', 'park_bench', 'bench'],
  counter: ['counter', 'table', 'market'],
  mihrab: ['mihrab', 'prayer_mat'],
  entrance: ['entrance', 'door', 'gate'],
  school_gate: ['gate', 'door'],
  kitchen_table: ['table'],
  park_bench: ['park', 'bench'],
  neighbour_door: ['street', 'door'],
  garden_corner: ['courtyard', 'path'],
  swing: ['park', 'tree'],
  home_door: ['door'],
}

export function createRecipePlayer(deps: RecipePlayerDeps): RecipePlayer {
  let recipe: SceneRecipe | null = null
  let sceneIndex = 0
  let stepIndex = 0
  let active = false
  let startedAt = 0
  let events: PlayEvent[] = []
  let hintsUsed = 0
  let points = 0
  let marker: THREE.Group | null = null
  let npcRoot = new THREE.Group()
  const npcs = new Map<string, NpcActor>()
  let followCharacterId: string | null = null
  let talkingCharacterId: string | null = null
  let awaitingChoice = false
  let talkReady = false
  let clickTarget: string | null = null
  let onStoryNpcCount: ((n: number) => void) | null = null
  let unfinishedFields: string[] = []
  let awaitingHeroAction: RecipeStep | null = null
  let heroActionUnsub: (() => void) | null = null
  let zoneRing: THREE.Mesh | null = null
  let zoneGuide: THREE.ArrowHelper | null = null
  let activeZone: {
    id: string
    label: string
    centre: THREE.Vector3
    radius: number
    hint: string
  } | null = null
  let outsideZoneHintAt = 0
  let stepDoneCount = 0
  let worldIndexZones: Record<string, ActivityZoneRef[]> | null = null
  /** v3 cartoon player — used when recipe.version >= 3 */
  let episodePlayer: EpisodePlayer | null = null

  function ensureEpisodePlayer(): EpisodePlayer {
    if (!episodePlayer) {
      episodePlayer = createEpisodePlayer({
        worldManager: deps.worldManager,
        getPlayer: deps.getPlayer,
        camera: deps.camera,
        ui: deps.ui,
        input: deps.input,
        agent: deps.agent,
        scene: deps.scene,
        goToArea: deps.goToArea,
        heroActions: deps.heroActions,
        actionFeedback: deps.actionFeedback,
      })
      if (onStoryNpcCount) episodePlayer.setStoryNpcHook(onStoryNpcCount)
    }
    return episodePlayer
  }

  async function loadWorldZones(): Promise<void> {
    if (worldIndexZones) return
    try {
      const res = await fetch('/worlds/world_index.json')
      const data = (await res.json()) as {
        places?: Array<{ id: string; activity_zones?: ActivityZoneRef[] }>
      }
      const map: Record<string, ActivityZoneRef[]> = {}
      for (const p of data.places || []) {
        map[p.id] = (p.activity_zones || []) as ActivityZoneRef[]
      }
      worldIndexZones = map
    } catch {
      worldIndexZones = {}
    }
  }

  function clearZoneVisuals(): void {
    if (zoneRing) {
      deps.scene.remove(zoneRing)
      zoneRing.geometry.dispose()
      ;(zoneRing.material as THREE.Material).dispose()
      zoneRing = null
    }
    if (zoneGuide) {
      deps.scene.remove(zoneGuide)
      zoneGuide.dispose()
      zoneGuide = null
    }
  }

  function resolveZone(
    placeId: string,
    scene: RecipeScene,
  ): { id: string; label: string; centre: THREE.Vector3; radius: number; hint: string } | null {
    const zones = worldIndexZones?.[placeId] || worldIndexZones?.[placeId.replace(/_interior$/, '')] || []
    const ref = scene.activity_zone
    let hit: ActivityZoneRef | undefined
    if (typeof ref === 'string') {
      hit = zones.find((z) => z.id === ref) || { id: ref }
    } else if (ref && typeof ref === 'object') {
      hit = ref
    } else {
      hit = zones[0]
    }
    if (!hit) return null
    const full = zones.find((z) => z.id === hit!.id) || hit
    const c = full.centre || { x: 0, y: 0, z: 0 }
    return {
      id: String(full.id),
      label: String(full.label || full.id),
      centre: new THREE.Vector3(c.x || 0, c.y || 0.02, c.z || 0),
      radius: Math.min(8, Math.max(4, Number(full.radius) || 5.5)),
      hint: String(full.hint || `${full.label || full.id} is waiting for you!`),
    }
  }

  function showZone(zone: NonNullable<typeof activeZone>): void {
    clearZoneVisuals()
    activeZone = zone
    const geo = new THREE.RingGeometry(Math.max(0.4, zone.radius - 0.25), zone.radius, 64)
    const mat = new THREE.MeshBasicMaterial({
      color: 0x4fc3f7,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    zoneRing = new THREE.Mesh(geo, mat)
    zoneRing.rotation.x = -Math.PI / 2
    zoneRing.position.copy(zone.centre)
    zoneRing.position.y = 0.04
    deps.scene.add(zoneRing)
    deps.inspector?.setZone(zone.id, zone.hint)
  }

  function matchesStepAction(step: RecipeStep, ev: HeroActionEvent): boolean {
    if (step.type !== ev.type) {
      if (step.type === 'give_item' && ev.type === 'give') return true
      if (step.type === 'pick_up' && ev.type === 'pick_up') return true
      if (step.type === 'put_down' && (ev.type === 'put_down' || ev.type === 'pick_up' || ev.type === 'give'))
        return true
      if (step.type === 'help_up' && (ev.type === 'talk' || ev.type === 'give')) return true
      return false
    }
    if (step.spot && ev.spot && mapSpotName(step.spot) !== mapSpotName(ev.spot)) return false
    if (
      step.character &&
      ev.characterId &&
      String(step.character).toLowerCase() !== String(ev.characterId).toLowerCase()
    ) {
      return false
    }
  if (step.item && ev.item && step.item !== ev.item) return false
    return true
  }

  function onHeroAction(ev: HeroActionEvent): void {
    if (!awaitingHeroAction || !active) return
    if (!matchesStepAction(awaitingHeroAction, ev)) return
    const step = awaitingHeroAction
    awaitingHeroAction = null
    deps.heroActions.setInteractFilter(null)
    sound.play('chime', 0.4)
    points += step.points ?? 3
    const player = deps.getPlayer()
    if (player && deps.actionFeedback) {
      if (ev.type === 'pick_up') {
        deps.actionFeedback.attachCarried(ev.item || ev.objectId || 'item', player.character.root)
      }
      if (ev.type === 'give' || ev.type === 'put_down' || step.type === 'put_down') {
        deps.actionFeedback.clearCarried()
        deps.actionFeedback.celebratePlace(player.getPosition())
      } else {
        deps.actionFeedback.sparkleAt(player.getPosition().clone().add(new THREE.Vector3(0, 0.2, 0)))
      }
    }
    deps.inspector?.pushEvent(`${ev.type}${ev.item ? ` ${ev.item}` : ''}${ev.characterId ? ` → ${ev.characterId}` : ''}`)
    completeStep(step)
  }

  function log(type: string, extra: Partial<PlayEvent> = {}): void {
    if (!recipe) return
    events.push({
      t: (performance.now() - startedAt) / 1000,
      type,
      hints_used: hintsUsed,
      ...extra,
    })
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

  function resolveSpotName(placeId: string, spotName: string): { x: number; y: number; z: number; name: string } | null {
    const basePlace = placeId.endsWith('_interior') ? placeId.slice(0, -'_interior'.length) : placeId
    const spots = deps.worldManager.spotsForArea(placeId)
    if (!spots.length) {
      console.warn(`[RecipePlayer] no spots for place "${placeId}"`)
      return null
    }

    const mapped = mapSpotName(spotName)
    const wanted = mapped.toLowerCase()
    const exact = spots.find(
      (s) =>
        s.label.toLowerCase() === wanted ||
        s.id.toLowerCase() === wanted ||
        s.id.toLowerCase().endsWith(`_${wanted}`) ||
        s.label.toLowerCase() === spotName.toLowerCase(),
    )
    if (exact) return { ...scalePos(exact.position), name: exact.label }

    const aliases = [
      ...(PLACE_SPOT_ALIASES[wanted] ?? []),
      ...(PLACE_SPOT_ALIASES[spotName.toLowerCase()] ?? []),
      wanted,
    ]
    for (const alias of aliases) {
      const hit = spots.find(
        (s) =>
          s.label.toLowerCase() === alias ||
          s.id.toLowerCase().includes(alias) ||
          s.label.toLowerCase().includes(alias),
      )
      if (hit) {
        console.warn(
          `[RecipePlayer] spot "${spotName}" missing in ${basePlace} — using nearest "${hit.label}"`,
        )
        return { ...scalePos(hit.position), name: hit.label }
      }
    }

    const fallback = spots[0]
    console.warn(`[RecipePlayer] spot "${spotName}" missing in ${basePlace} — using "${fallback.label}"`)
    return { ...scalePos(fallback.position), name: fallback.label }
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
  }

  function showMarkerAt(
    pos: { x: number; y: number; z: number },
    floatY = 2.15,
    opts?: { allowOnHero?: boolean },
  ): void {
    clearMarker()
    const g = new THREE.Group()
    g.name = 'recipe-glow-marker'
    // Floating star marks a GOAL spot — never sit on Yusuf/Mariyam's head
    let x = pos.x
    let z = pos.z
    const hero = deps.getPlayer()
    if (hero && !opts?.allowOnHero) {
      const hp = hero.getPosition()
      const d = Math.hypot(x - hp.x, z - hp.z)
      if (d < 0.9) {
        const facing = hero.character.root.rotation.y
        x = hp.x + Math.sin(facing) * 1.6
        z = hp.z + Math.cos(facing) * 1.6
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
    const spikes = 5
    for (let i = 0; i < spikes * 2; i++) {
      const ang = (i * Math.PI) / spikes - Math.PI / 2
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
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 12, 12),
      new THREE.MeshBasicMaterial({
        color: 0xfff59d,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      }),
    )
    glow.name = 'goal-glow'
    glow.position.y = floatY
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
    g.add(ring, glow, star)
    g.position.set(x, pos.y, z)
    g.userData.bob = 0
    g.userData.baseFloatY = floatY
    marker = g
    deps.scene.add(marker)
  }

  function showMarkerOnCharacter(characterId: string): void {
    // Never put the goal star on the playable heroes; hide when no valid target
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

  function clearNpcs(): void {
    for (const actor of npcs.values()) {
      actor.dispose()
    }
    npcs.clear()
    npcRoot.clear()
    followCharacterId = null
    talkingCharacterId = null
    onStoryNpcCount?.(0)
  }

  function spawnCharacters(list: RecipeScene['characters'] | SceneRecipe['characters']): void {
    clearNpcs()
    if (!recipe || !list?.length) return
    const placeId = deps.worldManager.current?.placeId ?? recipe.place
    npcRoot = new THREE.Group()
    npcRoot.name = 'recipe-npcs'
    deps.scene.add(npcRoot)

    const hero = deps.getPlayer()?.getPosition()
    const cam = deps.camera.camera.position
    const floorY = deps.worldManager.floorY

    void (async () => {
      for (const ch of list) {
        if (ch.id === 'hero') continue
        const spot = resolveSpotName(placeId, ch.spot)
        if (!spot) continue
        let x = spot.x
        let y = Number.isFinite(spot.y) ? spot.y : floorY
        let z = spot.z

        // Keep characters inside the active activity zone
        if (activeZone) {
          const dx = x - activeZone.centre.x
          const dz = z - activeZone.centre.z
          const dist = Math.hypot(dx, dz)
          const maxR = Math.max(1.2, activeZone.radius * 0.75)
          if (dist > maxR) {
            const scale = maxR / (dist || 1)
            x = activeZone.centre.x + dx * scale
            z = activeZone.centre.z + dz * scale
          }
        }

        // Keep NPCs ≥2 m from the hero and off the camera→hero line
        if (hero) {
          const pushed = pushNpcClearOfHeroAndCamera(
            { x, y, z },
            hero,
            cam,
            2,
          )
          x = pushed.x
          y = pushed.y
          z = pushed.z
        }

        if (npcs.has(ch.id) || [...npcs.keys()].some((k) => k.toLowerCase() === ch.id.toLowerCase())) {
          continue
        }

        const actor = await createNpcActor(
          ch.id,
          { x, y: floorY, z },
          { child: isChildCharacter(ch.id) },
        )
        if (!actor) continue
        if (hero) {
          actor.root.lookAt(hero.x, floorY, hero.z)
        }

        // Bilal (and friends) patrol 2–3 nearby spots so they never stand frozen
        const idLower = ch.id.toLowerCase()
        if (idLower.includes('bilal') || idLower.includes('friend')) {
          actor.setBehavior({
            kind: 'patrol',
            points: [
              { x, y: floorY, z },
              { x: x + 1.4, y: floorY, z: z - 0.8 },
              { x: x - 1.1, y: floorY, z: z + 0.6 },
            ],
            speed: 1.05,
          })
        } else {
          const anim = (ch.animation ?? ch.mood ?? 'idle').toLowerCase()
          if (anim.includes('wave')) actor.play('wave')
          else if (anim.includes('nod')) actor.play('nod')
          else if (anim.includes('point')) actor.play('point')
          else if (anim.includes('talk')) actor.play('talk')
          else if (anim.includes('sit')) actor.setBehavior({ kind: 'sit' })
          else if (anim.includes('stand')) actor.stand()
          else actor.setBehavior({ kind: 'idle' })
        }

        npcRoot.add(actor.root)
        npcs.set(ch.id, actor)
      }
      onStoryNpcCount?.(npcs.size)
    })()
  }

  function getNpc(id: string): NpcActor | undefined {
    if (!id) return undefined
    const direct = npcs.get(id)
    if (direct) return direct
    const lower = id.toLowerCase()
    for (const [k, v] of npcs) {
      if (k.toLowerCase() === lower) return v
    }
    return undefined
  }

  function pushNpcClearOfHeroAndCamera(
    spot: { x: number; y: number; z: number },
    hero: THREE.Vector3,
    cam: THREE.Vector3,
    minDist: number,
  ): { x: number; y: number; z: number } {
    let x = spot.x
    let z = spot.z
    const y = spot.y

    for (let i = 0; i < 12; i++) {
      const dx = x - hero.x
      const dz = z - hero.z
      const d = Math.hypot(dx, dz)
      if (d < minDist) {
        if (d < 0.05) {
          x = hero.x + minDist
          z = hero.z
        } else {
          const s = minDist / d
          x = hero.x + dx * s
          z = hero.z + dz * s
        }
      }

      // If on the camera→hero segment, shove sideways
      const hx = hero.x - cam.x
      const hz = hero.z - cam.z
      const len = Math.hypot(hx, hz)
      if (len > 0.2) {
        const inv = 1 / len
        const t = THREE.MathUtils.clamp(((x - cam.x) * hx + (z - cam.z) * hz) * inv * inv, 0, 1)
        const cx = cam.x + hx * t
        const cz = cam.z + hz * t
        const lateral = Math.hypot(x - cx, z - cz)
        if (lateral < 0.9) {
          const sx = -hz * inv
          const sz = hx * inv
          x = cx + sx * 1.2
          z = cz + sz * 1.2
        }
      }

      if (Math.hypot(x - hero.x, z - hero.z) >= minDist) break
    }

    return { x, y, z }
  }

  /** Two-shot conversation camera: frame hero + speaker, face each other, play talk. */
  function frameConversation(speakerRaw: string | undefined | null): void {
    const speakerName = String(speakerRaw ?? '').trim()
    const hero = deps.getPlayer()
    if (!hero) return
    const heroPos = hero.getPosition()

    let npc: NpcActor | undefined
    if (speakerName && speakerName.toLowerCase() !== 'hero' && speakerName.toLowerCase() !== 'narrator') {
      npc = npcs.get(speakerName)
      if (!npc) {
        for (const [id, a] of npcs) {
          if (id.toLowerCase() === speakerName.toLowerCase()) {
            npc = a
            break
          }
        }
      }
    }
    // Fallback: nearest story NPC
    if (!npc) {
      let bestD = Infinity
      for (const a of npcs.values()) {
        const d = a.root.position.distanceToSquared(heroPos)
        if (d < bestD) {
          bestD = d
          npc = a
        }
      }
    }
    if (!npc) {
      clearConversationCamera()
      return
    }

    talkingCharacterId = npc.id
    const npcPos = npc.root.position.clone()
    // Face each other
    npc.root.lookAt(heroPos.x, npcPos.y, heroPos.z)
    hero.character.faceDirection(npcPos.x - heroPos.x, npcPos.z - heroPos.z)
    const isHeroSpeaking = speakerName.toLowerCase() === 'hero'
    if (isHeroSpeaking) {
      hero.character.playAction('talk')
      npc.play('idle')
    } else {
      npc.play('talk')
      try {
        hero.character.playAction('idle')
      } catch {
        /* ignore */
      }
    }

    const mid = new THREE.Vector3(
      (heroPos.x + npcPos.x) * 0.5,
      Math.max(heroPos.y, npcPos.y) + 1.15,
      (heroPos.z + npcPos.z) * 0.5,
    )
    const side = new THREE.Vector3(npcPos.x - heroPos.x, 0, npcPos.z - heroPos.z)
    if (side.lengthSq() < 0.01) side.set(1, 0, 0)
    side.normalize()
    const camRight = new THREE.Vector3(-side.z, 0, side.x).multiplyScalar(2.4)
    const camPos = mid.clone().add(camRight).add(new THREE.Vector3(0, 0.55, 0))
    deps.camera.setWorldPose(camPos, mid)
  }

  function clearConversationCamera(): void {
    talkingCharacterId = null
    deps.camera.endCinematicMode()
    const hero = deps.getPlayer()
    try {
      hero?.character.playAction('idle')
    } catch {
      /* ignore */
    }
  }

  async function beginScene(index: number): Promise<void> {
    if (!recipe) return
    sceneIndex = index
    stepIndex = 0
    awaitingChoice = false
    talkReady = false
    clickTarget = null
    const scene = recipe.scenes[index]
    if (!scene) {
      await finishAdventure()
      return
    }

    await loadWorldZones()
    const cast = scene.characters?.length ? scene.characters : recipe.characters
    const sceneSpots = [
      ...(cast || []).map((c) => c.spot),
      ...((scene.steps || []).map((s) => s.spot || s.target) as Array<string | undefined>),
    ]
    const playable = resolvePlayablePlace(scene.place || recipe.place, {
      spots: sceneSpots,
      characters: cast,
    })
    const current = deps.worldManager.current?.placeId
    if (playable && playable !== current) {
      try {
        await deps.goToArea(playable)
      } catch (err) {
        console.warn(`[RecipePlayer] scene place "${playable}" failed`, err)
      }
    }

    // Soft activity zone: ring + hero starts at the edge facing the centre
    const placeId = deps.worldManager.current?.placeId || playable || 'home'
    const zone = resolveZone(placeId, scene)
    if (zone) {
      showZone(zone)
      const hero = deps.getPlayer()
      if (hero) {
        const edge = zone.centre.clone()
        edge.x += zone.radius * 0.85
        edge.y = hero.getPosition().y
        hero.setPosition(edge.x, edge.y, edge.z)
        // Face the zone centre without blocking movement
        try {
          hero.character.faceDirection(zone.centre.x - edge.x, zone.centre.z - edge.z)
        } catch {
          /* ignore */
        }
      }
    } else {
      clearZoneVisuals()
      activeZone = null
      deps.inspector?.setZone(null)
    }

    spawnCharacters(cast)

    // Always show the story goal after a place load — never leave place welcome text.
    const storyGoal =
      scene.goal ||
      (index === 0 ? recipe.intro_text : '') ||
      recipe.summary ||
      'Be kind and help!'
    gameState.currentTask = storyGoal
    deps.ui.setTaskPanel({
      title: recipe.title ?? recipe.summary,
      goal: storyGoal,
      step: index + 1,
      total: Math.max(1, recipe.scenes?.length ?? 1),
    })

    const playSceneDialogueThenSteps = () => {
      if (scene.dialogue?.length) {
        let i = 0
        const showNext = () => {
          if (!scene.dialogue || i >= scene.dialogue.length) {
            clearConversationCamera()
            gameState.setPhase('playing')
            deps.ui.hideDialogue()
            void runCurrentStep()
            return
          }
          const line = scene.dialogue[i++]
          const speaker = (line.speaker ?? '').trim()
          const isNarrator = !speaker || speaker.toLowerCase() === 'narrator'
          if (!isNarrator) frameConversation(speaker)
          deps.ui.showDialogue({
            speaker: speaker && speaker.toLowerCase() !== 'hero' ? speaker : undefined,
            portrait:
              line.portrait ||
              (speaker && speaker.toLowerCase() !== 'hero' ? speaker : undefined),
            text: line.text,
            narrator: isNarrator,
          })
          gameState.setPhase('dialogue')
          waitForDialogueDismiss().then(showNext)
        }
        showNext()
        return
      }
      void runCurrentStep()
    }

    if (scene.narration) {
      if (!scene.goal) deps.ui.setTask(scene.narration)
      deps.ui.showDialogue({
        text: scene.narration,
        narrator: true,
      })
      gameState.setPhase('dialogue')
      waitForDialogueDismiss().then(() => {
        clearConversationCamera()
        deps.ui.hideDialogue()
        playSceneDialogueThenSteps()
      })
      return
    }

    playSceneDialogueThenSteps()
  }

  function waitForDialogueDismiss(): Promise<void> {
    return new Promise((resolve) => {
      const btn = document.querySelector('#btn-dialogue-next')
      if (!btn) {
        window.setTimeout(resolve, 800)
        return
      }
      const handler = () => {
        btn.removeEventListener('click', handler)
        resolve()
      }
      btn.addEventListener('click', handler)
    })
  }

  async function runCurrentStep(): Promise<void> {
    if (!recipe) return
    const scene = recipe.scenes[sceneIndex]
    if (!scene) {
      await finishAdventure()
      return
    }
    const steps = scene.steps ?? []
    if (stepIndex >= steps.length) {
      const nextId = scene.next
      if (nextId && nextId !== 'end') {
        const idx = recipe.scenes.findIndex((s) => s.id === nextId)
        await beginScene(idx >= 0 ? idx : sceneIndex + 1)
      } else if (sceneIndex + 1 < recipe.scenes.length) {
        await beginScene(sceneIndex + 1)
      } else {
        await finishAdventure()
      }
      return
    }

    const step = steps[stepIndex]
    await activateStep(step)
  }

  async function activateStep(step: RecipeStep): Promise<void> {
    if (!recipe) return
    const placeId = deps.worldManager.current?.placeId ?? recipe.place
    clearMarker()
    talkReady = false
    clickTarget = null
    awaitingChoice = false
    if (step.type !== 'follow') followCharacterId = null

    switch (step.type) {
      case 'narrate': {
        const speaker = (step.speaker ?? '').trim()
        deps.ui.showDialogue({
          speaker: speaker || undefined,
          portrait: speaker || undefined,
          text: step.text ?? '',
          narrator: !speaker,
        })
        gameState.setPhase('dialogue')
        await waitForDialogueDismiss()
        deps.ui.hideDialogue()
        gameState.setPhase('playing')
        completeStep(step)
        break
      }
      case 'go_to': {
        const spot = resolveSpotName(placeId, step.spot ?? 'table')
        if (spot) {
          showMarkerAt(spot)
          deps.ui.setTask(`Go to the ${spot.name}`)
        } else {
          unfinishedFields.push(`go_to.spot:${step.spot}`)
          completeStep(step)
        }
        break
      }
      case 'talk': {
        if (!step.character && step.target) step.character = step.target
        deps.ui.setTask('Walk near them and press Talk / E')
        talkReady = true
        if (step.character) showMarkerOnCharacter(step.character)
        deps.heroActions.setInteractFilter({
          action: 'talk',
          characterId: step.character,
        })
        break
      }
      case 'follow': {
        const charId = step.character ?? step.target ?? 'Bilal'
        followCharacterId = charId
        const spot = resolveSpotName(placeId, step.spot ?? 'door')
        if (spot) {
          showMarkerAt(spot)
          deps.ui.setTask(`Walk with ${charId} to the ${spot.name}`)
        } else {
          deps.ui.setTask(`Stay close to ${charId}`)
          // Auto-complete after a short follow stroll
          window.setTimeout(() => {
            if (followCharacterId === charId) {
              followCharacterId = null
              completeStep(step)
            }
          }, 8000)
        }
        const npc = getNpc(charId)
        npc?.setBehavior({ kind: 'follow' })
        break
      }
      case 'spot_the_problem': {
        clickTarget = step.target ?? ''
        deps.ui.setTask(step.hint ?? 'Find what is wrong and tap it.')
        enableClickPick(step)
        break
      }
      case 'choice': {
        awaitingChoice = true
        gameState.setPhase('choice')
        const options = (step.options ?? []).map((o) => ({
          id: o.id,
          label: o.label,
          correct: (o.points ?? 0) > 0,
          stars: Math.max(0, Math.round((o.points ?? 0) / 3)),
          response: o.response ?? '',
          sound: (o.points ?? 0) > 0 ? 'reward' : 'wrong_soft',
        }))
        deps.ui.showChoices(
          step.text ?? recipe.situation_text ?? recipe.intro_text ?? 'What will you do?',
          options,
        )
        // Intercept via one-shot listeners on choice buttons
        bindChoiceOnce(step)
        break
      }
      case 'pick_up':
      case 'give_item':
      case 'clean': {
        const spot = resolveSpotName(placeId, step.spot ?? step.target ?? 'table')
        if (spot) {
          showMarkerAt(spot)
          deps.ui.setTask(
            step.type === 'pick_up'
              ? 'Pick it up (E)'
              : step.type === 'give_item'
                ? 'Give the item (E)'
                : 'Clean it up',
          )
          if (step.type === 'pick_up') {
            awaitingHeroAction = step
            deps.heroActions.setInteractFilter({ action: 'pick_up', spot: step.spot })
          }
          if (step.type === 'give_item') {
            awaitingHeroAction = step
            deps.heroActions.setInteractFilter({
              action: 'give',
              characterId: step.character ?? step.target,
              spot: step.spot,
            })
          }
        } else {
          completeStep(step)
        }
        break
      }
      case 'put_down': {
        const spot = step.spot || step.target
          ? resolveSpotName(placeId, step.spot || step.target || 'table')
          : null
        if (spot) showMarkerAt(spot)
        deps.ui.setTask(step.hint ?? 'Put it down here (E)')
        awaitingHeroAction = step
        deps.heroActions.setInteractFilter({
          action: deps.heroActions.getCarriedItem() ? 'put_down' : 'pick_up',
          spot: step.spot || step.target,
        })
        break
      }
      case 'help_up': {
        const spot = step.spot ? resolveSpotName(placeId, step.spot) : null
        if (spot) showMarkerAt(spot)
        deps.ui.setTask(step.hint ?? `Help ${step.character || 'them'} up (E)`)
        awaitingHeroAction = step
        deps.heroActions.setInteractFilter({
          action: 'talk',
          characterId: step.character ?? step.target,
          spot: step.spot,
        })
        break
      }
      case 'sit':
      case 'stand_up':
      case 'wave':
      case 'jump':
      case 'open':
      case 'wash_hands': {
        const spot = step.spot ? resolveSpotName(placeId, step.spot) : null
        if (spot) showMarkerAt(spot)
        const labels: Record<string, string> = {
          sit: 'Sit on the spot (E)',
          stand_up: 'Stand up (E)',
          wave: 'Press Q to wave',
          jump: 'Press Space to jump',
          open: 'Open it (E)',
          wash_hands: 'Wash your hands (E)',
        }
        deps.ui.setTask(step.hint ?? labels[step.type] ?? step.type)
        awaitingHeroAction = step
        if (step.type === 'wave' || step.type === 'jump') {
          deps.heroActions.setInteractFilter(null)
        } else {
          deps.heroActions.setInteractFilter({
            action: step.type,
            spot: step.spot,
          })
        }
        break
      }
      default: {
        unfinishedFields.push(`step.type:${String((step as RecipeStep).type)}`)
        completeStep(step)
      }
    }
  }

  function bindChoiceOnce(step: RecipeStep): void {
    const list = document.querySelector('#choice-list')
    if (!list) return
    const buttons = list.querySelectorAll('button')
    buttons.forEach((btn, i) => {
      const opt = step.options?.[i]
      if (!opt) return
      const handler = () => {
        buttons.forEach((b) => b.removeEventListener('click', handler as EventListener))
        deps.ui.hideChoices()
        const pts = opt.points ?? 0
        points += pts
        if (pts > 0) {
          gameState.addStars(Math.max(1, Math.round(pts / 3)))
          deps.ui.setStars(gameState.stars, true)
          sound.play('reward')
        } else {
          sound.play('wrong_soft')
        }
        log('choice_made', { choice_id: opt.id, step: step.type })
        gameState.setPhase('dialogue')
        deps.ui.showDialogue({
          text: opt.response ?? (pts > 0 ? 'Well done!' : 'Let us think kindly.'),
          narrator: true,
        })
        waitForDialogueDismiss().then(async () => {
          deps.ui.hideDialogue()
          gameState.setPhase('playing')
          if (!opt.next || opt.next === 'end' || /^end/i.test(opt.next)) {
            await finishAdventure()
            return
          }
          if (opt.next) {
            const idx = recipe!.scenes.findIndex((s) => s.id === opt.next)
            if (idx >= 0) {
              await beginScene(idx)
              return
            }
            console.warn(`[RecipePlayer] choice next "${opt.next}" not found — ending`)
            await finishAdventure()
            return
          }
          completeStep(step)
        })
      }
      btn.addEventListener('click', handler)
    })
  }

  function enableClickPick(step: RecipeStep): void {
    const onClick = (_e: MouseEvent) => {
      if (!clickTarget) return
      // Click near the glowing marker counts as correct when the player is close
      const player = deps.getPlayer()
      if (!player || !marker) return
      const p = player.getPosition()
      const d = p.distanceTo(marker.position)
      if (d < 2.5) {
        window.removeEventListener('click', onClick)
        log('spot_correct', { target: step.target, step: step.type })
        sound.play('reward')
        points += step.points ?? 5
        gameState.addStars(1)
        deps.ui.setStars(gameState.stars, true)
        completeStep(step)
      } else {
        hintsUsed++
        log('spot_wrong', { target: step.target, step: step.type })
        deps.ui.showHint(step.hint ?? 'Look a little closer…')
        sound.play('wrong_soft', 0.35)
      }
    }
    // Also show a marker at the problem spot when possible
    const placeId = deps.worldManager.current?.placeId ?? recipe?.place ?? 'home'
    const spot = resolveSpotName(placeId, step.target ?? step.spot ?? 'table')
    if (spot) showMarkerAt(spot)
    window.addEventListener('click', onClick)
  }

  function completeStep(step: RecipeStep): void {
    log('step_done', { step: step.type, target: step.target ?? step.spot })
    clearMarker()
    talkReady = false
    clickTarget = null
    if (awaitingHeroAction === step) awaitingHeroAction = null
    deps.heroActions.setInteractFilter(null)
    sound.play('star', 0.55)
    sound.play('correct', 0.35)
    const player = deps.getPlayer()
    if (player && deps.actionFeedback) {
      const p = player.getPosition().clone()
      // Sparkle at the object/spot — slightly in front of hero, never on the head
      p.y += 0.15
      deps.actionFeedback.sparkleAt(p)
    }
    deps.ui.showGoalComplete()
    deps.inspector?.markStepDone(stepDoneCount)
    deps.inspector?.pushEvent(`step_done ${step.type}`)
    stepDoneCount += 1
    // Refresh HUD goal text
    const scene = recipe?.scenes[sceneIndex]
    if (scene?.goal) {
      deps.ui.setTaskPanel({
        title: recipe?.title ?? recipe?.summary,
        goal: `${scene.goal} ✓`,
        step: sceneIndex + 1,
        total: Math.max(1, recipe?.scenes?.length ?? 1),
      })
    }
    stepIndex += 1
    void runCurrentStep()
  }

  async function finishAdventure(): Promise<void> {
    if (!recipe) return
    active = false
    clearMarker()
    clearNpcs()
    if (gameState.placeWelcome) {
      gameState.currentTask = gameState.placeWelcome
      deps.ui.setTaskPanel({ goal: gameState.placeWelcome })
    }
    log('adventure_end')

    await deps.agent.sendEvents(recipe.recipe_id, events)
    const end = await deps.agent.endSession(recipe.recipe_id)

    const stars = Math.max(1, Math.min(5, Math.round((end.points || points) / 2) || gameState.stars || 1))
    gameState.setPhase('reward')
    deps.ui.hideHud()
    deps.ui.hideDialogue()
    deps.ui.hideChoices()
    const q =
      end.question ||
      recipe.reflection_question ||
      ''
    const body = q ? `${end.reflection_text}\n\n${q}` : end.reflection_text
    deps.ui.showReward(
      stars,
      recipe.value ?? 'Kindness',
      'Play again tomorrow',
      body,
    )
    sound.play('level_complete')

    if (unfinishedFields.length) {
      console.warn('[RecipePlayer] unsupported / missing fields:', unfinishedFields)
    }
  }

  function update(dt: number): void {
    if (episodePlayer?.isActive()) {
      episodePlayer.update(dt)
      return
    }
    if (!active || !recipe) return
    const player = deps.getPlayer()
    if (!player) return
    deps.actionFeedback?.update(dt)

    const pos = player.getPosition()
    // Soft zone guidance — never block, only hint + arrow
    if (activeZone) {
      const dx = pos.x - activeZone.centre.x
      const dz = pos.z - activeZone.centre.z
      const dist = Math.hypot(dx, dz)
      if (dist > activeZone.radius + 0.35) {
        const now = performance.now()
        if (now - outsideZoneHintAt > 4000) {
          outsideZoneHintAt = now
          deps.ui.setTask(activeZone.hint)
          deps.inspector?.pushEvent(`zone_exit ${activeZone.id}`)
        }
        if (!zoneGuide) {
          const dir = activeZone.centre.clone().sub(pos)
          dir.y = 0
          if (dir.lengthSq() > 0.01) dir.normalize()
          else dir.set(0, 0, -1)
          zoneGuide = new THREE.ArrowHelper(dir, pos.clone().add(new THREE.Vector3(0, 1.2, 0)), 1.4, 0xffc107, 0.35, 0.25)
          deps.scene.add(zoneGuide)
        } else {
          const dir = activeZone.centre.clone().sub(pos)
          dir.y = 0
          if (dir.lengthSq() > 0.01) dir.normalize()
          zoneGuide.position.copy(pos).add(new THREE.Vector3(0, 1.2, 0))
          zoneGuide.setDirection(dir)
        }
      } else if (zoneGuide) {
        deps.scene.remove(zoneGuide)
        zoneGuide.dispose()
        zoneGuide = null
      }
    }

    const cam = deps.camera.camera.position
    const budget = { used: 0, max: 4 }

    // Keep story NPCs alive: patrol / wave / face / follow
    for (const actor of npcs.values()) {
      const isTalk =
        talkingCharacterId !== null &&
        actor.id.toLowerCase() === talkingCharacterId.toLowerCase()
      const isFollow =
        followCharacterId !== null &&
        actor.id.toLowerCase() === followCharacterId.toLowerCase()
      actor.update(dt, {
        heroPos: pos,
        camPos: cam,
        talking: isTalk,
        follow: isFollow,
        animateBudget: budget,
      })
    }

    if (awaitingChoice) return

    const scene = recipe.scenes[sceneIndex]
    const step = scene?.steps?.[stepIndex]

    // Pulse / bob the goal star (stays at the goal, never on the hero)
    if (marker) {
      const t = performance.now() * 0.005
      const pulse = 1 + Math.sin(t) * 0.08
      marker.scale.setScalar(pulse)
      marker.userData.bob = (marker.userData.bob as number) + dt
      const baseY = (marker.userData.baseFloatY as number) || 2.15
      const bobY = Math.sin(marker.userData.bob * 3) * 0.12
      const star = marker.getObjectByName('goal-star')
      const glow = marker.getObjectByName('goal-glow')
      // If the marker drifts onto Yusuf/Mariyam, nudge it forward off the head
      const onHero = Math.hypot(marker.position.x - pos.x, marker.position.z - pos.z) < 0.7
      if (onHero && step?.type !== 'go_to' && step?.type !== 'follow' && step?.type !== 'clean') {
        const facing = player.character.root.rotation.y
        marker.position.x = pos.x + Math.sin(facing) * 1.5
        marker.position.z = pos.z + Math.cos(facing) * 1.5
      }
      if (star) {
        star.position.y = baseY + bobY
        star.visible = false
        star.lookAt(cam.x, marker.position.y + baseY, cam.z)
      }
      if (glow) {
        glow.position.y = baseY + bobY
        glow.visible = star?.visible !== false
      }
    }

    if (!step) return

    if (step.type === 'go_to' && marker) {
      if (pos.distanceTo(marker.position) < 1.1) {
        sound.play('chime', 0.4)
        completeStep(step)
      }
    }

    if (step.type === 'clean' && marker) {
      if (pos.distanceTo(marker.position) < 1.2) {
        sound.play('pop', 0.45)
        points += step.points ?? 3
        completeStep(step)
      }
    }

    if (awaitingHeroAction === step) {
      if (step.type === 'wave' && deps.input.consumeWave()) {
        deps.heroActions.tryWave()
      }
      if (step.type === 'jump' && deps.input.consumeJump()) {
        deps.heroActions.tryJump()
      }
    }

    if (step.type === 'follow') {
      const charId = step.character ?? step.target ?? 'Bilal'
      followCharacterId = charId
      const npc = getNpc(charId)
      if (npc && marker) {
        // Complete when hero reaches the destination with Bilal nearby
        if (pos.distanceTo(marker.position) < 1.3 && npc.root.position.distanceTo(pos) < 2.5) {
          sound.play('chime', 0.4)
          followCharacterId = null
          completeStep(step)
        }
      } else if (marker && pos.distanceTo(marker.position) < 1.2) {
        followCharacterId = null
        completeStep(step)
      }
    }

    if (step.type === 'talk' && talkReady) {
      const charId = step.character ?? ''
      const npc = getNpc(charId)
      const near = npc
        ? pos.distanceTo(npc.root.position) < 1.8
        : marker
          ? pos.distanceTo(marker.position) < 1.8
          : false
      if (near && (deps.input.consumeInteract() || deps.heroActions.consumeActionButton())) {
        deps.heroActions.tryInteract()
        talkingCharacterId = charId
        deps.heroActions.setInteractFilter(null)
        if (npc) {
          npc.setBehavior({ kind: 'idle' })
          npc.play('talk')
        }
        const text = step.text ?? 'Hello, friend!'
        const speaker = (step.speaker || step.character || '').trim()
        deps.ui.showDialogue({
          speaker: speaker || undefined,
          portrait: speaker || undefined,
          text,
          narrator: !speaker,
        })
        gameState.setPhase('dialogue')
        talkReady = false
        waitForDialogueDismiss().then(() => {
          talkingCharacterId = null
          deps.ui.hideDialogue()
          gameState.setPhase('playing')
          completeStep(step)
        })
      }
    }

    if (
      awaitingHeroAction &&
      (step.type === 'sit' ||
        step.type === 'stand_up' ||
        step.type === 'open' ||
        step.type === 'wash_hands' ||
        step.type === 'pick_up' ||
        step.type === 'give_item') &&
      (deps.input.consumeInteract() || deps.heroActions.consumeActionButton())
    ) {
      deps.heroActions.tryInteract()
    }
  }

  return {
    async start(next: SceneRecipe): Promise<void> {
      // Version 3+ → cartoon EpisodePlayer; v2/v1 keep this legacy player.
      const id = `${(next as { episode_id?: string; recipe_id?: string; title?: string }).episode_id || ''} ${(next as { recipe_id?: string }).recipe_id || ''} ${(next as { title?: string }).title || ''}`
      const ver = Number((next as { version?: number }).version ?? 0)
      if (ver >= 3 || isEpisodeV3(next) || /missing[_\s-]*pencil/i.test(id)) {
        active = false
        clearMarker()
        clearNpcs()
        heroActionUnsub?.()
        heroActionUnsub = null
        const ep = ensureEpisodePlayer()
        await ep.start(next as unknown as EpisodeV3)
        return
      }

      // Ensure any prior v3 session is cleared
      episodePlayer?.dispose()

      recipe = next
      events = []
      hintsUsed = 0
      points = 0
      unfinishedFields = []
      startedAt = performance.now()
      active = true
      heroActionUnsub?.()
      heroActionUnsub = deps.heroActions.on(onHeroAction)

      const first = next.scenes[0]
      const place = resolvePlayablePlace(first?.place || next.place || 'home', {
        spots: [
          ...(first?.characters || []).map((c) => c.spot),
          ...((first?.steps || []).map((s) => s.spot || s.target) as Array<string | undefined>),
        ],
        characters: first?.characters,
      })
      // Warm the next scene place in the background while we load the first
      const nextScene = next.scenes[1]
      if (nextScene?.place) {
        const nextPlace = resolvePlayablePlace(nextScene.place, {
          spots: (nextScene.characters || []).map((c) => c.spot),
          characters: nextScene.characters,
        })
        if (nextPlace !== place) deps.worldManager.loader.preloadPlace(nextPlace)
      }
      deps.ui.showLoading("Preparing today's adventure…")
      deps.ui.setLoadingProgress(0.4)
      try {
        await deps.goToArea(place)
      } catch (err) {
        console.warn(`[RecipePlayer] place "${place}" failed — using home_interior`, err)
        await deps.goToArea('home_interior')
      }
      deps.ui.setLoadingProgress(1)
      deps.ui.hideLoading()
      deps.ui.setTask(
        next.situation_text ?? next.intro_text ?? next.summary ?? 'Explore and be kind!',
      )
      deps.ui.setStars(gameState.stars)
      stepDoneCount = 0
      const flatSteps = []
      for (const sc of next.scenes || []) {
        for (const st of sc.steps || []) {
          flatSteps.push({
            id: `${sc.id}:${st.type}`,
            type: st.type,
            label: st.spot || st.character || st.text || st.prompt || st.type,
            done: false,
          })
        }
      }
      deps.inspector?.setSteps(flatSteps)
      log('adventure_start', { detail: next.recipe_id })
      await beginScene(0)
    },

    update,
    isActive: () => active || Boolean(episodePlayer?.isActive()),
    currentHint: () =>
      episodePlayer?.isActive() ? episodePlayer.currentHint() : gameState.currentTask,
    getEvents: () => (episodePlayer?.isActive() ? episodePlayer.getEvents() : [...events]),
    getNpc(id) {
      if (episodePlayer?.isActive()) return episodePlayer.getNpc(id)
      return getNpc(id)
    },
    setStoryNpcHook(cb) {
      onStoryNpcCount = cb
      episodePlayer?.setStoryNpcHook(cb)
    },
    getStoryPhase() {
      if (episodePlayer?.isActive()) return episodePlayer.getPhase()
      if (active) return 'legacy'
      return null
    },
    tapGoal(x, y, z) {
      if (episodePlayer?.isActive()) return episodePlayer.tapGoal(x, y, z)
      return false
    },
    dispose(): void {
      active = false
      clearMarker()
      clearZoneVisuals()
      activeZone = null
      clearNpcs()
      awaitingHeroAction = null
      deps.heroActions.setInteractFilter(null)
      deps.actionFeedback?.clearCarried()
      heroActionUnsub?.()
      heroActionUnsub = null
      episodePlayer?.dispose()
      episodePlayer = null
      if (gameState.placeWelcome) {
        gameState.currentTask = gameState.placeWelcome
        deps.ui.setTaskPanel({ goal: gameState.placeWelcome })
      }
    },
  }
}
