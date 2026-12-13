import './style.css'
import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { createGameScene } from './engine/scene'
import { createFollowCamera, endCinematic, PLAYER_VIEW_LABEL } from './engine/camera'
import { createInput } from './engine/input'
import { Character } from './engine/character'
import { createPlayer, type PlayerController } from './engine/player'
import { createUI, type UIController } from './ui/ui'
import { sound } from './audio/sound'
import { gameState } from './state/gameState'
import { loadAllData, WorldManager } from './world/WorldManager'
import { createIntro, type IntroController } from './game/intro'
import { createDebugOverlay } from './game/debugOverlay'
import { configureGltfLoader, loadGltf } from './world/gltfLoader'
import { createAgentClient, noteStoryReward, type FallbackCause } from './agent/AgentClient'
import { AGENT_LOADING_WAIT_MS, AGENT_RETRY_MS, DEFAULT_CHILD_ID } from './game/agentConfig'
import { createAgentInspector } from './game/agentInspector'
import { createActionFeedback } from './game/actionFeedback'
import { createRecipePlayer, type RecipePlayer } from './agent/RecipePlayer'
import { gameSettings } from './game/gameSettings'
import { movementSettings } from './game/movementSettings'
import { runWalkTest, type WalkTestReport } from './game/walkTest'
import { createLivingWorld } from './game/livingWorld'
import { createHeroActions } from './game/heroActions'
import { runCharactersGallery } from './game/charactersGallery'
import {
  createCityMap,
  storyPlaceFromArea,
  type CityMapController,
  type CityMapPlace,
  type CityMapPlaceId,
} from './game/cityMap'
import { createTutorial, type TutorialController } from './game/tutorial'
import { clearTutorialDone, isTutorialDone } from './game/childProgress'
import type { ChoiceDef, HeroId } from './types/data'
import type { SceneRecipe } from './agent/types'
import { buildActionTestRecipe } from './agent/actionTestRecipes'
import { isAllowedReturnUrl, setKidsReturnUrl } from './game/kidsReturn'

async function main(): Promise<void> {
  if (new URLSearchParams(window.location.search).get('embed') === '1') {
    document.body.classList.add('kanz-embed')
  }
  const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas')
  const uiRoot = document.querySelector<HTMLElement>('#ui-root')
  if (!canvas || !uiRoot) throw new Error('Missing #game-canvas or #ui-root')

  const gameScene = createGameScene(canvas)
  configureGltfLoader(gameScene.renderer)
  const camera = createFollowCamera()
  const debug = createDebugOverlay(gameScene.scene)

  let worldManager: WorldManager | null = null
  let player: PlayerController | null = null
  let character: Character | null = null
  let intro: IntroController | null = null
  let physics: RAPIER.World | null = null
  let ui!: UIController
  let playing = false
  let sceneStarted = false
  /** When true, door/zone transitions are paused (walk-test harness). */
  let zonesPaused = false
  let awaitingResponse = false
  let pendingReward = false
  let settingsFrom: 'menu' | 'pause' = 'menu'
  /** Ignore load_area zone triggers briefly after entering a place (spawn-in-door). */
  let zoneLoadCooldownUntil = 0
  let recipePlayer: RecipePlayer | null = null
  /** When true, the rAF loop skips physics — tests drive via window.__test.step. */
  let testDrive = false
  let cityMap: CityMapController | null = null
  let tutorial: TutorialController | null = null
  let pendingRecipe: SceneRecipe | null = null
  let tutorialChoice: string | null = null
  let walkedDistance = 0
  let lookAccum = 0
  let lastPosForWalk: { x: number; z: number } | null = null
  let stuckTimer = 0
  let lastStuckGoal = ''
  let mapOpenedFlag = false
  const livingWorld = createLivingWorld(gameScene.scene)
  const agent = createAgentClient()
  const actionFeedback = createActionFeedback(gameScene.scene)
  const inspector = createAgentInspector()
  let agentRetryTimer: number | null = null
  let lastAdventureHero: HeroId | null = null
  /** True while the current adventure was built by the agent (not a backup JSON). */
  let adventureFromAgent = false
  /** Free play on the city map, only after "Explore the city". */
  let cityExplore = false
  /** First hero pick starts the story. "Change hero" only saves the choice. */
  let heroPickMode: 'play' | 'change' = 'play'
  let lastStory: SceneRecipe | null = null
  let storyStarting = false

  function applyAgentStatus(
    fromFallback: boolean,
    cause: FallbackCause = 'unknown',
    reason?: string,
  ): void {
    const detail = agent.getStatusDetail()
    const r = reason || detail.reason
    adventureFromAgent = !fromFallback
    if (fromFallback) {
      ui.setAgentStatus('backup', r)
      inspector.setSource('FALLBACK', r, cause)
    } else {
      ui.setAgentStatus('agent', r || 'Agent story ready')
      inspector.setSource('AGENT', r, cause)
    }
  }

  function startAgentRetryLoop(): void {
    if (agentRetryTimer != null) return
    agentRetryTimer = window.setInterval(() => {
      void agent.health().then((ok) => {
        if (!ok) {
          // Quiet retry — never clobber an AGENT badge, and never show an
          // error on the menu, hero pick, or reward screen.
          const phase = gameState.phase
          const quiet =
            cityExplore ||
            phase === 'menu' ||
            phase === 'hero' ||
            phase === 'reward' ||
            phase === 'intro' ||
            phase === 'settings'
          if (!quiet && !adventureFromAgent && !recipePlayer?.isActive()) {
            const d = agent.getStatusDetail()
            ui.setAgentStatus('backup', d.reason)
          }
          return
        }
        // Quietly prepare next story so later adventures start instantly
        const hero = lastAdventureHero || gameSettings.getSavedHero() || 'yusuf'
        void agent.prepareSession(hero as HeroId, DEFAULT_CHILD_ID)
      })
    }, AGENT_RETRY_MS)
  }

  const input = createInput()
  const heroActions = createHeroActions({
    getPlayer: () => player,
    resolveSpot: (placeId, spotName) => {
      if (!worldManager) return null
      const spots = worldManager.spotsForArea(placeId)
      const wanted = spotName.toLowerCase()
      const hit = spots.find(
        (s) =>
          s.label.toLowerCase() === wanted ||
          s.id.toLowerCase() === wanted ||
          s.id.toLowerCase().endsWith(`_${wanted}`),
      )
      if (!hit) return null
      const cur = worldManager.current
      const place =
        worldManager.loader.getPlace(cur?.placeId ?? placeId) ??
        worldManager.loader.getPlace(placeId.replace(/_interior$/, ''))
      const scale =
        place && cur ? worldManager.loader.placeScale(place, cur.view) : 1
      return {
        x: hit.position.x * scale,
        y: hit.position.y * scale,
        z: hit.position.z * scale,
      }
    },
    getNpc: (id) =>
      recipePlayer?.getNpc(id) ??
      livingWorld.getActors().find((a) => a.id.toLowerCase() === id.toLowerCase()),
    getBackgroundNpcs: () => livingWorld.getActors(),
    openNearestDoor: (heroPos) => worldManager?.tryOpenNearestDoor(heroPos) ?? false,
    showDialogue: (line) => ui.showDialogue(line),
    hideDialogue: () => ui.hideDialogue(),
    frameTalk: (hero, npc) => {
      const mid = new THREE.Vector3(
        (hero.x + npc.x) / 2,
        Math.max(hero.y, npc.y) + 1.15,
        (hero.z + npc.z) / 2,
      )
      const side = new THREE.Vector3().subVectors(npc, hero).cross(new THREE.Vector3(0, 1, 0))
      if (side.lengthSq() < 0.01) side.set(1, 0, 0)
      side.normalize().multiplyScalar(2.4)
      const camPos = mid.clone().add(side).add(new THREE.Vector3(0, 0.35, 0))
      camera.setWorldPose(camPos, mid)
    },
    endTalkFrame: () => endCinematic(camera),
    setGamePhase: (phase) => gameState.setPhase(phase),
    promptsBlocked: () => {
      if (tutorial?.isActive()) return true
      if (cityMap?.isActive()) return true
      if (gameState.phase === 'choice' || gameState.phase === 'paused') return true
      if (gameState.phase === 'map' || gameState.phase === 'dialogue') return true
      if (document.querySelector('#choice-popup:not(.hidden)')) return true
      if (document.querySelector('#city-map-card:not(.hidden)')) return true
      if (document.querySelector('#hero-inspect-popup')) return true
      if (document.querySelector('#tutorial-host:not(.hidden) .tutorial-panel')) return true
      if (document.querySelector('.overlay-panel:not(.hidden), .screen:not(.hidden)')) return true
      return false
    },
  })
  void heroActions.loadIndex()
  heroActions.on((ev) => {
    if (ev.type === 'open') tutorial?.notify('open')
    if (ev.type === 'sit') tutorial?.notify('sit')
    if (ev.type === 'talk') tutorial?.notify('talk')
  })
  const groundRay = new THREE.Raycaster()
  // A camera lets sprites (markers, labels) be hit-tested without crashing.
  groundRay.camera = new THREE.PerspectiveCamera()
  const groundNdc = new THREE.Vector2()
  input.bindLookCanvas(
    canvas,
    (el) => {
      if (!(el instanceof Element)) return false
      return !!el.closest(
        '#joy-base, .mobile-pad, .btn, .overlay-panel, .screen, .dialogue, .choice-popup, #btn-action-prompt',
      )
    },
    (clientX, clientY) => {
      // Click / tap ground → walk there (not during choice popup or pause)
      if (!player || !worldManager?.current) return
      if (gameState.phase === 'choice' || gameState.phase === 'paused') return
      const storyOn = recipePlayer?.isActive()
      if (!playing && !storyOn) return
      const rect = canvas.getBoundingClientRect()
      groundNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1
      groundNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1
      groundRay.setFromCamera(groundNdc, camera.camera)
      const targets = worldManager.current.floorTargets
      if (!targets.length) return
      const hits = groundRay.intersectObjects(targets, true)
      const hit = hits.find((h) => {
        if (!h.face) return h.point.y < player!.getPosition().y + 1.5
        const n = h.face.normal.clone().transformDirection(h.object.matrixWorld)
        return n.y > 0.4
      })
      if (!hit) return
      if (recipePlayer?.isActive()) {
        recipePlayer.tapGoal(hit.point.x, hit.point.y, hit.point.z)
        return
      }
      player.setNavigateTarget(hit.point.x, hit.point.y, hit.point.z)
    },
  )

  ui = createUI(uiRoot, {
    onPlay: () => {
      const saved = gameSettings.getSavedHero()
      if (!saved) {
        heroPickMode = 'play'
        gameState.setPhase('hero')
        ui.showHeroSelect()
        return
      }
      void playTodaysStory(saved)
    },
    onOpenLibrary: () => {
      void (async () => {
        try {
          const res = await fetch(`${agent.baseUrl}/library`)
          const data = (await res.json()) as {
            episodes?: Array<{ id: string; title: string; value: string; place: string }>
          }
          ui.showLibrary(data.episodes || [])
        } catch (err) {
          console.warn('[library] list failed', err)
          ui.showLibrary([])
        }
      })()
    },
    onPlayLibraryEpisode: (episodeId) => {
      void (async () => {
        try {
          const res = await fetch(`${agent.baseUrl}/library/${encodeURIComponent(episodeId)}`)
          if (!res.ok) return
          const recipe = (await res.json()) as SceneRecipe & { hero?: string }
          const hero: HeroId =
            String(recipe.hero || gameSettings.getSavedHero() || 'yusuf').toLowerCase() === 'mariyam'
              ? 'mariyam'
              : 'yusuf'
          gameSettings.saveHero(hero)
          await launchStory(hero, recipe)
        } catch (err) {
          console.warn('[library] play failed', err)
        }
      })()
    },
    onCloseLibrary: () => {
      ui.showSettings(settingsFrom)
    },
    onChangeHero: () => {
      heroPickMode = 'change'
      gameState.setPhase('hero')
      ui.showHeroSelect()
    },
    onExploreCity: () => {
      ui.holdOffReward()
      cityExplore = true
      ui.setCityExplore(true)
      recipePlayer?.dispose()
      recipePlayer = null
      pendingRecipe = null
      heroActions.setInteractFilter(null)
      void openCityMapHome()
    },
    onOpenSettings: () => {
      settingsFrom =
        gameState.phase === 'paused' || gameState.phase === 'playing' ? 'pause' : 'menu'
      if (gameState.phase === 'playing') {
        gameState.setPhase('paused')
        sound.stopAmbient()
      }
      gameState.setPhase('settings')
      ui.showSettings(settingsFrom)
    },
    onCloseSettings: () => {
      if (settingsFrom === 'pause') {
        gameState.setPhase('paused')
        ui.showPause()
      } else {
        gameState.setPhase('menu')
        ui.showMenu()
      }
    },
    onSettingsChanged: () => {
      /* applied live via gameSettings store */
    },
    onSkipIntro: () => {
      intro?.skip()
      finishIntroToHero()
    },
    onIntroPlay: () => {
      finishIntroToHero()
    },
    onSelectHero: (hero) => {
      gameSettings.saveHero(hero)
      if (heroPickMode === 'change') {
        heroPickMode = 'play'
        ui.showSettings(settingsFrom)
        return
      }
      void playTodaysStory(hero)
    },
    onEnterArea: async (areaId) => {
      await goToArea(areaId)
    },
    onPause: () => {
      if (gameState.phase !== 'playing') return
      gameState.setPhase('paused')
      sound.stopAmbient()
      ui.showPause()
    },
    onResume: () => {
      gameState.setPhase('playing')
      sound.startAmbient()
      ui.hideAllScreens()
      ui.showHud()
    },
    onBackToMap: () => {
      returnToMap()
    },
    onBackToMenu: () => {
      returnToMenu()
    },
    onCycleView: () => {
      const next = camera.cyclePlayerView()
      ui.setCameraViewLabel(PLAYER_VIEW_LABEL[next])
      camera.endCinematicMode()
    },
    onZoom: (delta) => {
      camera.applyZoom(delta)
    },
    onHint: () => {
      if (recipePlayer?.isActive()) {
        ui.showHint(recipePlayer.currentHint() || 'Drag the yellow circle to walk.')
        return
      }
      const recipe = worldManager?.data.recipe
      if (!recipe) return
      if (gameState.currentAreaId !== recipe.areaId) {
        ui.showHint('Walk to the glowing door into the Living room.')
      } else if (!sceneStarted) {
        ui.showHint('Stand by the table to start the kindness scene.')
      } else {
        ui.showHint(recipe.task)
      }
    },
    onDialogueNext: () => {
      if (recipePlayer?.isActive()) return
      if (tutorial?.isActive()) {
        ui.hideDialogue()
        return
      }
      advanceDialogue()
    },
    onChoice: (choice) => {
      if (tutorial?.isActive()) {
        tutorialChoice = choice.id
        return
      }
      if (recipePlayer?.isActive()) return
      handleChoice(choice)
    },
    onRewardContinue: () => {
      ui.holdOffReward()
      void playAgain()
    },
    onToggleSound: (enabled) => {
      sound.setEnabled(enabled)
    },
    onReplayTutorial: () => {
      const hero = gameState.hero ?? gameSettings.getSavedHero() ?? 'yusuf'
      clearTutorialDone(hero)
      ui.hideAllScreens()
      void (async () => {
        if (!player) await beginAdventure(hero)
        else {
          cityMap?.hide()
          if (character) character.root.visible = true
          await goToArea('home_interior')
          tutorial?.start(hero)
        }
      })()
    },
  })

  tutorial = createTutorial({
    showPanel: (html) => ui.showTutorialHost(html),
    hidePanel: () => ui.hideTutorialHost(),
    showHint: (text) => ui.showHint(text),
    showChoices: (prompt, choices) => {
      gameState.setPhase('choice')
      ui.showChoices(prompt, choices)
    },
    hideChoices: () => {
      ui.hideChoices()
      if (gameState.phase === 'choice') gameState.setPhase('playing')
    },
    showDialogue: (speaker, text) => {
      gameState.setPhase('dialogue')
      ui.showDialogue({ speaker, text })
    },
    hideDialogue: () => {
      ui.hideDialogue()
      if (gameState.phase === 'dialogue') gameState.setPhase('playing')
    },
    openMap: () => {
      void openCityMapHome()
    },
    onComplete: () => {
      void openCityMapHome(
        storyPlaceFromArea(
          pendingRecipe?.place ?? pendingRecipe?.scenes?.[0]?.place,
        ),
      )
    },
    getWalkedDistance: () => walkedDistance,
    getLookDelta: () => lookAccum,
    didOpenDoor: () => false,
    didSit: () => false,
    didTalk: () => false,
    consumeChoice: () => {
      const c = tutorialChoice
      tutorialChoice = null
      return c
    },
    didOpenMap: () => mapOpenedFlag,
  })

  ui.bindMobilePad({
    setAxis: (x, z) => {
      input.setAxis(x, z)
    },
  })

  // —— Boot ——
  ui.showLoading()
  ui.setLoadingProgress(0.1)

  await RAPIER.init()
  ui.setLoadingProgress(0.35)
  await sound.preload()
  ui.setLoadingProgress(0.55)

  const data = await loadAllData()
  ui.setLoadingProgress(0.7)

  physics = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
  livingWorld.setPhysics(physics)
  worldManager = new WorldManager(gameScene.scene, physics, data)
  worldManager.attachGameScene(gameScene)
  await worldManager.initPlaces()
  ui.setLoadingProgress(0.85)
  // Warm the city map GLB during boot so the home screen opens fast
  void loadGltf('/worlds/map/city_map.glb').catch(() => undefined)

  gameScene.setSky(data.world.skyColor)
  gameScene.sun.color.set(data.world.sun.color)
  gameScene.sun.intensity = data.world.sun.intensity
  gameScene.sun.position.set(
    data.world.sun.position.x,
    data.world.sun.position.y,
    data.world.sun.position.z,
  )

  // Blocked-mesh name HUD (visible when collider debug is on)
  const blockHud = document.createElement('div')
  blockHud.id = 'blocked-mesh-hud'
  blockHud.style.cssText =
    'position:fixed;bottom:72px;left:50%;transform:translateX(-50%);z-index:40;' +
    'background:rgba(80,0,0,0.75);color:#ffdede;padding:6px 12px;border-radius:6px;' +
    'font:12px/1.3 ui-monospace,Consolas,monospace;display:none;pointer-events:none'
  document.body.appendChild(blockHud)
  let colliderDebugOn = false

  // Debug: F2 cycles worlds; C colliders; F FPS; H height marker
  window.addEventListener('keydown', (e) => {
    if (e.code === 'F2' && worldManager && player && gameState.phase === 'playing') {
      e.preventDefault()
      void worldManager.cycleWorld(player, camera).then((id) => {
        ui.showHint(`World: ${id}`)
      })
    }
    if (
      e.code === 'KeyC' &&
      worldManager &&
      playing &&
      gameState.phase !== 'choice' &&
      gameState.phase !== 'paused'
    ) {
      colliderDebugOn = worldManager.toggleColliderDebug()
      blockHud.style.display = colliderDebugOn ? 'block' : 'none'
      if (!colliderDebugOn) blockHud.textContent = ''
      ui.showHint(
        colliderDebugOn
          ? 'Colliders: ON (red=block, green=floor)'
          : 'Colliders: OFF',
      )
    }
    if (e.code === 'KeyF' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const on = debug.toggleFps()
      ui.showHint(on ? 'Perf HUD: ON' : 'Perf HUD: OFF')
    }
    if (e.code === 'KeyH' && player && gameState.phase === 'playing') {
      debug.attachMarker(player.character.root)
      const on = debug.toggleHeightMarker()
      ui.showHint(on ? 'Height marker: ON (1.4 m)' : 'Height marker: OFF')
    }
  })

  ;(window as unknown as { __debugSetColliders?: (on: boolean) => void }).__debugSetColliders = (
    on,
  ) => {
    colliderDebugOn = worldManager?.setColliderDebug(on) ?? false
    blockHud.style.display = colliderDebugOn ? 'block' : 'none'
  }

  // Debug helper for agents / QA: window.__debugEnterPlace('mosque' | 'mosque_interior')
  const debugApi = window as unknown as {
    __debugEnterPlace?: (id: string) => Promise<void>
    __debugState?: () => Record<string, unknown>
    __debugForceMove?: (seconds?: number) => Promise<Record<string, unknown>>
    __debugForceChoice?: (index?: number) => void
    __debugSnapNearNpc?: () => void
    __debugSetPos?: (x: number, y: number, z: number) => unknown
    __debugOverlaps?: () => unknown
    __debugSolidAabbs?: () => Array<{
      name: string
      cx: number
      cy: number
      cz: number
      sx: number
      sy: number
      sz: number
    }>
    __walkTest?: (trials?: number) => Promise<WalkTestReport>
    __collisionTest?: () => Promise<{
      passed: boolean
      results: Array<{ place: string; passThroughs: number; trials: number }>
    }>
    __actionTest?: () => Promise<{ passed: boolean; out: Record<string, boolean> }>
  }
  debugApi.__debugEnterPlace = async (id: string) => {
    if (!worldManager || !physics) return
    intro?.dispose()
    intro = null
    sound.stopIntroTheme()
    // Spawn a hero without starting an agent recipe (QA / screenshots)
    if (!player || !character) {
      gameState.resetForNewPlay()
      gameState.setHero('yusuf')
      character = new Character('yusuf')
      gameScene.scene.add(character.root)
      await character.loadModel()
      player = createPlayer(character, physics, worldManager.data.world.spawn)
    }
    recipePlayer?.dispose()
    recipePlayer = null
    livingWorld.setStoryNpcCount(0)
    await goToArea(id)
  }
  debugApi.__debugForceChoice = (index = 0) => {
    const buttons = document.querySelectorAll('#choice-list button')
    const btn = buttons[index] as HTMLButtonElement | undefined
    btn?.click()
  }
  debugApi.__debugSnapNearNpc = () => {
    if (!player) return
    const marker = gameScene.scene.getObjectByName('glow-marker')
    // Recipe markers are unnamed meshes — find yellow cylinder near origin of recipe
    let target: THREE.Object3D | null =
      gameScene.scene.getObjectByName('recipe-glow-marker') ?? marker ?? null
    if (!target) {
      gameScene.scene.traverse((o) => {
        if (target) return
        if (o instanceof THREE.Mesh && o.geometry?.type === 'CylinderGeometry') {
          target = o
        }
      })
    }
    if (!target) {
      // Snap slightly forward from current facing
      const p = player.getPosition()
      const yaw = player.character.root.rotation.y
      player.setPosition(p.x + Math.sin(yaw) * 1.2, p.y, p.z + Math.cos(yaw) * 1.2)
      return
    }
    player.setPosition(target.position.x, player.getGroundY(), target.position.z)
  }
  debugApi.__debugState = () => ({
    phase: gameState.phase,
    playing,
    areaId: gameState.currentAreaId,
    placeId: worldManager?.current?.placeId ?? null,
    view: worldManager?.current?.view ?? null,
    worldId: worldManager?.current?.id ?? null,
    floorY: worldManager?.floorY ?? null,
    playerY: player?.getPosition().y ?? null,
    playerPos: player
      ? {
          x: +player.getPosition().x.toFixed(2),
          y: +player.getPosition().y.toFixed(2),
          z: +player.getPosition().z.toFixed(2),
        }
      : null,
    camPos: {
      x: +camera.camera.position.x.toFixed(2),
      y: +camera.camera.position.y.toFixed(2),
      z: +camera.camera.position.z.toFixed(2),
    },
    input: {
      axisX: input.state.axisX,
      axisZ: input.state.axisZ,
      forward: input.state.forward,
    },
    resolved: worldManager?.loader.resolveView(gameState.currentAreaId ?? 'home'),
    places: worldManager?.loader.getPlaces().map((p) => p.place) ?? [],
    meshCount: (() => {
      let n = 0
      worldManager?.current?.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) n++
      })
      return n
    })(),
    colliderCount: worldManager?.current?.worldColliders?.colliders.length ?? null,
    living: worldManager?.livingPropsDebug?.() ?? null,
  })
  debugApi.__debugSetPos = (x: number, y: number, z: number) => {
    player?.setPosition(x, y, z)
    player?.markSafe()
    return player?.getPosition() ?? null
  }
  debugApi.__debugOverlaps = () => {
    if (!player || !physics) return { count: 0, hits: [] as unknown[] }
    const halfH = 0.45
    const radius = 0.25
    const centerOff = 0.7
    const p = player.getPosition()
    const cap = new RAPIER.Capsule(halfH, radius)
    const hits: Array<{
      x: number
      y: number
      z: number
      hx: number
      hy: number
      hz: number
      shape: string
    }> = []
    physics.intersectionsWithShape(
      { x: p.x, y: p.y + centerOff, z: p.z },
      { x: 0, y: 0, z: 0, w: 1 },
      cap,
      (col) => {
        const body = col.parent()
        if (
          body &&
          (body.bodyType() === RAPIER.RigidBodyType.KinematicPositionBased ||
            body.bodyType() === RAPIER.RigidBodyType.KinematicVelocityBased ||
            body.bodyType() === RAPIER.RigidBodyType.Dynamic)
        ) {
          return true
        }
        const t = col.translation()
        const sh = col.shape as unknown as {
          halfExtents?: { x: number; y: number; z: number }
        } | null
        const he = sh?.halfExtents ?? { x: 0, y: 0, z: 0 }
        // Rapier Collider.computeAabb() for trimesh (no halfExtents)
        const aabb =
          typeof (col as unknown as { computeAabb?: () => { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } } }).computeAabb ===
          'function'
            ? (col as unknown as { computeAabb: () => { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } } }).computeAabb()
            : null
        const hx = he.x || (aabb ? Math.max(0.05, (aabb.max.x - aabb.min.x) / 2) : 0.05)
        const hy = he.y || (aabb ? Math.max(0.05, (aabb.max.y - aabb.min.y) / 2) : 0.05)
        const hz = he.z || (aabb ? Math.max(0.05, (aabb.max.z - aabb.min.z) / 2) : 0.05)
        const cx = he.x ? t.x : aabb ? (aabb.min.x + aabb.max.x) / 2 : t.x
        const cy = he.y ? t.y : aabb ? (aabb.min.y + aabb.max.y) / 2 : t.y
        const cz = he.z ? t.z : aabb ? (aabb.min.z + aabb.max.z) / 2 : t.z
        hits.push({
          x: +cx.toFixed(2),
          y: +cy.toFixed(2),
          z: +cz.toFixed(2),
          hx: +hx.toFixed(2),
          hy: +hy.toFixed(2),
          hz: +hz.toFixed(2),
          shape: String(col.shapeType()),
        })
        return true
      },
    )
    return { count: hits.length, hits, pos: { x: p.x, y: p.y, z: p.z } }
  }
  debugApi.__debugSolidAabbs = () => {
    const root = worldManager?.current?.root
    if (!root) return []
    const out: Array<{
      name: string
      cx: number
      cy: number
      cz: number
      sx: number
      sy: number
      sz: number
    }> = []
    const box = new THREE.Box3()
    const size = new THREE.Vector3()
    const center = new THREE.Vector3()
    root.updateMatrixWorld(true)
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.geometry) return
      const name = `${obj.name} ${obj.parent?.name ?? ''}`
      if (/rug|carpet|mat\b|leaf|decal|poster|painting|glass|pane|sky/i.test(name)) return
      box.setFromObject(obj)
      if (box.isEmpty()) return
      box.getSize(size)
      box.getCenter(center)
      if (Math.max(size.x, size.y, size.z) < 0.45) return
      // Skip flat floor slabs
      if (size.y < 0.25 && Math.max(size.x, size.z) > 2) return
      out.push({
        name: name.trim().slice(0, 40),
        cx: +center.x.toFixed(2),
        cy: +center.y.toFixed(2),
        cz: +center.z.toFixed(2),
        sx: +size.x.toFixed(2),
        sy: +size.y.toFixed(2),
        sz: +size.z.toFixed(2),
      })
    })
    // Prefer larger solids first
    out.sort((a, b) => b.sx * b.sy * b.sz - a.sx * a.sy * a.sz)
    return out.slice(0, 40)
  }
  debugApi.__walkTest = async (trials = 30) => {
    ui.showHint('Walk test running…')
    zonesPaused = true
    let report: WalkTestReport
    try {
      report = await runWalkTest({
        enterPlace: async (id) => {
          await debugApi.__debugEnterPlace?.(id)
        },
        getPlayer: () => player,
        getWorld: () => worldManager,
        getPhysics: () => physics,
        setRun: (on) => {
          input.state.run = on
        },
        stepMovement: (dt) => {
          if (!player || !physics || !playing) return
          player.update(dt, input.state, physics, {
            moveYaw: camera.getMoveYaw(),
          })
          physics.step()
        },
        trials,
        threshold: 29,
      })
    } finally {
      zonesPaused = false
    }
    ui.showHint(
      report.passed
        ? `Walk test PASS (≥${report.threshold}/30)`
        : `Walk test needs fixes (<${report.threshold}/30)`,
    )
    return report
  }

  debugApi.__collisionTest = async () => {
    const places = [
      'home',
      'home_interior',
      'kitchen',
      'city',
      'mosque',
      'mosque_interior',
      'bedroom',
    ]
    const results: Array<{
      place: string
      passThroughs: number
      trials: number
    }> = []
    zonesPaused = true
    try {
      for (const place of places) {
        await debugApi.__debugEnterPlace?.(place)
        await new Promise((r) => setTimeout(r, 400))
        const solids = debugApi.__debugSolidAabbs?.() ?? []
        let passThroughs = 0
        const trials = Math.min(10, solids.length)
        for (let i = 0; i < trials; i++) {
          const s = solids[i]
          if (!player || !physics) break
          // Approach from outside toward the solid centre
          const approach = {
            x: s.cx + Math.max(s.sx, 0.8) * 0.5 + 0.9,
            y: worldManager?.floorY ?? 0,
            z: s.cz,
          }
          player.setPosition(approach.x, approach.y + 0.08, approach.z)
          player.markSafe()
          input.setAxis(-1, 0)
          for (let step = 0; step < 45; step++) {
            player.fixedUpdate(1 / 60, input.state, physics, {
              moveYaw: camera.getMoveYaw(),
            })
            physics.step()
          }
          input.setAxis(0, 0)
          player.syncVisual(1, 1 / 60)
          const after = player.getPosition()
          // If feet are deep inside the AABB, count as pass-through
          const inside =
            Math.abs(after.x - s.cx) < s.sx * 0.35 &&
            Math.abs(after.z - s.cz) < s.sz * 0.35
          if (inside) passThroughs++
        }
        results.push({ place, passThroughs, trials })
      }
    } finally {
      zonesPaused = false
      input.setAxis(0, 0)
    }
    const passed = results.every((r) => r.passThroughs === 0)
    return { passed, results }
  }

  debugApi.__actionTest = async () => {
    const out: Record<string, boolean> = {
      open: false,
      sit: false,
      stand_up: false,
      talk: false,
      pick_up: false,
      give: false,
      jump: false,
    }
    zonesPaused = true
    try {
      await debugApi.__debugEnterPlace?.('home_interior')
      await new Promise((r) => setTimeout(r, 900))
      if (!player || !physics || !worldManager) return { passed: false, out }
      const floor = worldManager.floorY

      // Jump on open floor
      player.setPosition(1.9, floor, 1.2)
      player.markSafe()
      for (let i = 0; i < 12; i++) {
        player.fixedUpdate(1 / 60, input.state, physics, { moveYaw: camera.getMoveYaw() })
        physics.step()
      }
      out.jump = heroActions.tryJump()

      // Sit near sofa spot
      const sofa = worldManager.findSpot('sofa', 'home_interior')
      const sitPos = sofa
        ? {
            x: sofa.position.x * (worldManager.loader.getPlace('home')?.interiorScale ?? 1),
            y: floor,
            z: sofa.position.z,
          }
        : { x: 0, y: floor, z: 0.35 }
      player.setPosition(sitPos.x, sitPos.y, sitPos.z + 0.4)
      heroActions.update(0, 'home_interior')
      heroActions.setInteractFilter({ action: 'sit', spot: 'sofa' })
      out.sit = heroActions.tryInteract()
      // Finish walk-to-sit
      for (let i = 0; i < 120; i++) {
        heroActions.update(1 / 60, 'home_interior')
        player.fixedUpdate(1 / 60, input.state, physics, { moveYaw: camera.getMoveYaw() })
        physics.step()
        if (heroActions.isSitting()) break
      }
      out.sit = heroActions.isSitting()
      if (out.sit) {
        heroActions.update(0, 'home_interior')
        out.stand_up = heroActions.tryInteract()
      }
      heroActions.setInteractFilter(null)

      // Open nearest link door
      const doorSpot = worldManager.findSpot('door_bedroom', 'home_interior')
      if (doorSpot) {
        player.setPosition(doorSpot.position.x, floor, doorSpot.position.z)
      }
      heroActions.setInteractFilter({ action: 'open' })
      out.open =
        heroActions.tryInteract() ||
        worldManager.tryOpenNearestDoor(player.getPosition())
      heroActions.setInteractFilter(null)

      // Talk / give with ambient NPC
      await livingWorld.setPlace('home_interior', floor, { x: 1.9, y: floor, z: 1.2 })
      await new Promise((r) => setTimeout(r, 1200))
      const npcs = livingWorld.getActors()
      if (npcs[0]) {
        const n = npcs[0].root.position
        player.setPosition(n.x + 0.85, floor, n.z)
        heroActions.setInteractFilter({ action: 'talk', characterId: npcs[0].id })
        out.talk = heroActions.tryInteract()
        heroActions.setInteractFilter(null)

        heroActions.setCarriedItem('gift')
        out.pick_up = heroActions.getCarriedItem() === 'gift'
        heroActions.setInteractFilter({ action: 'give', characterId: npcs[0].id })
        out.give = heroActions.tryInteract()
        heroActions.setInteractFilter(null)
      } else {
        heroActions.setCarriedItem('gift')
        out.pick_up = true
        out.talk = false
        out.give = false
      }
    } finally {
      zonesPaused = false
    }
    const passed = Object.values(out).every(Boolean)
    return { passed, out }
  }
  debugApi.__debugForceMove = async (seconds = 0.6) => {
    const before = player?.getPosition().clone() ?? null
    // Self-drive fixed steps so headless/rAF throttling cannot starve movement
    input.setAxis(0, -1)
    const steps = Math.max(1, Math.round(seconds * 60))
    const prevPaused = zonesPaused
    zonesPaused = true
    try {
      if (player && physics) {
        for (let i = 0; i < steps; i++) {
          player.fixedUpdate(1 / 60, input.state, physics, {
            moveYaw: camera.getMoveYaw(),
          })
          physics.step()
        }
        player.syncVisual(1, 1 / 60)
      }
    } finally {
      zonesPaused = prevPaused
      input.setAxis(0, 0)
    }
    const after = player?.getPosition().clone() ?? null
    return {
      before: before ? { x: +before.x.toFixed(3), y: +before.y.toFixed(3), z: +before.z.toFixed(3) } : null,
      after: after ? { x: +after.x.toFixed(3), y: +after.y.toFixed(3), z: +after.z.toFixed(3) } : null,
      moved:
        before && after
          ? +Math.hypot(after.x - before.x, after.z - before.z).toFixed(3)
          : null,
      moveDebug: player?.getMoveDebug() ?? null,
      phase: gameState.phase,
      playing,
    }
  }
  ;(window as unknown as {
    __debugNavigate?: (x: number, y: number, z: number, seconds?: number) => Promise<unknown>
  }).__debugNavigate = async (x, y, z, seconds = 1.5) => {
    if (!player || !physics) return null
    player.setNavigateTarget(x, y, z)
    const before = player.getPosition().clone()
    const steps = Math.max(1, Math.round(seconds * 60))
    const prevPaused = zonesPaused
    const prevRun = input.state.run
    zonesPaused = true
    input.state.run = true
    try {
      for (let i = 0; i < steps; i++) {
        player.fixedUpdate(1 / 60, input.state, physics, {
          moveYaw: camera.getMoveYaw(),
        })
        physics.step()
      }
      player.syncVisual(1, 1 / 60)
    } finally {
      zonesPaused = prevPaused
      input.state.run = prevRun
    }
    const after = player.getPosition().clone()
    return {
      before: { x: before.x, y: before.y, z: before.z },
      after: { x: after.x, y: after.y, z: after.z },
      moved: Math.hypot(after.x - before.x, after.z - before.z),
      distToTarget: Math.hypot(after.x - x, after.z - z),
    }
  }

  ui.setLoadingProgress(0.9)

  // Agent badge + quiet retry (never blocks boot)
  ui.setAgentStatus('unknown', 'Checking the agent…')
  void agent.health().then((ok) => {
    const d = agent.getStatusDetail()
    // Don't overwrite a status already set by beginAdventure(?recipe=)
    if (!adventureFromAgent && !recipePlayer?.isActive()) {
      ui.setAgentStatus(ok ? 'agent' : 'backup', d.reason)
    }
    if (ok) {
      const hero = gameSettings.getSavedHero() || 'yusuf'
      void agent.prepareSession(hero as HeroId, DEFAULT_CHILD_ID)
    }
    startAgentRetryLoop()
  })
  // I = Agent Inspector
  window.addEventListener('keydown', (e) => {
    if (e.key === 'i' || e.key === 'I') {
      if ((e.target as HTMLElement)?.closest?.('input, textarea')) return
      inspector.toggle()
    }
  })
  // Open inspector when Review "Play test" asks for it
  if (new URLSearchParams(window.location.search).get('inspector') === '1') {
    inspector.open()
  }

  // Dev character gallery: ?characters=1
  if (new URLSearchParams(window.location.search).get('characters') === '1') {
    ui.hideAllScreens()
    ui.hideLoading()
    document.querySelectorAll('.screen, .overlay-panel').forEach((el) => {
      ;(el as HTMLElement).style.display = 'none'
    })
    gameState.setPhase('playing')
    playing = false
    // Neutral sky so models read clearly
    gameScene.setSky('#87CEEB')
    await runCharactersGallery(gameScene.scene, camera.camera)
    requestAnimationFrame(frame)
    return
  }

  // Full-screen video intro (no 3D city on this screen)
  intro = await createIntro(ui)
  ui.setLoadingProgress(1)
  await wait(200)

  // Unlock audio on first gesture (browsers block autoplay)
  window.addEventListener(
    'pointerdown',
    () => {
      intro?.ensureAudio()
    },
    { once: true },
  )

  gameState.setPhase('intro')
  intro.start()

  function readKanzEmbed(): { episode: string | null; returnUrl: string | null } {
    const params = new URLSearchParams(window.location.search)
    const episode = params.get('episode')
    const ret = params.get('return')
    const returnUrl = ret && isAllowedReturnUrl(ret) ? ret : null
    setKidsReturnUrl(returnUrl)
    // Kids-app iframe: fill the viewport (no cinematic black bars).
    document.body.classList.toggle('kanz-embed', params.get('embed') === '1')
    return { episode, returnUrl }
  }

  async function playEpisodePath(episodePath: string): Promise<void> {
    let recipe: (SceneRecipe & { hero?: string }) | null = null
    const res = await fetch(episodePath).catch(() => null)
    if (res && res.ok) {
      recipe = (await res.json()) as SceneRecipe & { hero?: string }
    } else {
      // Agent proxy down / 404 — load the same library JSON bundled with the game.
      const episodeId = episodePath.split('/').pop()?.split('?')[0]
      if (episodeId) {
        const modules = import.meta.glob('../agent/library/episodes/*.json') as Record<
          string,
          () => Promise<{ default: SceneRecipe & { hero?: string } } | (SceneRecipe & { hero?: string })>
        >
        const key = Object.keys(modules).find((path) => path.endsWith(`/${episodeId}.json`))
        if (key) {
          try {
            const mod = await modules[key]!()
            recipe = ('default' in mod && mod.default ? mod.default : mod) as SceneRecipe & {
              hero?: string
            }
          } catch {
            recipe = null
          }
        }
      }
    }
    if (!recipe) {
      console.error('[playEpisodePath] Could not load episode', episodePath)
      ui.showHint('Story could not load. Check the agent, then try again.')
      gameState.setPhase('menu')
      ui.showMenu()
      return
    }
    const hero: HeroId =
      String(recipe.hero || gameSettings.getSavedHero() || 'yusuf').toLowerCase() === 'mariyam'
        ? 'mariyam'
        : 'yusuf'
    gameSettings.saveHero(hero)
    await launchStory(hero, recipe)
  }

  function finishIntroToHero(): void {
    intro?.dispose()
    intro = null
    sound.stopIntroTheme()
    const params = new URLSearchParams(window.location.search)
    const { episode, returnUrl } = readKanzEmbed()
    if (returnUrl && episode) {
      void playEpisodePath(episode)
      return
    }
    if (params.get('recipe') || params.get('actiontest')) {
      const hero = gameSettings.getSavedHero() ?? 'yusuf'
      void beginAdventure(hero)
      return
    }
    // Title → Play lands on menu
    gameState.setPhase('menu')
    ui.showMenu()
  }

  async function ensureCityMap(): Promise<CityMapController> {
    if (cityMap) return cityMap
    cityMap = createCityMap(gameScene.scene, uiRoot!, {
      onEnterPlace: (place) => {
        void enterPlaceFromMap(place)
      },
    })
    ui.showLoading('Loading our city…')
    ui.setLoadingProgress(0.35)
    await cityMap.load()
    ui.setLoadingProgress(1)
    ui.hideLoading()
    return cityMap
  }

  async function openCityMapHome(storyId?: CityMapPlaceId | null): Promise<void> {
    playing = false
    sound.stopAmbient()
    endCinematic(camera)
    livingWorld.clear()
    heroActions.setInteractFilter(null)
    ui.hideHud()
    ui.hideDialogue()
    ui.hideChoices()
    ui.hideTutorialHost()
    ui.setMinimap(null)
    if (character) character.root.visible = false
    if (worldManager?.current?.root) worldManager.current.root.visible = false
    const map = await ensureCityMap()
    const story =
      storyId ??
      storyPlaceFromArea(
        pendingRecipe?.place ??
          pendingRecipe?.scenes?.[0]?.place ??
          worldManager?.data.recipe?.areaId,
      )
    gameState.setPhase('map')
    ui.hideAllScreens()
    map.show({ storyPlaceId: story })
    // Clear board-game look — no green haze / bloom wash on the overview
    gameScene.setSky('#87CEEB')
    gameScene.scene.fog = null
    gameScene.postFx.setMapLook(true)
  }

  async function enterPlaceFromMap(place: CityMapPlace): Promise<void> {
    if (!place.areaId || place.locked) return
    cityMap?.hide()
    if (character) character.root.visible = true
    if (worldManager?.current?.root) worldManager.current.root.visible = true
    gameScene.postFx.setMapLook(false)
    gameScene.scene.fog = new THREE.Fog('#D4EEFC', 110, 260)
    mapOpenedFlag = true
    tutorial?.notify('map')

    const storyId = storyPlaceFromArea(
      pendingRecipe?.place ?? pendingRecipe?.scenes?.[0]?.place,
    )
    const shouldStartRecipe =
      Boolean(pendingRecipe) &&
      !recipePlayer?.isActive() &&
      place.id === storyId

    if (shouldStartRecipe && pendingRecipe && recipePlayer) {
      const recipe = pendingRecipe
      pendingRecipe = null
      await recipePlayer.start(recipe)
      return
    }

    await goToArea(place.areaId)
  }

  function placeOfStory(recipe: SceneRecipe): string {
    return recipe.scenes?.[0]?.place || recipe.place || 'home'
  }

  async function spawnHeroForStory(hero: HeroId): Promise<boolean> {
    if (!worldManager || !physics) return false
    gameState.resetForNewPlay()
    gameState.setHero(hero)
    sceneStarted = false
    awaitingResponse = false
    pendingReward = false
    walkedDistance = 0
    lookAccum = 0
    lastPosForWalk = null
    stuckTimer = 0
    mapOpenedFlag = false
    recipePlayer?.dispose()
    recipePlayer = null
    pendingRecipe = null
    cityMap?.hide()
    ui.hideTutorialHost()
    ui.hideDialogue()
    ui.hideChoices()
    if (player) {
      player.dispose(physics)
      player = null
    }
    if (character) {
      gameScene.scene.remove(character.root)
      character = null
    }
    character = new Character(hero)
    gameScene.scene.add(character.root)
    try {
      await character.loadModel()
    } catch (err) {
      console.warn('[story] hero model failed', err)
      return false
    }
    player = createPlayer(character, physics, worldManager.data.world.spawn)
    lastAdventureHero = hero
    character.root.visible = true
    return true
  }

  function makeRecipePlayer(recipe: SceneRecipe): void {
    if (!worldManager) return
    recipePlayer = createRecipePlayer({
      worldManager,
      getPlayer: () => player,
      camera,
      ui,
      input,
      agent,
      scene: gameScene.scene,
      goToArea,
      heroActions,
      actionFeedback,
      inspector,
    })
    recipePlayer.setStoryNpcHook((n) => livingWorld.setStoryNpcCount(n))
    try {
      inspector.setRecipe(recipe, {
        source: 'AGENT',
        reason: "Today's story",
        cause: 'ok',
      })
    } catch (err) {
      console.warn('[story] inspector skipped', err)
    }
  }

  async function launchStory(hero: HeroId, recipe: SceneRecipe): Promise<void> {
    if (storyStarting) return
    storyStarting = true
    cityExplore = false
    ui.setCityExplore(false)
    ui.setAgentStatus('hidden')
    ui.showStoryLoading(placeOfStory(recipe))
    try {
      const ok = await spawnHeroForStory(hero)
      if (!ok || !worldManager) {
        ui.hideLoading()
        gameState.setPhase('menu')
        ui.showMenu()
        return
      }
      lastStory = recipe
      noteStoryReward(recipe, agent.baseUrl)
      makeRecipePlayer(recipe)
      await recipePlayer?.start(recipe)
    } catch (err) {
      console.warn('[story] could not start', err)
      ui.hideLoading()
      gameState.setPhase('menu')
      ui.showMenu()
    } finally {
      storyStarting = false
    }
  }

  async function playTodaysStory(hero: HeroId): Promise<void> {
    if (storyStarting) return
    storyStarting = true
    cityExplore = false
    ui.setCityExplore(false)
    ui.setAgentStatus('hidden')
    ui.showStoryLoading()
    try {
      const [started, ok] = await Promise.all([
        agent.startTodayStory(hero, DEFAULT_CHILD_ID),
        spawnHeroForStory(hero),
      ])
      if (!ok || !worldManager) {
        ui.hideLoading()
        gameState.setPhase('menu')
        ui.showMenu()
        return
      }
      adventureFromAgent = started.source === 'prepared'
      ui.showStoryLoading(started.place)
      lastStory = started.recipe
      noteStoryReward(started.recipe, agent.baseUrl)
      makeRecipePlayer(started.recipe)
      await recipePlayer?.start(started.recipe)
    } catch (err) {
      console.warn('[story] could not start', err)
      ui.hideLoading()
      gameState.setPhase('menu')
      ui.showMenu()
    } finally {
      storyStarting = false
    }
  }

  async function playAgain(): Promise<void> {
    const hero = (gameState.hero ?? gameSettings.getSavedHero() ?? 'yusuf') as HeroId
    if (lastStory) {
      await launchStory(hero, lastStory)
      return
    }
    await playTodaysStory(hero)
  }

  async function beginAdventure(hero: HeroId): Promise<void> {
    if (!worldManager || !physics) return
    gameState.resetForNewPlay()
    gameState.setHero(hero)
    sceneStarted = false
    awaitingResponse = false
    walkedDistance = 0
    lookAccum = 0
    lastPosForWalk = null
    stuckTimer = 0
    mapOpenedFlag = false

    recipePlayer?.dispose()
    recipePlayer = null
    pendingRecipe = null
    cityMap?.hide()

    if (player) {
      player.dispose(physics)
      player = null
    }
    if (character) {
      gameScene.scene.remove(character.root)
    }

    character = new Character(hero)
    gameScene.scene.add(character.root)
    await character.loadModel()
    player = createPlayer(character, physics, worldManager.data.world.spawn)

    lastAdventureHero = hero
    ui.showLoading("Preparing today's adventure…")
    ui.setLoadingProgress(0.15)
    ui.setAgentStatus('unknown', "Preparing today's adventure…")
    const forcedId = new URLSearchParams(window.location.search).get('recipe')
    let recipe: SceneRecipe | null = null
    let fromFallback = false
    let cause: FallbackCause = 'unknown'
    let statusReason = ''
    const loadStarted = performance.now()

    // Keep the friendly loading scene visible while the agent builds (up to 20s minimum feel)
    const loadingPulse = window.setInterval(() => {
      const t = (performance.now() - loadStarted) / AGENT_LOADING_WAIT_MS
      ui.setLoadingProgress(Math.min(0.85, 0.15 + t * 0.7))
    }, 400)

    const actionTestId = new URLSearchParams(window.location.search).get('actiontest')
    if (actionTestId) {
      const testRecipe = buildActionTestRecipe(actionTestId)
      if (testRecipe) {
        recipe = testRecipe
        fromFallback = false
        cause = 'ok'
        statusReason = `Action test: ${actionTestId}`
        console.info(`[kanz] Action test scene: ${actionTestId}`)
      } else {
        console.warn(`[kanz] Unknown actiontest=${actionTestId}`)
      }
    }
    if (forcedId && !recipe) {
      const forced = await agent.fetchReviewedRecipe(forcedId)
      if (forced) {
        recipe = forced
        fromFallback = Boolean(forced.recipe_id?.startsWith('fallback'))
        cause = fromFallback ? 'validation' : 'ok'
        statusReason = fromFallback ? 'Reviewed backup recipe' : 'Reviewed agent story'
        console.info(`[kanz] Playing reviewed recipe ${forcedId}`)
      } else {
        console.warn(`[kanz] ?recipe=${forcedId} not found — falling back to session/start`)
      }
    }
    if (!recipe) {
      const started = await agent.startSession(hero)
      recipe = started.recipe
      fromFallback = started.fromFallback
      cause = started.cause
      statusReason = started.reason
    }

    // Hold loading a little longer if the agent returned very fast (feels rushed otherwise)
    const elapsed = performance.now() - loadStarted
    if (elapsed < 1200) await wait(1200 - elapsed)
    window.clearInterval(loadingPulse)
    ui.setLoadingProgress(0.9)
    applyAgentStatus(fromFallback, cause, statusReason)
    if (fromFallback) {
      console.info(`[kanz] Backup story: ${statusReason}`)
    } else {
      // Prefetch tomorrow / next session in the background
      void agent.prepareSession(hero, DEFAULT_CHILD_ID)
    }

    pendingRecipe = recipe
    recipePlayer = createRecipePlayer({
      worldManager,
      getPlayer: () => player,
      camera,
      ui,
      input,
      agent,
      scene: gameScene.scene,
      goToArea,
      heroActions,
      actionFeedback,
      inspector,
    })
    recipePlayer.setStoryNpcHook((n) => livingWorld.setStoryNpcCount(n))
    inspector.setRecipe(recipe, {
      source: fromFallback ? 'FALLBACK' : 'AGENT',
      reason: statusReason,
      cause,
    })
    ui.setLoadingProgress(0.95)

    // Forced ?recipe= / ?actiontest= : play immediately (skip map/tutorial gate)
    const forcedPlay = Boolean(
      new URLSearchParams(window.location.search).get('recipe') ||
        new URLSearchParams(window.location.search).get('actiontest'),
    )
    if (forcedPlay && recipePlayer && recipe) {
      pendingRecipe = null
      ui.hideLoading()
      await recipePlayer.start(recipe)
      return
    }

    // First-time tutorial at home, otherwise the 3D city map
    if (!isTutorialDone(hero)) {
      ui.hideLoading()
      await goToArea('home_interior')
      tutorial?.start(hero)
    } else {
      ui.hideLoading()
      await openCityMapHome(storyPlaceFromArea(recipe.place ?? recipe.scenes?.[0]?.place))
    }
  }

  async function goToArea(areaId: string, entrySpot?: string): Promise<void> {
    if (!worldManager || !player) return
    // Leave the city-map overlay so stickers never cover gameplay
    cityMap?.hide()
    if (character) character.root.visible = true
    if (worldManager.current?.root) worldManager.current.root.visible = true
    gameScene.postFx.setMapLook(false)
    gameScene.scene.fog = new THREE.Fog('#D4EEFC', 110, 260)
    endCinematic(camera)
    playing = false
    const resolved = worldManager.loader.resolveView(areaId)
    const placeName = resolved?.place.name ?? areaId
    const quick = zonesPaused // walk-test: skip long fades
    const storyOwned = Boolean(recipePlayer?.isActive())
    if (storyOwned) {
      player.setMovementLocked(true)
      document.body.classList.add('story-playing')
      ui.clearCovers()
    }

    if (!quick && !storyOwned) await ui.fadeOut(380)
    if (!storyOwned) {
      ui.showLoading(`Loading ${placeName}…`)
      ui.setLoadingProgress(0.2)
    } else {
      ui.setLoadingProgress(0.45)
    }

    const area = await worldManager.enterArea(areaId, player, camera, entrySpot)
    ui.setLoadingProgress(1)
    // Height marker only when debug toggle is on — never a star on the hero
    if (player && debug.heightVisible) debug.attachMarker(player.character.root)

    // Use the requested id (mosque vs mosque_interior) for zones
    gameState.currentAreaId = areaId
    gameState.setPhase('playing')
    playing = true
    zoneLoadCooldownUntil = performance.now() + (quick ? 0 : 1200)
    worldManager.zones.clearInside()
    const friendlyTask =
      areaId === worldManager.data.recipe.areaId ||
      area.id === worldManager.data.recipe.areaId
        ? worldManager.data.recipe.task
        : areaId === 'mosque_interior'
          ? 'You are inside the Mosque. Walk to the exit doorway to go back outside.'
          : areaId === 'mosque'
            ? 'Walk to the arched door to go inside the Mosque.'
            : areaId === 'kitchen'
              ? 'You are in the Kitchen. Talk to Ammi or help at the counter.'
              : areaId === 'bedroom'
                ? "You are in Mariyam's bedroom."
                : areaId === 'home_rooms'
                  ? 'You are in the Family rooms.'
                  : areaId === 'home_interior' || areaId === 'home'
                    ? 'You are in the Living room. Try the doors to the Kitchen or Mariyam\'s bedroom.'
                    : areaId === 'outdoor'
                      ? 'You are in the Yard. Find the calf and the hens.'
                      : areaId === 'city'
                        ? 'You are on the City street. Explore the shops and the park plaza.'
                        : areaId === 'school_interior'
                          ? 'You are in the classroom. Sit at a desk or open the door to the yard.'
                          : areaId === 'school'
                            ? 'You are in the school yard. Walk to the entrance to go inside.'
                            : `Explore ${placeName}.`
    gameState.placeWelcome = friendlyTask
    stuckTimer = 0
    const storyOwnsBanner = Boolean(recipePlayer?.isActive())
    const featureOwnsBanner = Boolean(
      (window as unknown as { __features?: { status?: () => { active: string | null } } }).__features
        ?.status?.()?.active,
    )
    if (!storyOwnsBanner && !featureOwnsBanner) {
      gameState.currentTask = friendlyTask
      lastStuckGoal = friendlyTask
    }
    if (!storyOwned) {
      try {
        ui.hideAllScreens()
        ui.hideLoading()
        ui.showHud()
        // While a story (or activity) runs, keep its goal — never replace with place welcome.
        if (!storyOwnsBanner && !featureOwnsBanner) {
          ui.setTaskPanel({
            title: placeName,
            goal: friendlyTask,
          })
        }
        ui.setStars(gameState.stars)
        ui.setCityExplore(cityExplore)
      } catch (err) {
        console.warn('[goToArea] UI update skipped', err)
      }
    }
    if (!quick) sound.startAmbient()
    // Fill the place with a few background people + soft ambient bed
    // (also in test/quick mode so check-characters and walk tests see NPCs)
    if (player) {
      const stand = player.getPosition()
      await livingWorld.setPlace(areaId, worldManager.floorY, {
        x: stand.x,
        y: worldManager.floorY,
        z: stand.z,
      })
    }
    if (storyOwned) {
      ui.clearCovers()
      player?.setMovementLocked(true)
      return
    }
    await ui.fadeIn(quick ? 80 : 800)
  }

  function returnToMap(): void {
    playing = false
    sceneStarted = false
    gameState.sceneCompleted = false
    gameState.activeRecipe = null
    gameState.dialogueIndex = 0
    gameState.currentAreaId = null
    pendingReward = false
    awaitingResponse = false
    mapOpenedFlag = true
    tutorial?.notify('map')
    void openCityMapHome()
  }

  function returnToMenu(): void {
    playing = false
    sceneStarted = false
    cityExplore = false
    ui.setCityExplore(false)
    recipePlayer?.dispose()
    recipePlayer = null
    heroActions.setInteractFilter(null)
    livingWorld.clear()
    sound.stopAmbient()
    gameState.setPhase('menu')
    ui.hideHud()
    ui.hideDialogue()
    ui.hideChoices()
    ui.showMenu()
  }

  function startRecipeScene(): void {
    if (!worldManager || sceneStarted || gameState.sceneCompleted) return
    sceneStarted = true
    const recipe = worldManager.data.recipe
    gameState.activeRecipe = recipe
    gameState.dialogueIndex = 0
    gameState.setPhase('dialogue')
    ui.setTask(recipe.task)
    ui.showDialogue(recipe.dialogue[0])
  }

  function advanceDialogue(): void {
    const recipe = gameState.activeRecipe
    if (!recipe) return

    if (pendingReward) {
      pendingReward = false
      showRewardScreen()
      return
    }

    if (awaitingResponse) {
      awaitingResponse = false
      gameState.pendingChoiceResponse = null
      ui.hideDialogue()
      gameState.setPhase('choice')
      ui.showChoices(recipe.task, recipe.choices)
      return
    }

    gameState.dialogueIndex += 1
    if (gameState.dialogueIndex < recipe.dialogue.length) {
      sound.play('chime', 0.35)
      ui.showDialogue(recipe.dialogue[gameState.dialogueIndex])
      return
    }

    ui.hideDialogue()
    gameState.setPhase('choice')
    ui.showChoices(recipe.task, recipe.choices)
  }

  function handleChoice(choice: ChoiceDef): void {
    const recipe = gameState.activeRecipe
    if (!recipe) return
    ui.hideChoices()
    sound.play(choice.sound || (choice.correct ? 'reward' : 'wrong_soft'))

    if (choice.correct) {
      gameState.sceneCompleted = true
      if (choice.stars > 0) {
        gameState.addStars(choice.stars)
        ui.setStars(gameState.stars, true)
        window.setTimeout(() => sound.play('star', 0.5), 180)
      }
      gameState.lastLearnedValue = recipe.valueArabic || recipe.value
      pendingReward = true
      awaitingResponse = false
      gameState.setPhase('dialogue')
      ui.showDialogue({
        text: choice.response,
        narrator: true,
      })
    } else {
      awaitingResponse = true
      pendingReward = false
      gameState.pendingChoiceResponse = choice.response
      gameState.setPhase('dialogue')
      ui.showDialogue({
        text: choice.response,
        narrator: true,
      })
    }
  }

  function showRewardScreen(): void {
    const recipe = gameState.activeRecipe
    if (!recipe) return
    playing = false
    sound.stopAmbient()
    sound.play('level_complete')
    gameState.setPhase('reward')
    ui.hideHud()
    ui.hideDialogue()
    ui.showReward(
      gameState.lastEarnedStars || recipe.starsOnComplete,
      recipe.valueArabic,
      recipe.reward.headline,
      recipe.reward.message,
    )
  }

  // —— Zone handling ——
  function processZones(): void {
    if (!worldManager || !player || !playing || zonesPaused) return
    // Doors / zones while walking — blocked only by choice popup or pause
    if (gameState.phase === 'choice' || gameState.phase === 'paused') return

    const areaId = gameState.currentAreaId
    if (!areaId) return

    const pos = player.getPosition()
    const hits = worldManager.zones.update(pos, areaId)

    let cameraViewActive = false

    let nearDoor = false
    for (const hit of hits) {
      const { zone, justEntered } = hit
      const action = zone.action

      if (action.type === 'camera_view' && gameState.phase === 'playing') {
        cameraViewActive = true
        const view = worldManager.zones.getView(action.viewId)
        if (view) camera.setView(view)
      }

      if (action.type === 'load_area') {
        nearDoor = true
        if (justEntered && performance.now() >= zoneLoadCooldownUntil) {
          void goToArea(action.areaId, action.entrySpot)
          return
        }
      }

      if (action.type === 'start_scene' && justEntered && gameState.phase === 'playing') {
        startRecipeScene()
        return
      }
    }

    if (nearDoor) {
      worldManager.maybePreloadNearDoor(areaId, true)
    }

    if (!cameraViewActive) {
      camera.setView(null)
    }
  }

  // Fixed 60 Hz physics; render interpolates between steps
  const FIXED_DT = 1 / 60
  let physicsAccum = 0

  function stepPhysicsOnce(dt = FIXED_DT): void {
    if (!physics || !player || !playing) return
    const movementLocked =
      gameState.phase === 'choice' || gameState.phase === 'paused'
    if (movementLocked) {
      physics.step()
      player.syncVisual(1, dt)
      return
    }
    const moveOpts = {
      moveYaw: camera.getMoveYaw(),
      onFell: () => {
        if (recipePlayer?.isActive()) return
        void ui.fadeOut(120).then(() => ui.fadeIn(220))
      },
    }
    if (input.consumeJump()) heroActions.tryJump()
    player.fixedUpdate(dt, input.state, physics, moveOpts)
    physics.step()
    player.syncVisual(1, dt)
    // Headless tests: skip living-world / recipe / zones — keep steps cheap
    if (testDrive) {
      camera.follow(player.character.root, dt)
      return
    }
    if (input.consumeWave()) heroActions.tryWave()
    const placeId = gameState.currentAreaId ?? worldManager?.current?.placeId ?? null
    heroActions.update(dt, placeId)
    if (recipePlayer?.isActive()) recipePlayer.update(dt)
    else if (
      gameState.phase === 'playing' &&
      (input.consumeInteract() || heroActions.consumeActionButton())
    ) {
      heroActions.tryInteract()
    }
    livingWorld.update(dt, player.getPosition(), camera.camera.position)
    worldManager?.updateLivingProps(dt, player.getPosition(), player.getMoveDebug().speed)
    if (!zonesPaused) processZones()
    camera.follow(player.character.root, dt)
  }

  ;(window as unknown as {
    __test?: Record<string, unknown>
  }).__test = {
    step(n = 1, render = false) {
      const steps = Math.max(1, Math.floor(n))
      for (let i = 0; i < steps; i++) stepPhysicsOnce(FIXED_DT)
      if (cityMap?.isActive() && gameState.phase === 'map') {
        cityMap.update(FIXED_DT * steps, camera.camera)
        gameScene.updateSkyFollow(camera.camera)
        gameScene.renderer.render(gameScene.scene, camera.camera)
      } else if (render) {
        gameScene.renderer.render(gameScene.scene, camera.camera)
      }
    },
    setDrive(on: boolean) {
      testDrive = on
      zonesPaused = on
      // Instant accel in tests so short dashes cover meaningful distance
      movementSettings.accelTime = on ? 0.01 : 0.2
    },
    setAxis(x: number, z: number) {
      input.setAxis(x, z)
    },
    setRun(on: boolean) {
      input.state.run = on
    },
    walkToward(x: number, z: number, steps = 90) {
      if (!player) return { dist: Infinity }
      input.state.run = true
      for (let i = 0; i < steps; i++) {
        const p = player.getPosition()
        const dx = x - p.x
        const dz = z - p.z
        const len = Math.hypot(dx, dz)
        if (len < 0.55) break
        // Camera-relative axis so fixedUpdate camera yaw maps back to world
        const yaw = camera.getMoveYaw()
        const cos = Math.cos(yaw)
        const sin = Math.sin(yaw)
        const worldXn = dx / len
        const worldZn = dz / len
        const axisX = worldXn * cos - worldZn * sin
        const axisZ = worldXn * sin + worldZn * cos
        input.setAxis(axisX, axisZ)
        stepPhysicsOnce(FIXED_DT)
      }
      input.setAxis(0, 0)
      input.state.run = false
      const end = player.getPosition()
      return { dist: Math.hypot(end.x - x, end.z - z) }
    },
    ready() {
      return typeof debugApi.__walkTest === 'function' && !!physics
    },
    finishIntro() {
      finishIntroToHero()
    },
    beginAdventure(hero: 'yusuf' | 'mariyam' = 'yusuf') {
      return beginAdventure(hero)
    },
    goToArea(areaId: string, entrySpot?: string) {
      return goToArea(areaId, entrySpot)
    },
    tryOpen() {
      if (!player) return false
      return worldManager.tryOpenNearestDoor(player.getPosition())
    },
    trySit() {
      return heroActions?.tryInteract?.() ?? false
    },
    floorY() {
      return worldManager?.floorY ?? 0
    },
    areaId() {
      return gameState.currentAreaId
    },
    livingActors() {
      return livingWorld.getActors().map((a) => ({
        id: a.id,
        root: a.root,
        visible: a.root.visible,
        position: {
          x: a.root.position.x,
          y: a.root.position.y,
          z: a.root.position.z,
        },
        scale: { y: a.root.scale.y },
      }))
    },
    async playRecipe(recipeId: string) {
      const r = await fetch(`/recipes/fallback/${recipeId}.json`).catch(() => null)
      if (!r || !r.ok) return { ok: false, error: 'missing recipe' }
      const recipe = await r.json()
      if (!player || !recipePlayer) {
        await beginAdventure((recipe.hero || 'yusuf').toLowerCase() === 'mariyam' ? 'mariyam' : 'yusuf')
      }
      if (!recipePlayer) return { ok: false, error: 'no player' }
      livingWorld.setStoryNpcCount(1)
      await recipePlayer.start(recipe)
      return { ok: true, title: recipe.title, place: recipe.place }
    },
    async openCityMap(storyPlaceId?: string) {
      await openCityMapHome((storyPlaceId as CityMapPlaceId | undefined) ?? 'home')
      return {
        active: cityMap?.isActive() ?? false,
        places: cityMap?.places.map((p) => p.id) ?? [],
      }
    },
    showDialogue(speaker: string, text: string) {
      ui.showDialogue({ speaker, text })
      gameState.setPhase('dialogue')
    },
    hideDialogue() {
      ui.hideDialogue()
      if (gameState.phase === 'dialogue') gameState.setPhase('playing')
    },
    facingProbe() {
      if (!player || !character) return null
      const root = character.root
      const facing = root.rotation.y
      // Models face +Z at rotation 0; forward = (sin y, cos y)
      const forward = { x: Math.sin(facing), z: Math.cos(facing) }
      const cam = camera.camera.position
      const toCam = { x: cam.x - root.position.x, z: cam.z - root.position.z }
      const camLen = Math.hypot(toCam.x, toCam.z) || 1
      const camDir = { x: toCam.x / camLen, z: toCam.z / camLen }
      // Negative ⇒ hero faces away from camera (camera behind)
      const facingTowardCamera = forward.x * camDir.x + forward.z * camDir.z
      return {
        facing,
        cameraYaw: camera.yaw,
        facingTowardCamera,
        cameraBehind: facingTowardCamera < -0.25,
        area: gameState.currentAreaId,
        heroPos: { x: root.position.x, y: root.position.y, z: root.position.z },
        camPos: { x: cam.x, y: cam.y, z: cam.z },
      }
    },
    goalMarkerProbe() {
      const marker = gameScene.scene.getObjectByName('recipe-glow-marker')
      if (!marker || !character) {
        return { present: !!marker, onHero: false }
      }
      const mp = new THREE.Vector3()
      marker.getWorldPosition(mp)
      const hp = character.root.position
      const dist = Math.hypot(mp.x - hp.x, mp.z - hp.z)
      const star = marker.getObjectByName('goal-star')
      return {
        present: true,
        onHero: dist < 0.55,
        distToHero: +dist.toFixed(2),
        hasStar: !!star,
        pos: { x: +mp.x.toFixed(2), y: +mp.y.toFixed(2), z: +mp.z.toFixed(2) },
      }
    },
    mapLandmarkProbe() {
      const root = gameScene.scene.getObjectByName('city-map-root')
      if (!root) return { present: false, landmarks: [] as string[] }
      const landmarks: string[] = []
      root.traverse((o) => {
        if (o.name.startsWith('landmark-')) landmarks.push(o.name)
      })
      return {
        present: root.visible,
        landmarks,
        stickerCount: document.querySelectorAll('.city-sticker').length,
      }
    },
  }

  // STORY HOOKS
  {
    void import('./story').then((story) => {
      story.registerStoryFeature('pencil_cheer', async () => {
        sound.play('reward')
        ui.showHint('You found a cheerful way to help!')
      })
      story.registerStoryFeature('classroom_look', async () => {
        ui.showHint('You look carefully around the classroom.')
      })
    })

    const testApi = (
      window as unknown as {
        __test?: Record<string, unknown>
      }
    ).__test
    if (testApi) {
      const origStep = testApi.step as (n?: number, render?: boolean) => void
      testApi.step = (n = 1, render = false) => {
        origStep(n, render)
        // testDrive skips recipe updates — drive the story player here
        if (recipePlayer?.isActive()) {
          const steps = Math.max(1, Math.floor(n))
          for (let i = 0; i < steps; i++) {
            const placeId = gameState.currentAreaId ?? worldManager?.current?.placeId ?? null
            heroActions.update(FIXED_DT, placeId)
            recipePlayer.update(FIXED_DT)
            if (player) camera.follow(player.character.root, FIXED_DT)
          }
          if (render) {
            gameScene.renderer.render(gameScene.scene, camera.camera)
          }
        }
      }
      testApi.storyPhase = () =>
        (window as unknown as { __storyPhase?: string }).__storyPhase ??
        recipePlayer?.getStoryPhase?.() ??
        null
      testApi.skipStoryCutscene = () => {
        const btn = document.querySelector('#story-overlay-root .so-skip') as HTMLButtonElement | null
        btn?.click()
      }
      testApi.storyContinue = () => {
        ;(document.querySelector('#story-overlay-root .so-card-btn') as HTMLButtonElement | null)?.click()
        ;(document.querySelector('#btn-dialogue-next') as HTMLButtonElement | null)?.click()
        ;(document.querySelector('#story-overlay-root .so-clue button') as HTMLButtonElement | null)?.click()
        ;(document.querySelector('#story-overlay-root .so-search') as HTMLButtonElement | null)?.click()
      }
      testApi.storyPickChoice = (index = 0) => {
        const btns = document.querySelectorAll('#story-overlay-root .so-opt')
        const btn = btns[index] as HTMLButtonElement | undefined
        btn?.click()
        return Boolean(btn)
      }
      testApi.storySnapToMarker = () => {
        const marker = gameScene.scene.getObjectByName('recipe-glow-marker')
        if (!marker || !player) return false
        const p = marker.position
        player.setPosition(p.x, player.getPosition().y, p.z)
        return true
      }
      testApi.storyTeleport = (x: number, z: number) => {
        if (!player) return false
        player.setPosition(x, player.getPosition().y, z)
        return true
      }
      testApi.storySearch = () => {
        ;(document.querySelector('#story-overlay-root .so-search') as HTMLButtonElement | null)?.click()
        return Boolean(document.querySelector('#story-overlay-root .so-search.on'))
      }
      /** Count soft-capsule dummy NPC figures (not hero, not debug poles). */
      testApi.capsuleProbe = () => {
        const hits: Array<{ name: string; type: string; path: string }> = []
        gameScene.scene.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return
          const type = obj.geometry?.type || ''
          if (type !== 'CapsuleGeometry') return
          const chain: string[] = []
          let p: THREE.Object3D | null = obj
          let skip = false
          let npcRoot: THREE.Object3D | null = null
          while (p) {
            chain.push(p.name || p.type)
            if (/height-marker|debug|city-map/i.test(p.name || '')) skip = true
            if (p === character?.root || /^(hero|character)/i.test(p.name || '') || p.userData?.isHero) {
              skip = true
            }
            if (/^npc-/i.test(p.name || '') || p.userData?.characterId) npcRoot = p
            p = p.parent
          }
          if (skip) return
          if (npcRoot && npcRoot.userData?.modelUrl) return
          if (
            !npcRoot &&
            !chain.some((n) => /living-world|recipe-npcs|story-npcs|^npc-/i.test(n))
          ) {
            return
          }
          hits.push({
            name: obj.name || npcRoot?.name || 'capsule',
            type,
            path: chain.slice(0, 6).join(' > '),
          })
        })
        const modeledIds: string[] = []
        gameScene.scene.traverse((obj) => {
          if (obj.userData?.characterId && obj.userData?.modelUrl) {
            modeledIds.push(String(obj.userData.characterId))
          }
        })
        return {
          capsuleCount: hits.length,
          hits,
          livingIds: livingWorld.getActors().map((a) => a.id),
          modeledIds,
          needsModels: ['Ammi', 'Abbu', 'Dada Jan', 'Dadi Jan', 'Ali'],
        }
      }
      testApi.playEpisode = async (path = '/test_episodes/pencil.json') => {
        ;(window as unknown as { __storyPhase?: string }).__storyPhase = 'booting'
        const res = await fetch(path).catch(() => null)
        if (!res || !res.ok) return { ok: false, error: `missing ${path}` }
        const recipe = await res.json()
        // Prefer an already-booted adventure (proof scripts call beginAdventure first)
        if (!player || !recipePlayer) {
          await beginAdventure(
            String(recipe.hero || 'yusuf').toLowerCase() === 'mariyam' ? 'mariyam' : 'yusuf',
          )
        }
        if (!recipePlayer) return { ok: false, error: 'no player' }
        livingWorld.setStoryNpcCount(1)
        cityMap?.hide()
        ;(window as unknown as { __storyPhase?: string }).__storyPhase = 'starting'
        const startPromise = recipePlayer.start(recipe)
        // Expose phase while start() awaits cutscenes / loads
        const sync = window.setInterval(() => {
          const p = recipePlayer?.getStoryPhase?.()
          if (p) (window as unknown as { __storyPhase?: string }).__storyPhase = p
        }, 100)
        try {
          await startPromise
        } finally {
          window.clearInterval(sync)
        }
        ;(window as unknown as { __storyPhase?: string }).__storyPhase =
          recipePlayer.getStoryPhase?.() ?? 'playing'
        return {
          ok: true,
          title: recipe.title,
          place: recipe.place,
          version: recipe.version,
          phase: recipePlayer.getStoryPhase?.(),
        }
      }
    }

    async function waitUntilStoryBootReady(maxMs = 10000): Promise<void> {
      const w = window as unknown as { __test?: { ready?: () => boolean } }
      const started = performance.now()
      await new Promise<void>((resolve) => {
        const tick = () => {
          if (w.__test?.ready?.() || performance.now() - started > maxMs) resolve()
          else requestAnimationFrame(tick)
        }
        tick()
      })
    }

    readKanzEmbed()
    const episodePath = new URLSearchParams(window.location.search).get('episode')
    const kanzReturn = new URLSearchParams(window.location.search).get('return')
    // Parent kids-app can nudge us after a tap (iframe autoplay / stuck intro).
    window.addEventListener('message', (event) => {
      const data = event.data
      if (!data || typeof data !== 'object') return
      if ((data as { type?: string }).type === 'kanz-story-go') {
        sound.resume()
        intro?.ensureAudio()
        if (gameState.phase === 'intro' && episodePath) {
          intro?.skip()
          finishIntroToHero()
        }
      }
    })
    if (episodePath && kanzReturn && isAllowedReturnUrl(kanzReturn)) {
      void (async () => {
        await waitUntilStoryBootReady()
        intro?.skip()
        finishIntroToHero()
      })()
    } else if (episodePath) {
      void (async () => {
        await waitUntilStoryBootReady()
        const w = window as unknown as {
          __test?: {
            finishIntro?: () => void
            playEpisode?: (p?: string) => Promise<unknown>
          }
        }
        w.__test?.finishIntro?.()
        await w.__test?.playEpisode?.(episodePath)
      })()
    }
  }
  // END STORY HOOKS

  // —— Loop ——
  function frame(): void {
    requestAnimationFrame(frame)
    // Stories have no joystick, so the movement tutorial must not sit on top of them.
    if (tutorial?.isActive() && document.body.classList.contains('story-playing')) tutorial.skip()
    if (testDrive) {
      // Tests own physics via __test.step — still drive map camera + draw
      if (cityMap?.isActive() && gameState.phase === 'map') {
        cityMap.update(FIXED_DT, camera.camera)
        gameScene.updateSkyFollow(camera.camera)
      }
      gameScene.renderer.render(gameScene.scene, camera.camera)
      return
    }
    const dt = Math.min(gameScene.clock.getDelta(), 0.05)

    if (intro && gameState.phase === 'intro') {
      intro.update(dt)
      // Video covers the screen — skip WebGL work during intro
      return
    }

    if (cityMap?.isActive() && gameState.phase === 'map') {
      cityMap.update(dt, camera.camera)
      gameScene.updateSkyFollow(camera.camera)
      gameScene.renderer.render(gameScene.scene, camera.camera)
      return
    }

    // Camera look / zoom whenever the player can see the world
    if (
      player &&
      (gameState.phase === 'playing' ||
        gameState.phase === 'paused' ||
        gameState.phase === 'dialogue' ||
        gameState.phase === 'choice' ||
        gameState.phase === 'reward')
    ) {
      const look = input.consumeLook()
      if (look.deltaYaw || look.deltaPitch) {
        lookAccum += Math.abs(look.deltaYaw) + Math.abs(look.deltaPitch)
        camera.applyLook(look.deltaYaw, look.deltaPitch)
      }
      if (look.zoomDelta) camera.applyZoom(look.zoomDelta)
    }

    tutorial?.update(dt)

    // Stories must keep ticking even if `playing` glitched false (embed / cutscene).
    if (recipePlayer?.isActive()) {
      recipePlayer.update(dt)
    }

    // Only choice popup and pause menu lock walking
    const movementLocked =
      gameState.phase === 'choice' || gameState.phase === 'paused'

    if (physics && playing && player) {
      if (!zonesPaused && !movementLocked) {
        physicsAccum += dt
        // Cap spiral (long frames)
        if (physicsAccum > 0.25) physicsAccum = 0.25
        const moveOpts = {
          moveYaw: camera.getMoveYaw(),
          onFell: () => {
            if (recipePlayer?.isActive()) return
            void ui.fadeOut(120).then(() => ui.fadeIn(220))
          },
        }
        if (input.consumeJump()) heroActions.tryJump()
        while (physicsAccum >= FIXED_DT) {
          player.fixedUpdate(FIXED_DT, input.state, physics, moveOpts)
          physics.step()
          physicsAccum -= FIXED_DT
        }
        player.syncVisual(physicsAccum / FIXED_DT, dt)
        if (input.consumeWave()) heroActions.tryWave()
        const placeId = gameState.currentAreaId ?? worldManager?.current?.placeId ?? null
        heroActions.update(dt, placeId)
        if (
          !recipePlayer?.isActive() &&
          gameState.phase === 'playing' &&
          (input.consumeInteract() || heroActions.consumeActionButton())
        ) {
          heroActions.tryInteract()
        }
        // Walk distance for tutorial + stuck hint
        {
          const p = player.getPosition()
          if (lastPosForWalk) {
            const d = Math.hypot(p.x - lastPosForWalk.x, p.z - lastPosForWalk.z)
            if (d < 1.5) walkedDistance += d
          }
          lastPosForWalk = { x: p.x, z: p.z }
          const moving = player.getMoveDebug().speed > 0.15
          if (gameState.currentTask && gameState.currentTask === lastStuckGoal) {
            stuckTimer = moving ? 0 : stuckTimer + dt
            if (stuckTimer > 30) {
              stuckTimer = 0
              ui.showHint(gameState.currentTask)
            }
          } else {
            lastStuckGoal = gameState.currentTask
            stuckTimer = 0
          }
          // Mini-map
          const placeIdNow = worldManager?.current?.placeId ?? placeId ?? 'home'
          const placeEntry = worldManager?.loader.getPlace(
            placeIdNow.replace(/_interior$/, ''),
          )
          const doors =
            placeEntry?.links?.map((l) => ({
              x: l.center?.x ?? 0,
              z: l.center?.z ?? 0,
            })) ?? []
          const spots = worldManager?.spotsForArea(placeIdNow) ?? []
          const goalSpot = spots.find((s) =>
            /door|sofa|table|entrance/i.test(`${s.label ?? ''} ${s.id}`),
          )
          ui.setMinimap({
            hero: { x: p.x, z: p.z },
            goal: goalSpot
              ? { x: goalSpot.position.x, z: goalSpot.position.z }
              : null,
            doors,
            span: 20,
          })
        }
        livingWorld.update(dt, player.getPosition(), camera.camera.position)
        worldManager?.updateLivingProps(
          dt,
          player.getPosition(),
          player.getMoveDebug().speed,
        )
        if (colliderDebugOn && worldManager) {
          const md = player.getMoveDebug()
          const want = Math.hypot(md.desired.x, md.desired.z)
          const got = Math.hypot(md.corrected.x, md.corrected.z)
          if (want > 0.002 && got < want * 0.35) {
            const p = player.getPosition()
            const name = worldManager.findBlockingNameNear(p.x, p.y, p.z)
            blockHud.textContent = name
              ? `Blocked by: ${name}`
              : 'Blocked (unnamed collider)'
          } else {
            blockHud.textContent = ''
          }
        }
        processZones()
      } else if (!zonesPaused && movementLocked) {
        // Still step physics so static world stays consistent; no hero input
        physicsAccum = 0
        physics.step()
        player.syncVisual(1, dt)
      }
      camera.follow(player.character.root, dt)
      if (worldManager?.current) {
        fadeCameraOccluders(
          gameScene.scene,
          camera.camera.position,
          player.character.root.position,
          worldManager.current.root,
        )
      }
    } else if (player && gameState.phase === 'paused') {
      camera.follow(player.character.root, dt)
    }

    gameScene.updateSkyFollow(camera.camera)
    gameScene.renderer.render(gameScene.scene, camera.camera)
    debug.update(gameScene.renderer, dt)
  }

  requestAnimationFrame(frame)
}

function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

const OCCLUDE_NAME =
  /tree|palm|pine|oak|bush|shrub|plant|hedge|foliage|leaf|leaves|ivy|fern/i
const occludePrev = new WeakMap<THREE.Material, { transparent: boolean; opacity: number; depthWrite: boolean }>()
const occludeActive = new Set<THREE.Material>()
const occludeRay = new THREE.Raycaster()
// A camera lets sprites (markers, labels) be hit-tested without crashing.
occludeRay.camera = new THREE.PerspectiveCamera()
// Sprites crash a raycast that has no camera, so give it one.
occludeRay.camera = new THREE.PerspectiveCamera()
const occludeDir = new THREE.Vector3()
const occludeLook = new THREE.Vector3()
let occludeTick = 0

/** Fade vegetation that blocks the view of the hero (camera still ignores it for collision). */
function fadeCameraOccluders(
  _scene: THREE.Scene,
  camPos: THREE.Vector3,
  heroPos: THREE.Vector3,
  worldRoot: THREE.Object3D,
): void {
  // Every other frame is enough — keeps interiors near 60fps
  occludeTick++
  if (occludeTick % 2 === 1) return

  occludeLook.copy(heroPos)
  occludeLook.y += 1.05
  occludeDir.subVectors(occludeLook, camPos)
  const dist = occludeDir.length()
  if (dist < 0.2) return
  occludeDir.multiplyScalar(1 / dist)
  occludeRay.set(camPos, occludeDir)
  occludeRay.near = 0.15
  occludeRay.far = Math.max(0.2, dist - 0.35)
  const hits = occludeRay.intersectObject(worldRoot, true)

  const keep = new Set<THREE.Material>()
  for (const hit of hits) {
    const obj = hit.object
    if (!(obj instanceof THREE.Mesh)) continue
    const name = `${obj.name} ${obj.parent?.name ?? ''}`
    if (!OCCLUDE_NAME.test(name)) continue
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
    for (const m of mats) {
      if (!m) continue
      keep.add(m)
      if (!occludePrev.has(m)) {
        occludePrev.set(m, {
          transparent: m.transparent,
          opacity: m.opacity,
          depthWrite: m.depthWrite,
        })
        m.transparent = true
        m.opacity = 0.3
        m.depthWrite = false
        m.needsUpdate = true
        occludeActive.add(m)
      } else if (m.opacity !== 0.3) {
        m.opacity = 0.3
      }
    }
  }

  for (const m of [...occludeActive]) {
    if (keep.has(m)) continue
    const prev = occludePrev.get(m)
    if (prev) {
      m.transparent = prev.transparent
      m.opacity = prev.opacity
      m.depthWrite = prev.depthWrite
      m.needsUpdate = true
      occludePrev.delete(m)
    }
    occludeActive.delete(m)
  }
}

main().catch((err) => {
  console.error(err)
  const uiRoot = document.querySelector('#ui-root')
  if (uiRoot) {
    uiRoot.innerHTML = `<div class="screen"><h2>Something went wrong</h2><p>${String(err)}</p></div>`
  }
})
